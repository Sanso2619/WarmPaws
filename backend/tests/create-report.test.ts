import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import {
  createReportHandler,
  handler as defaultHandler,
} from '../src/functions/create-report/app.ts'
import {
  generateCaseId,
  generateTrackingToken,
  hashTrackingToken,
} from '../src/shared/reports/tracking.ts'
import { calculateUrgency, formatUrgencyKey } from '../src/shared/reports/urgency.ts'
import type { HttpApiEvent, RescueReportRecord } from '../src/shared/types/index.ts'

function makeEvent(overrides?: Partial<HttpApiEvent>): HttpApiEvent {
  return {
    version: '2.0',
    routeKey: 'POST /reports',
    rawPath: '/reports',
    rawQueryString: '',
    headers: { 'content-type': 'application/json' },
    requestContext: {
      accountId: '000000000000',
      apiId: 'local-api',
      domainName: 'example.execute-api.ap-south-1.amazonaws.com',
      domainPrefix: 'example',
      http: {
        method: 'POST',
        path: '/reports',
        protocol: 'HTTP/1.1',
        sourceIp: '127.0.0.1',
        userAgent: 'unit-test/1.0',
      },
      requestId: 'req-create-001',
      routeKey: 'POST /reports',
      stage: '$default',
      time: '19/Dec/2026:01:30:00 +0000',
      timeEpoch: 1797643800000,
    },
    isBase64Encoded: false,
    ...overrides,
  }
}

const VALID_PAYLOAD = {
  neighbourhood: 'North Park Area',
  locationLabel: 'Behind Elm Street Bakery, private courtyard',
  coordinates: { lat: 28.5931, lng: 77.2194 },
  reporterLocation: { lat: 28.5945, lng: 77.2202 },
  species: 'cat',
  speciesConfirmedByHuman: true,
  conditions: ['wet_coat', 'shivering', 'wet_coat'],
  notes: 'Kitten near the delivery gate. Call me at +91-90000-00000.',
  ambientTempC: 4,
  windKph: 18,
  imageKey: 'uploads/pending/0123456789abcdef0123456789abcdef.jpg',
  reporterContact: '+91-90000-00000',
}

const ALLOW_PHOTO_VERIFIER = {
  async verifyPendingPhoto() {
    return { ok: true as const }
  },
}

test('successful submission stores hashed secret, derives urgency, and returns safe confirmation', async () => {
  const stored: RescueReportRecord[] = []
  const infoLogs: Array<{ message: string; meta: Record<string, unknown> }> = []
  const errorLogs: Array<{ message: string; meta: Record<string, unknown> }> = []

  const app = createReportHandler({
    repository: {
      async putNewReport(record) {
        stored.push(record)
      },
    },
    photosVerifier: ALLOW_PHOTO_VERIFIER,
    now: () => new Date('2026-12-19T01:30:00.000Z'),
    env: { ALLOWED_ORIGIN: 'http://localhost:5173' },
    logger: {
      info: (message, meta) => infoLogs.push({ message, meta }),
      error: (message, meta) => errorLogs.push({ message, meta }),
    },
  })

  const response = await app(makeEvent({ body: JSON.stringify(VALID_PAYLOAD) }))
  assert.equal(response.statusCode, 201)
  assert.equal(response.headers['Access-Control-Allow-Origin'], 'http://localhost:5173')
  assert.equal(response.headers['Cache-Control'], 'no-store')
  assert.equal(response.headers['X-Content-Type-Options'], 'nosniff')

  const body = JSON.parse(response.body) as Record<string, unknown>
  assert.match(String(body.caseId), /^WP-[A-HJ-NP-Z2-9]{10}$/)
  assert.equal(typeof body.trackingToken, 'string')
  assert.ok(String(body.trackingToken).length >= 43)
  assert.equal(body.status, 'submitted')
  assert.equal(body.urgencyLevel, 'critical')
  assert.equal(body.species, 'cat')
  assert.equal(body.neighbourhood, 'North Park Area')
  assert.equal(body.createdAt, '2026-12-19T01:30:00.000Z')

  // Private fields MUST NOT appear in the public confirmation response.
  const forbiddenKeys = [
    'reporterContact',
    'coordinates',
    'reporterLocation',
    'locationLabel',
    'notes',
    'internalNotes',
    'trackingTokenHash',
    'imageKey',
  ]
  for (const key of forbiddenKeys) {
    assert.equal(key in body, false, `response must not expose ${key}`)
  }
  assert.equal(response.body.includes('+91-90000-00000'), false)
  assert.equal(response.body.includes('28.5931'), false)
  assert.equal(response.body.includes('Elm Street Bakery'), false)

  // Stored record contains hashed secret only and deduplicated conditions.
  assert.equal(stored.length, 1)
  const record = stored[0]
  assert.equal(record.caseId, body.caseId)
  assert.equal(record.status, 'submitted')
  assert.deepEqual(record.conditions, ['wet_coat', 'shivering'])
  assert.equal(record.urgency.score, 76) // 28 cold + 10 wind + 18 wet + 14 shivering + 6 cat
  assert.equal(record.urgency.level, 'critical')
  assert.equal(record.urgencyKey, '076#2026-12-19T01:30:00.000Z')
  assert.equal(record.reporterContact, '+91-90000-00000')
  assert.deepEqual(record.internalNotes, [])

  const expectedHash = createHash('sha256')
    .update(String(body.trackingToken), 'utf8')
    .digest('hex')
  assert.equal(record.trackingTokenHash, expectedHash)
  assert.notEqual(record.trackingTokenHash, body.trackingToken)

  // Logs must NEVER leak private contact details, exact coords, notes, or raw token.
  assert.equal(errorLogs.length, 0)
  assert.equal(infoLogs.length, 1)
  const serializedLog = JSON.stringify(infoLogs[0])
  assert.equal(serializedLog.includes('+91-90000-00000'), false)
  assert.equal(serializedLog.includes('28.5931'), false)
  assert.equal(serializedLog.includes('Elm Street'), false)
  assert.equal(serializedLog.includes(String(body.trackingToken)), false)
})

