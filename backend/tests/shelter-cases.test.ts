import assert from 'node:assert/strict'
import test from 'node:test'
import { createShelterCasesHandler } from '../src/functions/shelter-cases/app.ts'
import { encodePaginationCursor, isAllowedStatusTransition } from '../src/shared/shelter/workflow.ts'
import type {
  DecisionMutationInput,
  ShelterCasesRepository,
  StatusMutationInput,
} from '../src/shared/storage/shelterCasesRepository.ts'
import type { HttpApiEvent, RescueReportRecord, ShelterRecord } from '../src/shared/types/index.ts'

const CASE_UNASSIGNED = 'WP-9F4K2M7Q8A'
const CASE_SHELTER_A = 'WP-2B3C4D5E6F'
const CASE_SHELTER_B = 'WP-7G8H9J2K3L'

const VERIFIED_SHELTER_A: ShelterRecord = {
  shelterId: 'shelter-a',
  ownerUserId: 'sub-shelter-a',
  organisationCode: 'WP-NORTH',
  shelterName: 'Northside Animal Care',
  verificationStatus: 'verified',
  primaryRegion: 'North',
  contactEmail: 'ops@north.example',
  createdAt: '2026-12-01T00:00:00.000Z',
}

function makeReport(overrides?: Partial<RescueReportRecord>): RescueReportRecord {
  return {
    caseId: CASE_UNASSIGNED,
    trackingTokenHash: 'a'.repeat(64),
    createdAt: '2026-12-19T01:00:00.000Z',
    updatedAt: '2026-12-19T01:00:00.000Z',
    neighbourhood: 'North Park Area',
    locationLabel: 'Elm Street south gate',
    coordinates: { lat: 28.5931, lng: 77.2194 },
    reporterLocation: { lat: 28.5945, lng: 77.2202 },
    reporterContact: '+91-90000-00000',
    species: 'dog',
    speciesConfirmedByHuman: true,
    conditions: ['wet_coat', 'shivering'],
    notes: 'Shivering near the park bench.',
    ambientTempC: 5,
    windKph: 14,
    imageKey: 'uploads/pending/0123456789abcdef0123456789abcdef.jpg',
    urgency: {
      score: 57,
      level: 'high',
      factors: [{ label: 'Low temperature', points: 20, detail: '5°C outside' }],
    },
    urgencyKey: '057#2026-12-19T01:00:00.000Z',
    status: 'submitted',
    statusHistory: [
      { status: 'submitted', at: '2026-12-19T01:00:00.000Z', publicNote: 'Submitted.' },
    ],
    internalNotes: [],
    ...overrides,
  }
}

function makeEvent(input: {
  method: string
  path: string
  routeKey: string
  claims?: Record<string, string | number | boolean | string[]>
  pathParameters?: Record<string, string>
  queryStringParameters?: Record<string, string>
  body?: string
}): HttpApiEvent {
  return {
    version: '2.0',
    routeKey: input.routeKey,
    rawPath: input.path,
    rawQueryString: '',
    headers: { 'content-type': 'application/json' },
    pathParameters: input.pathParameters,
    queryStringParameters: input.queryStringParameters,
    body: input.body,
    requestContext: {
      accountId: '000000000000',
      apiId: 'local-api',
      domainName: 'example.execute-api.ap-south-1.amazonaws.com',
      domainPrefix: 'example',
      http: {
        method: input.method,
        path: input.path,
        protocol: 'HTTP/1.1',
        sourceIp: '198.51.100.1',
        userAgent: 'unit-test/1.0',
      },
      authorizer: input.claims ? { jwt: { claims: input.claims } } : undefined,
      requestId: 'req-shelter-001',
      routeKey: input.routeKey,
      stage: '$default',
      time: '19/Dec/2026:02:00:00 +0000',
      timeEpoch: 1797645600000,
    },
    isBase64Encoded: false,
  }
}

