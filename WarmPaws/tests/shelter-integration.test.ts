import assert from 'node:assert/strict'
import test from 'node:test'
import { createApiClient } from '../src/services/apiClient.ts'
import {
  buildShelterSessionInfo,
  decodeJwtClaims,
  hasVerifiedShelterAccess,
  isTokenExpired,
  mapCognitoError,
  normalizePhoneE164,
  parseCognitoGroups,
  validateShelterPassword,
} from '../src/services/cognitoAuth.ts'
import {
  createShelterApi,
  type ShelterCaseDetailResponse,
  type ShelterInsightsResponse,
  type ShelterResourceView,
} from '../src/services/shelterApi.ts'

function fakeJwt(payload: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url')
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url')
  return `${header}.${body}.signature`
}

function jsonRes(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

const VALID_CASE_ID = 'WP-9F4K2M7Q8A'

test('cognitoAuth parses groups strictly, blocks spoofed groups, and checks expiry', () => {
  assert.deepEqual(parseCognitoGroups(['verified_shelters']), ['verified_shelters'])
  assert.deepEqual(parseCognitoGroups('[verified_shelters platform_approvers]'), [
    'verified_shelters',
    'platform_approvers',
  ])
  assert.deepEqual(parseCognitoGroups(''), [])

  const verifiedToken = fakeJwt({
    sub: 'user-123',
    'cognito:groups': ['verified_shelters'],
    exp: Math.floor(Date.now() / 1000) + 3600,
  })
  const spoofedToken = fakeJwt({
    sub: 'user-456',
    'cognito:groups': ['not_verified_shelters', 'platform_approvers'],
    exp: Math.floor(Date.now() / 1000) + 3600,
  })
  const expiredToken = fakeJwt({
    sub: 'user-789',
    'cognito:groups': ['verified_shelters'],
    exp: Math.floor(Date.now() / 1000) - 60,
  })

  assert.equal(hasVerifiedShelterAccess(verifiedToken), true)
  assert.equal(hasVerifiedShelterAccess(spoofedToken), false)
  assert.equal(hasVerifiedShelterAccess('malformed.token'), false)
  assert.equal(isTokenExpired(verifiedToken), false)
  assert.equal(isTokenExpired(expiredToken), true)

  const idToken = fakeJwt({
    sub: 'user-123',
    email: 'team@shelter.org',
    email_verified: true,
    'custom:requestedOrg': 'Green Haven Rescue',
    phone_number: '+919876543210',
    'cognito:groups': ['verified_shelters'],
  })
  const info = buildShelterSessionInfo({ accessToken: verifiedToken, idToken })
  assert.deepEqual(info, {
    userId: 'user-123',
    email: 'team@shelter.org',
    emailVerified: true,
    requestedOrg: 'Green Haven Rescue',
    phoneNumber: '+919876543210',
    isVerifiedGroupMember: true,
  })

  assert.equal(decodeJwtClaims('invalid'), null)
  assert.match(mapCognitoError({ code: 'NotAuthorizedException' }), /Incorrect email or password/i)
  assert.match(mapCognitoError({ code: 'InvalidPasswordException' }), /12 characters/i)
})

test('shelterApi enforces missing token, 401 expiry callback, 403 unverified callback, and no mock fallback', async () => {
  let unauthorizedCount = 0
  let forbiddenCount = 0
  let fetchCalled = false

  // Missing API URL -> not_configured
  const unconfigured = createShelterApi(createApiClient({ baseUrl: '' }), {
    getAccessToken: async () => 'token',
  })
  const unconfRes = await unconfigured.listCases({ scope: 'incoming' })
  assert.equal(unconfRes.ok, false)
  if (!unconfRes.ok) assert.equal(unconfRes.kind, 'not_configured')

  // Missing access token -> triggers onUnauthorized without calling backend
  const noTokenApi = createShelterApi(
    createApiClient({
      baseUrl: 'https://api.example.com',
      fetchImpl: async () => {
        fetchCalled = true
        return jsonRes(200, { scope: 'incoming', items: [] })
      },
    }),
    {
      getAccessToken: async () => null,
      onUnauthorized: () => {
        unauthorizedCount += 1
      },
    },
  )
  const noTokenRes = await noTokenApi.listCases({ scope: 'incoming' })
  assert.equal(fetchCalled, false)
  assert.equal(noTokenRes.ok, false)
  assert.equal(unauthorizedCount, 1)

  // HTTP 401 -> calls onUnauthorized; HTTP 403 -> calls onForbidden
  let nextStatus = 401
  const statusApi = createShelterApi(
    createApiClient({
      baseUrl: 'https://api.example.com',
      fetchImpl: async () => jsonRes(nextStatus, { error: 'denied', message: 'Access denied.' }),
    }),
    {
      getAccessToken: async () => 'jwt-access-token',
      onUnauthorized: () => {
        unauthorizedCount += 1
      },
      onForbidden: () => {
        forbiddenCount += 1
      },
    },
  )

  await statusApi.listCases({ scope: 'mine' })
  assert.equal(unauthorizedCount, 2)

  nextStatus = 403
  await statusApi.listResources()
  assert.equal(forbiddenCount, 1)
})

test('shelterApi attaches Bearer token and handles cases, decision, and status updates', async () => {
  const requests: Array<{ url: string; method: string; auth?: string; body?: unknown }> = []

  const detailPayload: ShelterCaseDetailResponse = {
    caseId: VALID_CASE_ID,
    createdAt: '2026-12-19T08:00:00.000Z',
    updatedAt: '2026-12-19T09:00:00.000Z',
    neighbourhood: 'Lodhi Colony',
    locationLabel: 'East gate',
    coordinates: { lat: 28.59, lng: 77.22 },
    species: 'dog',
    speciesConfirmedByHuman: true,
    conditions: ['wet_coat'],
    notes: 'Shivering near steps',
    urgency: {
      score: 72,
      level: 'high',
      factors: [{ label: 'Wet coat', points: 25, detail: 'Exposed to wind chill' }],
    },
    status: 'accepted',
    statusHistory: [{ status: 'accepted', at: '2026-12-19T09:00:00.000Z', publicNote: 'Accepted' }],
    internalNotes: [{ id: 'note-1', at: '2026-12-19T09:00:00.000Z', authorLabel: 'Shelter', text: 'Van A' }],
    photoStatus: 'ready',
    photoPresignedUrl: 'https://private-bucket.s3.amazonaws.com/uploads/processed/abc.jpg?sig=1',
    photoExpiresIn: 300,
  }

  const api = createShelterApi(
    createApiClient({
      baseUrl: 'https://api.example.com',
      fetchImpl: async (url, init) => {
        const headers = init?.headers as Record<string, string>
        requests.push({
          url: String(url),
          method: init?.method ?? 'GET',
          auth: headers?.Authorization,
          body: init?.body ? JSON.parse(String(init.body)) : undefined,
        })
        if (String(url).includes('/shelter/cases?')) {
          return jsonRes(200, { scope: 'incoming', items: [], nextCursor: 'next-1' })
        }
        if (String(url).endsWith('/decision') || String(url).endsWith('/status')) {
          return jsonRes(200, {
            caseId: VALID_CASE_ID,
            status: 'en_route',
            updatedAt: '2026-12-19T10:00:00.000Z',
            assignedShelterId: 'shl-1',
            assignedShelterName: 'Northside Shelter',
          })
        }
        return jsonRes(200, detailPayload)
      },
    }),
    { getAccessToken: async () => 'fresh-jwt-token' },
  )

  const listRes = await api.listCases({
    scope: 'incoming',
    status: 'submitted',
    urgency: 'high',
    limit: 50,
    cursor: 'cur-0',
  })
  assert.equal(listRes.ok, true)
  assert.equal(requests[0].auth, 'Bearer fresh-jwt-token')
  assert.equal(
    requests[0].url,
    'https://api.example.com/shelter/cases?scope=incoming&status=submitted&urgency=high&limit=50&cursor=cur-0',
  )

  const detailRes = await api.getCaseDetail(VALID_CASE_ID.toLowerCase())
  assert.equal(detailRes.ok, true)
  assert.equal(requests[1].url, `https://api.example.com/shelter/cases/${VALID_CASE_ID}`)

  const decideRes = await api.decideCase(VALID_CASE_ID, { decision: 'accept', reason: 'Nearby team' })
  assert.equal(decideRes.ok, true)
  assert.deepEqual(requests[2].body, { decision: 'accept', reason: 'Nearby team' })
  assert.equal('shelterId' in (requests[2].body as Record<string, unknown>), false)

  const statusRes = await api.updateCaseStatus(VALID_CASE_ID, {
    status: 'en_route',
    expectedCurrentStatus: 'accepted',
    assignedResponderName: 'Aarav',
  })
  assert.equal(statusRes.ok, true)
  assert.equal(requests[3].method, 'PATCH')
  assert.equal(requests[3].auth, 'Bearer fresh-jwt-token')
})

test('shelterApi validates resource CRUD and area insights responses', async () => {
  const resource: ShelterResourceView = {
    resourceId: 'res-0123456789abcdef',
    label: 'Wool blankets',
    category: 'warmth',
    quantity: 4,
    unit: 'pieces',
    target: 10,
    isShortage: true,
    shortfall: 6,
    version: 2,
    updatedAt: '2026-12-19T10:00:00.000Z',
  }

  const insights: ShelterInsightsResponse = {
    area: 'Lodhi Colony',
    periodDays: 30,
    windowStart: '2026-11-19T00:00:00.000Z',
    windowEnd: '2026-12-19T00:00:00.000Z',
    generatedAt: '2026-12-19T00:00:00.000Z',
    rescueDemand: {
      totalReports: 0,
      byUrgency: { critical: 0, high: 0, moderate: 0, low: 0 },
      byStatus: {
        submitted: 0,
        under_review: 0,
        accepted: 0,
        en_route: 0,
        rescued: 0,
        closed: 0,
        declined: 0,
      },
      openCases: 0,
      resolvedCases: 0,
    },
    communityProtection: {
      totalApprovedItems: 0,
      byType: { sighting: 0, winter_hazard: 0, feeding_station: 0, water_station: 0 },
      recurringHazardAreas: [],
    },
    resourceNeeds: {
      totalItems: 1,
      shortageCount: 1,
      healthyCount: 0,
      lowStockCategories: [{ category: 'warmth', shortageItems: 1, totalShortfall: 6 }],
    },
    areaRiskSummary: {
      classification: 'insufficient_data',
      score: null,
      methodology: 'explainable_heuristic',
      disclaimer: 'Heuristic prioritisation aid only.',
      factors: [],
    },
    dataCoverage: {
      reportsIndexedByDate: true,
      communityModerationScope: 'approved_only',
      isPartial: true,
      truncatedSources: ['reports'],
      note: 'Query page limit reached.',
    },
  }

  const urls: string[] = []
  const api = createShelterApi(
    createApiClient({
      baseUrl: 'https://api.example.com',
      fetchImpl: async (url, init) => {
        urls.push(`${init?.method ?? 'GET'} ${String(url)}`)
        if (init?.method === 'DELETE') {
          return jsonRes(200, { resourceId: resource.resourceId, deleted: true })
        }
        if (String(url).includes('/shelter/insights')) {
          return jsonRes(200, insights)
        }
        if (init?.method === 'POST' || init?.method === 'PATCH') {
          return jsonRes(200, resource)
        }
        return jsonRes(200, { items: [resource] })
      },
    }),
    { getAccessToken: async () => 'jwt' },
  )

  const list = await api.listResources()
  assert.equal(list.ok, true)

  const created = await api.createResource({
    label: 'Wool blankets',
    category: 'warmth',
    quantity: 4,
    target: 10,
    unit: 'pieces',
  })
  assert.equal(created.ok, true)

  const updated = await api.updateResource(resource.resourceId, {
    quantityDelta: -1,
    expectedVersion: 2,
  })
  assert.equal(updated.ok, true)

  const deleted = await api.deleteResource(resource.resourceId, 2)
  assert.equal(deleted.ok, true)
  assert.ok(urls[3].includes('?expectedVersion=2'))

  const ins = await api.getInsights({ period: 30, area: 'Lodhi Colony' })
  assert.equal(ins.ok, true)
  if (ins.ok) {
    assert.equal(ins.data.areaRiskSummary.classification, 'insufficient_data')
    assert.equal(ins.data.dataCoverage.isPartial, true)
  }
})

test('shelter registration helpers validate passwords, normalize E.164 phone numbers, and use ID token for profile APIs', async () => {
  assert.ok(validateShelterPassword('short1!A'))
  assert.ok(validateShelterPassword('alllowercase123!'))
  assert.ok(validateShelterPassword('NoNumberHere!!!'))
  assert.ok(validateShelterPassword('NoSymbolHere123'))
  assert.equal(validateShelterPassword('StrongPass123!'), null)

  assert.equal(normalizePhoneE164('+91 98765-43210'), '+919876543210')
  assert.equal(normalizePhoneE164('9876543210'), undefined)
  assert.match(mapCognitoError({ code: 'UsernameExistsException' }), /already exists/i)
  assert.match(mapCognitoError({ code: 'CodeDeliveryFailureException' }), /verification email/i)

  const seenAuthHeaders: string[] = []
  let forbiddenCalls = 0
  const api = createShelterApi(
    createApiClient({
      baseUrl: 'https://api.example.com',
      fetchImpl: async (url, init) => {
        const headers = init?.headers as Record<string, string>
        seenAuthHeaders.push(headers.Authorization)
        if (String(url).endsWith('/shelter/profile')) {
          return jsonRes(200, {
            shelterId: 'shl-0123456789abcdef',
            organisationCode: 'WP-ABCDEFGHJK',
            shelterName: 'Hope Paws',
            contactEmail: 'hope@shelter.org',
            primaryRegion: 'Not specified',
            verificationStatus: 'verified',
            createdAt: '2026-12-20T04:00:00.000Z',
          })
        }
        return jsonRes(201, {
          shelterId: 'shl-0123456789abcdef',
          organisationCode: 'WP-ABCDEFGHJK',
          shelterName: 'Hope Paws',
          contactEmail: 'hope@shelter.org',
          contactPhone: '+919876543210',
          primaryRegion: 'Not specified',
          verificationStatus: 'verified',
          createdAt: '2026-12-20T04:00:00.000Z',
        })
      },
    }),
    {
      getAccessToken: async () => 'access-jwt',
      getIdToken: async () => 'id-jwt',
      onForbidden: () => {
        forbiddenCalls += 1
      },
    },
  )

  const profileRes = await api.getProfile()
  assert.equal(profileRes.ok, true)
  const regRes = await api.registerProfile({
    shelterName: 'Hope Paws',
    contactPhone: '+919876543210',
  })
  assert.equal(regRes.ok, true)
  if (regRes.ok) {
    assert.equal(regRes.data.verificationStatus, 'verified')
  }
  assert.deepEqual(seenAuthHeaders, ['Bearer id-jwt', 'Bearer id-jwt'])
  assert.equal(forbiddenCalls, 0)

  // Verify protected shelter API calls also send the ID token (contains `aud` for API Gateway).
  const casesApi = createShelterApi(
    createApiClient({
      baseUrl: 'https://api.example.com',
      fetchImpl: async (_url, init) => {
        const headers = init?.headers as Record<string, string>
        seenAuthHeaders.push(headers.Authorization)
        return jsonRes(200, { scope: 'incoming', items: [] })
      },
    }),
    {
      getAccessToken: async () => 'access-jwt',
      getIdToken: async () => 'id-jwt',
    },
  )
  const casesRes = await casesApi.listCases({ scope: 'incoming' })
  assert.equal(casesRes.ok, true)
  assert.equal(seenAuthHeaders[2], 'Bearer id-jwt')
})

test('registerProfile accepts HTTP 200 auto-activation of an existing legacy pending profile', async () => {
  const api = createShelterApi(
    createApiClient({
      baseUrl: 'https://api.example.com',
      fetchImpl: async () =>
        jsonRes(200, {
          shelterId: 'shl-legacy0000000001',
          organisationCode: 'WP-LEGACY0001',
          shelterName: 'Legacy Shelter',
          contactEmail: 'legacy@shelter.org',
          contactPhone: '+919876543210',
          primaryRegion: 'South Delhi',
          verificationStatus: 'verified',
          createdAt: '2026-12-19T00:00:00.000Z',
          updatedAt: '2026-12-20T05:00:00.000Z',
        }),
    }),
    {
      getAccessToken: async () => 'access-jwt',
      getIdToken: async () => 'id-jwt',
    },
  )

  const res = await api.registerProfile({
    shelterName: 'Fallback Name',
    contactPhone: '0000000',
    contactEmail: 'legacy@shelter.org',
  })
  assert.equal(res.ok, true)
  if (res.ok) {
    assert.equal(res.data.shelterId, 'shl-legacy0000000001')
    assert.equal(res.data.organisationCode, 'WP-LEGACY0001')
    assert.equal(res.data.shelterName, 'Legacy Shelter')
    assert.equal(res.data.verificationStatus, 'verified')
  }
})