test('ignores client-supplied status, urgency, shelter assignment, verification, and IDs', async () => {
  const stored: RescueReportRecord[] = []
  const app = createReportHandler({
    repository: {
      async putNewReport(record) {
        stored.push(record)
      },
    },
    photosVerifier: ALLOW_PHOTO_VERIFIER,
    now: () => new Date('2026-12-19T01:30:00.000Z'),
    env: {},
    logger: { info: () => {}, error: () => {} },
  })

  const tamperedPayload = {
    neighbourhood: 'West Lane',
    locationLabel: 'Corner bus stop',
    coordinates: { lat: 28.5, lng: 77.2 },
    species: 'dog',
    conditions: ['moving_normally'],
    ambientTempC: 20,
    windKph: 0,
    // Forged fields that MUST be ignored:
    caseId: 'WP-FORGED0001',
    trackingToken: 'forged-token',
    trackingTokenHash: 'forged-hash',
    status: 'accepted',
    urgency: { score: 100, level: 'critical', factors: [] },
    urgencyLevel: 'critical',
    assignedShelterId: 'shelter-999',
    assignedShelterName: 'Fake Shelter',
    internalNotes: [{ id: 'n1', text: 'forged' }],
    verified: true,
    createdAt: '2020-01-01T00:00:00.000Z',
    isSimulated: true,
  }

  const response = await app(makeEvent({ body: JSON.stringify(tamperedPayload) }))
  assert.equal(response.statusCode, 201)
  assert.equal(response.headers['Access-Control-Allow-Origin'], undefined)

  const record = stored[0]
  assert.notEqual(record.caseId, 'WP-FORGED0001')
  assert.notEqual(record.trackingTokenHash, 'forged-hash')
  assert.equal(record.status, 'submitted')
  assert.equal(record.urgency.score, 0)
  assert.equal(record.urgency.level, 'low')
  assert.equal(record.assignedShelterId, undefined)
  assert.equal(record.assignedShelterName, undefined)
  assert.deepEqual(record.internalNotes, [])
  assert.equal(record.createdAt, '2026-12-19T01:30:00.000Z')
})

test('rejects missing required fields with 400 and field details', async () => {
  let called = false
  const app = createReportHandler({
    repository: {
      async putNewReport() {
        called = true
      },
    },
    env: {},
    logger: { info: () => {}, error: () => {} },
  })

  const response = await app(makeEvent({ body: JSON.stringify({}) }))
  assert.equal(response.statusCode, 400)
  assert.equal(called, false)
  const body = JSON.parse(response.body) as {
    error: string
    details: Array<{ field: string }>
  }
  assert.equal(body.error, 'validation_failed')
  const fields = body.details.map((d) => d.field)
  assert.ok(fields.includes('neighbourhood'))
  assert.ok(fields.includes('locationLabel'))
  assert.ok(fields.includes('coordinates'))
  assert.ok(fields.includes('species'))
  assert.ok(fields.includes('conditions'))
})