function createNoopCasesRepo(): ShelterCasesRepository {
  return {
    async queryIncomingCases() {
      throw new Error('must not query incoming cases')
    },
    async queryShelterCases() {
      throw new Error('must not query shelter cases')
    },
    async getCaseById() {
      throw new Error('must not get case')
    },
    async decideCase() {
      throw new Error('must not decide case')
    },
    async updateCaseStatus() {
      throw new Error('must not update status')
    },
  }
}

test('rejects unauthenticated callers, non-group users, substring-spoofed groups, and unverified shelters', async () => {
  let shelterLookup: ShelterRecord | null = VERIFIED_SHELTER_A
  const app = createShelterCasesHandler({
    sheltersRepository: {
      async getShelterByOwnerUserId() {
        return shelterLookup
      },
    },
    casesRepository: createNoopCasesRepo(),
    env: {},
    logger: { info: () => {}, error: () => {} },
  })

  // Missing JWT -> 401
  const noJwt = await app(
    makeEvent({ method: 'GET', path: '/shelter/cases', routeKey: 'GET /shelter/cases' }),
  )
  assert.equal(noJwt.statusCode, 401)

  // Missing verified_shelters group -> 403
  const wrongGroup = await app(
    makeEvent({
      method: 'GET',
      path: '/shelter/cases',
      routeKey: 'GET /shelter/cases',
      claims: { sub: 'sub-shelter-a', 'cognito:groups': ['other_group'] },
    }),
  )
  assert.equal(wrongGroup.statusCode, 403)

  // Substring spoof group -> 403
  const spoofGroup = await app(
    makeEvent({
      method: 'GET',
      path: '/shelter/cases',
      routeKey: 'GET /shelter/cases',
      claims: { sub: 'sub-shelter-a', 'cognito:groups': 'unverified_shelters' },
    }),
  )
  assert.equal(spoofGroup.statusCode, 403)

  // Pending shelter in DynamoDB -> 403
  shelterLookup = { ...VERIFIED_SHELTER_A, verificationStatus: 'pending' }
  const pendingShelter = await app(
    makeEvent({
      method: 'GET',
      path: '/shelter/cases',
      routeKey: 'GET /shelter/cases',
      claims: { sub: 'sub-shelter-a', 'cognito:groups': ['verified_shelters'] },
    }),
  )
  assert.equal(pendingShelter.statusCode, 403)

  // Suspended shelter -> 403
  shelterLookup = { ...VERIFIED_SHELTER_A, verificationStatus: 'suspended' }
  const suspendedShelter = await app(
    makeEvent({
      method: 'GET',
      path: '/shelter/cases',
      routeKey: 'GET /shelter/cases',
      claims: { sub: 'sub-shelter-a', 'cognito:groups': '[verified_shelters]' },
    }),
  )
  assert.equal(suspendedShelter.statusCode, 403)

  // Missing shelter record -> 403
  shelterLookup = null
  const missingShelter = await app(
    makeEvent({
      method: 'GET',
      path: '/shelter/cases',
      routeKey: 'GET /shelter/cases',
      claims: { sub: 'sub-shelter-a', 'cognito:groups': ['verified_shelters'] },
    }),
  )
  assert.equal(missingShelter.statusCode, 403)
})

test('GET /shelter/cases filters, paginates, enforces shelterId isolation, and rejects tampered cursors', async () => {
  const incomingRecord = makeReport({
    processedImageKey: 'uploads/processed/0123456789abcdef0123456789abcdef.jpg',
    imageProcessingStatus: 'ready',
  })
  const mineRecord = makeReport({
    caseId: CASE_SHELTER_A,
    status: 'accepted',
    assignedShelterId: 'shelter-a',
    assignedShelterName: 'Northside Animal Care',
  })

  const queriedShelterIds: string[] = []
  const app = createShelterCasesHandler({
    sheltersRepository: {
      async getShelterByOwnerUserId() {
        return VERIFIED_SHELTER_A
      },
    },
    casesRepository: {
      ...createNoopCasesRepo(),
      async queryIncomingCases(input) {
        assert.equal(input.status, 'submitted')
        assert.equal(input.urgency, 'high')
        assert.equal(input.limit, 10)
        return {
          items: [incomingRecord],
          lastEvaluatedKey: {
            caseId: CASE_UNASSIGNED,
            status: 'submitted',
            urgencyKey: incomingRecord.urgencyKey,
          },
        }
      },
      async queryShelterCases(input) {
        queriedShelterIds.push(input.shelterId)
        assert.equal(input.shelterId, 'shelter-a')
        return { items: [mineRecord] }
      },
    },
    env: { ALLOWED_ORIGIN: 'http://localhost:5173' },
    logger: { info: () => {}, error: () => {} },
  })

  // API Gateway HTTP API v2 serialized group format `[verified_shelters]` works.
  const incomingResp = await app(
    makeEvent({
      method: 'GET',
      path: '/shelter/cases',
      routeKey: 'GET /shelter/cases',
      claims: { sub: 'sub-shelter-a', 'cognito:groups': '[verified_shelters]' },
      queryStringParameters: { scope: 'incoming', urgency: 'high', limit: '10' },
    }),
  )
  assert.equal(incomingResp.statusCode, 200)
  const incomingBody = JSON.parse(incomingResp.body) as {
    scope: string
    items: Array<Record<string, unknown>>
    nextCursor?: string
  }
  assert.equal(incomingBody.scope, 'incoming')
  assert.equal(incomingBody.items.length, 1)
  assert.equal(incomingBody.items[0].hasPhoto, true)
  assert.equal(incomingBody.items[0].photoStatus, 'ready')
  assert.equal('trackingTokenHash' in incomingBody.items[0], false)
  assert.equal('reporterContact' in incomingBody.items[0], false)
  assert.ok(incomingBody.nextCursor)

  // Spoofed ?shelterId=shelter-b is ignored; query uses derived shelter-a.
  const mineResp = await app(
    makeEvent({
      method: 'GET',
      path: '/shelter/cases',
      routeKey: 'GET /shelter/cases',
      claims: { sub: 'sub-shelter-a', 'cognito:groups': ['verified_shelters'] },
      queryStringParameters: { scope: 'mine', shelterId: 'shelter-b' },
    }),
  )
  assert.equal(mineResp.statusCode, 200)
  assert.deepEqual(queriedShelterIds, ['shelter-a'])

  // Tampered pagination cursor pointing to shelter-b is rejected.
  const badCursor = encodePaginationCursor({
    caseId: CASE_SHELTER_B,
    assignedShelterId: 'shelter-b',
    updatedAt: '2026-12-19T01:00:00.000Z',
  })
  const badCursorResp = await app(
    makeEvent({
      method: 'GET',
      path: '/shelter/cases',
      routeKey: 'GET /shelter/cases',
      claims: { sub: 'sub-shelter-a', 'cognito:groups': ['verified_shelters'] },
      queryStringParameters: { scope: 'mine', cursor: badCursor },
    }),
  )
  assert.equal(badCursorResp.statusCode, 400)
})