test('rejects invalid input values, unsafe imageKey, bad JSON, and oversized body', async () => {
  let called = false
  const app = createReportHandler({
    repository: {
      async putNewReport() {
        called = true
      },
    },
    env: {},
    logger: { info: () => {}, error: () => {} },
  })

  // Malformed JSON
  const badJson = await app(makeEvent({ body: '{bad json' }))
  assert.equal(badJson.statusCode, 400)
  assert.equal(JSON.parse(badJson.body).error, 'invalid_json')

  // Non-object JSON
  const arrayJson = await app(makeEvent({ body: JSON.stringify(['not', 'object']) }))
  assert.equal(arrayJson.statusCode, 400)

  // Oversized payload
  const huge = await app(
    makeEvent({
      body: JSON.stringify({ ...VALID_PAYLOAD, notes: 'x'.repeat(20_000) }),
    }),
  )
  assert.equal(huge.statusCode, 413)
  assert.equal(JSON.parse(huge.body).error, 'payload_too_large')

  // Invalid coordinates, species, conditions, temperatures, imageKey, boolean
  const invalid = await app(
    makeEvent({
      body: JSON.stringify({
        neighbourhood: 'Area',
        locationLabel: 'Spot',
        coordinates: { lat: 120, lng: -200 },
        reporterLocation: { lat: 'bad', lng: 10 },
        species: 'dragon',
        speciesConfirmedByHuman: 'yes',
        conditions: ['not_real'],
        ambientTempC: -99,
        windKph: 500,
        imageKey: 'reports/other-case.jpg',
      }),
    }),
  )
  assert.equal(invalid.statusCode, 400)
  const fields = (
    JSON.parse(invalid.body) as { details: Array<{ field: string }> }
  ).details.map((d) => d.field)
  assert.ok(fields.includes('coordinates.lat'))
  assert.ok(fields.includes('coordinates.lng'))
  assert.ok(fields.includes('reporterLocation.lat'))
  assert.ok(fields.includes('species'))
  assert.ok(fields.includes('speciesConfirmedByHuman'))
  assert.ok(fields.includes('conditions'))
  assert.ok(fields.includes('ambientTempC'))
  assert.ok(fields.includes('windKph'))
  assert.ok(fields.includes('imageKey'))

  // Path traversal imageKey rejected
  const traversal = await app(
    makeEvent({
      body: JSON.stringify({
        ...VALID_PAYLOAD,
        imageKey: 'uploads/pending/../reports/secret.jpg',
      }),
    }),
  )
  assert.equal(traversal.statusCode, 400)
  assert.equal(called, false)
})

test('supports base64-encoded JSON bodies from API Gateway', async () => {
  const stored: RescueReportRecord[] = []
  const app = createReportHandler({
    repository: {
      async putNewReport(record) {
        stored.push(record)
      },
    },
    photosVerifier: ALLOW_PHOTO_VERIFIER,
    env: {},
    logger: { info: () => {}, error: () => {} },
  })

  const encoded = Buffer.from(JSON.stringify(VALID_PAYLOAD), 'utf8').toString('base64')
  const response = await app(makeEvent({ body: encoded, isBase64Encoded: true }))
  assert.equal(response.statusCode, 201)
  assert.equal(stored.length, 1)
})

test('retries on caseId collision and returns 503 when exhausted', async () => {
  const attemptedIds: string[] = []
  let calls = 0
  const ids = ['WP-COLLISION1', 'WP-UNIQUE0002']

  const appRetry = createReportHandler({
    repository: {
      async putNewReport(record) {
        attemptedIds.push(record.caseId)
        calls += 1
        if (calls === 1) {
          const err = new Error('duplicate')
          err.name = 'ConditionalCheckFailedException'
          throw err
        }
      },
    },
    photosVerifier: ALLOW_PHOTO_VERIFIER,
    generateCaseId: () => ids[attemptedIds.length],
    env: {},
    logger: { info: () => {}, error: () => {} },
  })

  const okResp = await appRetry(makeEvent({ body: JSON.stringify(VALID_PAYLOAD) }))
  assert.equal(okResp.statusCode, 201)
  assert.deepEqual(attemptedIds, ['WP-COLLISION1', 'WP-UNIQUE0002'])

  const appExhausted = createReportHandler({
    repository: {
      async putNewReport() {
        const err = new Error('duplicate')
        err.name = 'ConditionalCheckFailedException'
        throw err
      },
    },
    photosVerifier: ALLOW_PHOTO_VERIFIER,
    env: {},
    logger: { info: () => {}, error: () => {} },
  })

  const failResp = await appExhausted(makeEvent({ body: JSON.stringify(VALID_PAYLOAD) }))
  assert.equal(failResp.statusCode, 503)
  assert.equal(JSON.parse(failResp.body).error, 'service_unavailable')
})