test('GET /shelter/cases/{caseId} serves only processed photo URLs and never pending originals', async () => {
  const cases = new Map<string, RescueReportRecord>([
    [
      CASE_UNASSIGNED,
      makeReport({
        processedImageKey: 'uploads/processed/0123456789abcdef0123456789abcdef.jpg',
        imageProcessingStatus: 'ready',
      }),
    ],
    [
      CASE_SHELTER_A,
      makeReport({
        caseId: CASE_SHELTER_A,
        status: 'accepted',
        assignedShelterId: 'shelter-a',
        imageProcessingStatus: 'pending',
      }),
    ],
    [
      CASE_SHELTER_B,
      makeReport({
        caseId: CASE_SHELTER_B,
        status: 'accepted',
        assignedShelterId: 'shelter-b',
        assignedShelterName: 'Other Shelter',
      }),
    ],
  ])

  let presignCalls = 0
  const app = createShelterCasesHandler({
    sheltersRepository: {
      async getShelterByOwnerUserId() {
        return VERIFIED_SHELTER_A
      },
    },
    casesRepository: {
      ...createNoopCasesRepo(),
      async getCaseById(caseId) {
        return cases.get(caseId) ?? null
      },
    },
    photosReadRepository: {
      async createPresignedReadUrl(key, expiresIn) {
        presignCalls += 1
        assert.equal(key, 'uploads/processed/0123456789abcdef0123456789abcdef.jpg')
        assert.equal(expiresIn, 300)
        return 'https://private-bucket.s3.example/presigned-get?X-Amz-Expires=300'
      },
    },
    env: {},
    logger: { info: () => {}, error: () => {} },
  })

  const okResp = await app(
    makeEvent({
      method: 'GET',
      path: `/shelter/cases/${CASE_UNASSIGNED}`,
      routeKey: 'GET /shelter/cases/{caseId}',
      pathParameters: { caseId: CASE_UNASSIGNED },
      claims: { sub: 'sub-shelter-a', 'cognito:groups': ['verified_shelters'] },
    }),
  )
  assert.equal(okResp.statusCode, 200)
  const detail = JSON.parse(okResp.body) as Record<string, unknown>
  assert.equal(detail.photoStatus, 'ready')
  assert.equal(detail.reporterContact, '+91-90000-00000')
  assert.deepEqual(detail.coordinates, { lat: 28.5931, lng: 77.2194 })
  assert.equal(detail.photoPresignedUrl, 'https://private-bucket.s3.example/presigned-get?X-Amz-Expires=300')
  assert.equal(detail.photoExpiresIn, 300)
  assert.equal('trackingTokenHash' in detail, false)
  assert.equal(presignCalls, 1)

  // Pending photo MUST NOT produce a presigned URL to uploads/pending/.
  const pendingResp = await app(
    makeEvent({
      method: 'GET',
      path: `/shelter/cases/${CASE_SHELTER_A}`,
      routeKey: 'GET /shelter/cases/{caseId}',
      pathParameters: { caseId: CASE_SHELTER_A },
      claims: { sub: 'sub-shelter-a', 'cognito:groups': ['verified_shelters'] },
    }),
  )
  assert.equal(pendingResp.statusCode, 200)
  const pendingDetail = JSON.parse(pendingResp.body) as Record<string, unknown>
  assert.equal(pendingDetail.photoStatus, 'pending')
  assert.equal('photoPresignedUrl' in pendingDetail, false)
  assert.equal(presignCalls, 1)

  // Another shelter's case is denied with 404 (no data leakage).
  const blockedResp = await app(
    makeEvent({
      method: 'GET',
      path: `/shelter/cases/${CASE_SHELTER_B}`,
      routeKey: 'GET /shelter/cases/{caseId}',
      pathParameters: { caseId: CASE_SHELTER_B },
      claims: { sub: 'sub-shelter-a', 'cognito:groups': ['verified_shelters'] },
    }),
  )
  assert.equal(blockedResp.statusCode, 404)
  assert.equal(blockedResp.body.includes('Other Shelter'), false)
})

test('POST /shelter/cases/{caseId}/decision handles accept, ignores spoofed shelterId, blocks cross-tenant, and returns 409 on conflict', async () => {
  const captured: DecisionMutationInput[] = []
  let throwConflict = false

  const cases = new Map<string, RescueReportRecord>([
    [CASE_UNASSIGNED, makeReport()],
    [
      CASE_SHELTER_B,
      makeReport({
        caseId: CASE_SHELTER_B,
        status: 'accepted',
        assignedShelterId: 'shelter-b',
      }),
    ],
  ])

  const app = createShelterCasesHandler({
    sheltersRepository: {
      async getShelterByOwnerUserId() {
        return VERIFIED_SHELTER_A
      },
    },
    casesRepository: {
      ...createNoopCasesRepo(),
      async getCaseById(caseId) {
        return cases.get(caseId) ?? null
      },
      async decideCase(input) {
        captured.push(input)
        if (throwConflict) {
          const err = new Error('conflict')
          err.name = 'ConditionalCheckFailedException'
          throw err
        }
        return makeReport({
          caseId: input.caseId,
          status: input.decision === 'accept' ? 'accepted' : 'declined',
          assignedShelterId: input.shelterId,
          assignedShelterName: input.shelterName,
          updatedAt: input.updatedAt,
        })
      },
    },
    now: () => new Date('2026-12-19T02:15:00.000Z'),
    generateNoteId: () => 'note-fixed-1',
    env: {},
    logger: { info: () => {}, error: () => {} },
  })

  // Invalid decision -> 400
  const invalidResp = await app(
    makeEvent({
      method: 'POST',
      path: `/shelter/cases/${CASE_UNASSIGNED}/decision`,
      routeKey: 'POST /shelter/cases/{caseId}/decision',
      pathParameters: { caseId: CASE_UNASSIGNED },
      claims: { sub: 'sub-shelter-a', 'cognito:groups': ['verified_shelters'] },
      body: JSON.stringify({ decision: 'maybe' }),
    }),
  )
  assert.equal(invalidResp.statusCode, 400)

  // Accept ignores body shelterId and keeps reason in internalNote only.
  const acceptResp = await app(
    makeEvent({
      method: 'POST',
      path: `/shelter/cases/${CASE_UNASSIGNED}/decision`,
      routeKey: 'POST /shelter/cases/{caseId}/decision',
      pathParameters: { caseId: CASE_UNASSIGNED },
      claims: { sub: 'sub-shelter-a', 'cognito:groups': ['verified_shelters'] },
      body: JSON.stringify({
        decision: 'accept',
        reason: 'Private van dispatched with gate code 7788',
        shelterId: 'shelter-b',
      }),
    }),
  )
  assert.equal(acceptResp.statusCode, 200)
  assert.equal(captured[0].shelterId, 'shelter-a')
  assert.equal(captured[0].historyEntry.publicNote, 'Accepted by shelter.')
  assert.equal(captured[0].internalNote?.text, 'Private van dispatched with gate code 7788')

  // Cross-tenant decision -> 404
  const crossResp = await app(
    makeEvent({
      method: 'POST',
      path: `/shelter/cases/${CASE_SHELTER_B}/decision`,
      routeKey: 'POST /shelter/cases/{caseId}/decision',
      pathParameters: { caseId: CASE_SHELTER_B },
      claims: { sub: 'sub-shelter-a', 'cognito:groups': ['verified_shelters'] },
      body: JSON.stringify({ decision: 'decline' }),
    }),
  )
  assert.equal(crossResp.statusCode, 404)

  // Conditional write race -> 409 Conflict
  throwConflict = true
  const conflictResp = await app(
    makeEvent({
      method: 'POST',
      path: `/shelter/cases/${CASE_UNASSIGNED}/decision`,
      routeKey: 'POST /shelter/cases/{caseId}/decision',
      pathParameters: { caseId: CASE_UNASSIGNED },
      claims: { sub: 'sub-shelter-a', 'cognito:groups': ['verified_shelters'] },
      body: JSON.stringify({ decision: 'accept' }),
    }),
  )
  assert.equal(conflictResp.statusCode, 409)
})