test('returns 500 without leaking error details on unexpected database failure', async () => {
  const errorLogs: Array<{ message: string; meta: Record<string, unknown> }> = []
  const app = createReportHandler({
    repository: {
      async putNewReport() {
        throw new Error('DynamoDB sensitive internal detail 12345')
      },
    },
    photosVerifier: ALLOW_PHOTO_VERIFIER,
    env: { ALLOWED_ORIGIN: '*' },
    logger: {
      info: () => {},
      error: (message, meta) => errorLogs.push({ message, meta }),
    },
  })

  const response = await app(makeEvent({ body: JSON.stringify(VALID_PAYLOAD) }))
  assert.equal(response.statusCode, 500)
  assert.equal(response.headers['Access-Control-Allow-Origin'], undefined)
  assert.equal(response.body.includes('sensitive internal detail'), false)
  assert.equal(errorLogs.length, 1)
  assert.equal(JSON.stringify(errorLogs[0]).includes('sensitive internal detail'), false)
})

test('rejects non-POST methods and fails safely when REPORTS_TABLE_NAME is unset', async () => {
  const app = createReportHandler({
    repository: { async putNewReport() {} },
    env: {},
    logger: { info: () => {}, error: () => {} },
  })

  const getEvent = makeEvent({
    requestContext: {
      ...makeEvent().requestContext,
      http: { ...makeEvent().requestContext.http, method: 'GET' },
    },
  })
  const methodResp = await app(getEvent)
  assert.equal(methodResp.statusCode, 405)

  const prevTable = process.env.REPORTS_TABLE_NAME
  delete process.env.REPORTS_TABLE_NAME
  const origErr = console.error
  console.error = () => {}
  try {
    const misconfigResp = await defaultHandler(makeEvent({ body: JSON.stringify(VALID_PAYLOAD) }))
    assert.equal(misconfigResp.statusCode, 500)
  } finally {
    console.error = origErr
    if (prevTable !== undefined) process.env.REPORTS_TABLE_NAME = prevTable
  }
})

test('tracking and urgency helpers behave deterministically and unpredictably', () => {
  const idA = generateCaseId()
  const idB = generateCaseId()
  assert.match(idA, /^WP-[A-HJ-NP-Z2-9]{10}$/)
  assert.notEqual(idA, idB)

  const tokA = generateTrackingToken()
  const tokB = generateTrackingToken()
  assert.notEqual(tokA, tokB)
  assert.equal(hashTrackingToken(tokA).length, 64)
  assert.notEqual(hashTrackingToken(tokA), tokA)

  const low = calculateUrgency({ conditions: ['moving_normally'], species: 'dog' })
  assert.equal(low.score, 0)
  assert.equal(low.level, 'low')
  assert.equal(formatUrgencyKey(low.score, '2026-12-19T00:00:00.000Z'), '000#2026-12-19T00:00:00.000Z')
  assert.equal(formatUrgencyKey(120, '2026-12-19T00:00:00.000Z'), '100#2026-12-19T00:00:00.000Z')
})

test('rejects unverified, arbitrary, or missing pending photo uploads on report submission', async () => {
  let dbCalls = 0
  const appMissing = createReportHandler({
    repository: {
      async putNewReport() {
        dbCalls += 1
      },
    },
    photosVerifier: {
      async verifyPendingPhoto() {
        return { ok: false, reason: 'not_found' }
      },
    },
    env: {},
    logger: { info: () => {}, error: () => {} },
  })

  const missingResp = await appMissing(makeEvent({ body: JSON.stringify(VALID_PAYLOAD) }))
  assert.equal(missingResp.statusCode, 400)
  assert.equal(JSON.parse(missingResp.body).error, 'invalid_image_reference')

  // Non-server-generated key format rejected before touching verifier or DB.
  const arbitraryResp = await appMissing(
    makeEvent({
      body: JSON.stringify({ ...VALID_PAYLOAD, imageKey: 'uploads/pending/photo-123.jpg' }),
    }),
  )
  assert.equal(arbitraryResp.statusCode, 400)
  assert.equal(JSON.parse(arbitraryResp.body).error, 'validation_failed')

  // Missing verifier fails closed instead of saving unverified imageKey.
  const appNoVerifier = createReportHandler({
    repository: {
      async putNewReport() {
        dbCalls += 1
      },
    },
    env: {},
    logger: { info: () => {}, error: () => {} },
  })
  const noVerifierResp = await appNoVerifier(makeEvent({ body: JSON.stringify(VALID_PAYLOAD) }))
  assert.equal(noVerifierResp.statusCode, 500)
  assert.equal(dbCalls, 0)
})