test('PATCH /shelter/cases/{caseId}/status enforces lifecycle transitions, tenant isolation, and conditional conflicts', async () => {
  const captured: StatusMutationInput[] = []
  let throwConflict = false

  const ownedAccepted = makeReport({
    caseId: CASE_SHELTER_A,
    status: 'accepted',
    assignedShelterId: 'shelter-a',
    assignedShelterName: 'Northside Animal Care',
  })
  const otherOwned = makeReport({
    caseId: CASE_SHELTER_B,
    status: 'accepted',
    assignedShelterId: 'shelter-b',
  })

  const app = createShelterCasesHandler({
    sheltersRepository: {
      async getShelterByOwnerUserId() {
        return VERIFIED_SHELTER_A
      },
    },
    casesRepository: {
      ...createNoopCasesRepo(),
      async getCaseById(caseId) {
        if (caseId === CASE_SHELTER_A) return ownedAccepted
        if (caseId === CASE_SHELTER_B) return otherOwned
        return null
      },
      async updateCaseStatus(input) {
        captured.push(input)
        if (throwConflict) {
          const err = new Error('race')
          err.name = 'ConditionalCheckFailedException'
          throw err
        }
        return {
          ...ownedAccepted,
          status: input.nextStatus,
          updatedAt: input.updatedAt,
          assignedResponderName: input.assignedResponderName,
          outcomeSummary: input.outcomeSummary,
        }
      },
    },
    now: () => new Date('2026-12-19T02:30:00.000Z'),
    env: {},
    logger: { info: () => {}, error: () => {} },
  })

  // Valid transition accepted -> en_route
  const okResp = await app(
    makeEvent({
      method: 'PATCH',
      path: `/shelter/cases/${CASE_SHELTER_A}/status`,
      routeKey: 'PATCH /shelter/cases/{caseId}/status',
      pathParameters: { caseId: CASE_SHELTER_A },
      claims: { sub: 'sub-shelter-a', 'cognito:groups': ['verified_shelters'] },
      body: JSON.stringify({
        expectedCurrentStatus: 'accepted',
        status: 'en_route',
        publicNote: 'Team is on the way.',
        assignedResponderName: 'Asha Verma',
      }),
    }),
  )
  assert.equal(okResp.statusCode, 200)
  assert.equal(JSON.parse(okResp.body).status, 'en_route')
  assert.equal(captured[0].expectedCurrentStatus, 'accepted')
  assert.equal(captured[0].shelterId, 'shelter-a')

  // Invalid transition accepted -> submitted -> 400
  const invalidTransition = await app(
    makeEvent({
      method: 'PATCH',
      path: `/shelter/cases/${CASE_SHELTER_A}/status`,
      routeKey: 'PATCH /shelter/cases/{caseId}/status',
      pathParameters: { caseId: CASE_SHELTER_A },
      claims: { sub: 'sub-shelter-a', 'cognito:groups': ['verified_shelters'] },
      body: JSON.stringify({ status: 'submitted' }),
    }),
  )
  assert.equal(invalidTransition.statusCode, 400)
  assert.equal(JSON.parse(invalidTransition.body).error, 'invalid_status_transition')

  // Stale expectedCurrentStatus -> 409
  const staleResp = await app(
    makeEvent({
      method: 'PATCH',
      path: `/shelter/cases/${CASE_SHELTER_A}/status`,
      routeKey: 'PATCH /shelter/cases/{caseId}/status',
      pathParameters: { caseId: CASE_SHELTER_A },
      claims: { sub: 'sub-shelter-a', 'cognito:groups': ['verified_shelters'] },
      body: JSON.stringify({ expectedCurrentStatus: 'en_route', status: 'rescued' }),
    }),
  )
  assert.equal(staleResp.statusCode, 409)

  // Cross-tenant update -> 404
  const crossResp = await app(
    makeEvent({
      method: 'PATCH',
      path: `/shelter/cases/${CASE_SHELTER_B}/status`,
      routeKey: 'PATCH /shelter/cases/{caseId}/status',
      pathParameters: { caseId: CASE_SHELTER_B },
      claims: { sub: 'sub-shelter-a', 'cognito:groups': ['verified_shelters'] },
      body: JSON.stringify({ status: 'en_route' }),
    }),
  )
  assert.equal(crossResp.statusCode, 404)

  // Conditional write conflict -> 409
  throwConflict = true
  const conflictResp = await app(
    makeEvent({
      method: 'PATCH',
      path: `/shelter/cases/${CASE_SHELTER_A}/status`,
      routeKey: 'PATCH /shelter/cases/{caseId}/status',
      pathParameters: { caseId: CASE_SHELTER_A },
      claims: { sub: 'sub-shelter-a', 'cognito:groups': ['verified_shelters'] },
      body: JSON.stringify({ status: 'rescued' }),
    }),
  )
  assert.equal(conflictResp.statusCode, 409)

  // Transition matrix sanity checks
  assert.equal(isAllowedStatusTransition('en_route', 'rescued'), true)
  assert.equal(isAllowedStatusTransition('rescued', 'closed'), true)
  assert.equal(isAllowedStatusTransition('closed', 'accepted'), false)
  assert.equal(isAllowedStatusTransition('declined', 'en_route'), false)
  assert.equal(isAllowedStatusTransition('submitted', 'rescued'), false)
})
