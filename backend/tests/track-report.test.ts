import assert from 'node:assert/strict'
import test from 'node:test'
import {
  createTrackReportHandler,
  handler as defaultHandler,
} from '../src/functions/track-report/app.ts'
import {
  generateTrackingToken,
  hashTrackingToken,
  isValidCaseId,
  verifyTrackingToken,
} from '../src/shared/reports/tracking.ts'
import type { HttpApiEvent, RescueReportRecord } from '../src/shared/types/index.ts'

const VALID_CASE_ID = 'WP-9F4K2M7Q8A'
const VALID_TOKEN = generateTrackingToken()
const VALID_HASH = hashTrackingToken(VALID_TOKEN)

const STORED_REPORT: RescueReportRecord = {
  caseId: VALID_CASE_ID,
  trackingTokenHash: VALID_HASH,
  createdAt: '2026-12-19T01:30:00.000Z',
  updatedAt: '2026-12-19T01:45:00.000Z',
  neighbourhood: 'North Park Area',
  locationLabel: 'Behind Elm Street Bakery, private courtyard',
  coordinates: { lat: 28.5931, lng: 77.2194 },
  reporterLocation: { lat: 28.5945, lng: 77.2202 },
  species: 'cat',
  speciesConfirmedByHuman: true,
  conditions: ['wet_coat', 'shivering'],
  notes: 'Private reporter note with phone +91-90000-00000.',
  ambientTempC: 4,
  windKph: 18,
  imageKey: 'reports/WP-9F4K2M7Q8A/private-photo.jpg',
  urgency: {
    score: 76,
    level: 'critical',
    factors: [{ label: 'Severe cold exposure', points: 28, detail: '4°C outside' }],
  },
  urgencyKey: '076#2026-12-19T01:30:00.000Z',
  status: 'accepted',
  statusHistory: [
    {
      status: 'submitted',
      at: '2026-12-19T01:30:00.000Z',
      publicNote: 'Report submitted and waiting for shelter review.',
      actorLabel: 'Internal Intake Bot',
    },
    {
      status: 'accepted',
      at: '2026-12-19T01:45:00.000Z',
      publicNote: 'Shelter has accepted this case.',
      actorLabel: 'Responder Priya Sharma',
    },
  ],
  assignedShelterId: 'shelter-001',
  assignedShelterName: 'Northside Animal Care Collective',
  assignedResponderName: 'Priya Sharma',
  internalNotes: [
    {
      id: 'note-1',
      at: '2026-12-19T01:44:00.000Z',
      authorUserId: 'user-1',
      authorLabel: 'Coordinator',
      text: 'Internal shelter note: gate code 4421.',
    },
  ],
  outcomeSummary: 'Responder preparing warm carrier.',
  reporterContact: '+91-90000-00000',
}

function makeEvent(overrides?: Partial<HttpApiEvent>): HttpApiEvent {
  return {
    version: '2.0',
    routeKey: 'GET /track/{caseId}',
    rawPath: `/track/${VALID_CASE_ID}`,
    rawQueryString: '',
    headers: { 'x-tracking-token': VALID_TOKEN },
    pathParameters: { caseId: VALID_CASE_ID },
    requestContext: {
      accountId: '000000000000',
      apiId: 'local-api',
      domainName: 'example.execute-api.ap-south-1.amazonaws.com',
      domainPrefix: 'example',
      http: {
        method: 'GET',
        path: `/track/${VALID_CASE_ID}`,
        protocol: 'HTTP/1.1',
        sourceIp: '127.0.0.1',
        userAgent: 'unit-test/1.0',
      },
      requestId: 'req-track-001',
      routeKey: 'GET /track/{caseId}',
      stage: '$default',
      time: '19/Dec/2026:01:55:00 +0000',
      timeEpoch: 1797645300000,
    },
    isBase64Encoded: false,
    ...overrides,
  }
}

test('returns only public-safe report details for valid caseId and x-tracking-token header', async () => {
  const infoLogs: Array<{ message: string; meta: Record<string, unknown> }> = []
  const errorLogs: Array<{ message: string; meta: Record<string, unknown> }> = []

  const app = createTrackReportHandler({
    repository: {
      async getReportByCaseId(caseId) {
        assert.equal(caseId, VALID_CASE_ID)
        return STORED_REPORT
      },
    },
    env: { ALLOWED_ORIGIN: 'http://localhost:5173' },
    logger: {
      info: (message, meta) => infoLogs.push({ message, meta }),
      error: (message, meta) => errorLogs.push({ message, meta }),
    },
  })

  // Also verify case-insensitive header lookup and lowercase caseId normalization.
  const response = await app(
    makeEvent({
      headers: { 'X-Tracking-Token': VALID_TOKEN },
      pathParameters: { caseId: VALID_CASE_ID.toLowerCase() },
    }),
  )

  assert.equal(response.statusCode, 200)
  assert.equal(response.headers['Access-Control-Allow-Origin'], 'http://localhost:5173')
  assert.equal(response.headers['Cache-Control'], 'no-store')
  assert.equal(response.headers['X-Content-Type-Options'], 'nosniff')

  const body = JSON.parse(response.body) as Record<string, unknown>
  assert.equal(body.caseId, VALID_CASE_ID)
  assert.equal(body.species, 'cat')
  assert.equal(body.neighbourhood, 'North Park Area')
  assert.equal(body.status, 'accepted')
  assert.equal(body.urgencyLevel, 'critical')
  assert.equal(body.createdAt, '2026-12-19T01:30:00.000Z')
  assert.equal(body.updatedAt, '2026-12-19T01:45:00.000Z')
  assert.equal(body.assignedShelterName, 'Northside Animal Care Collective')
  assert.equal(body.outcomeSummary, 'Responder preparing warm carrier.')

  assert.deepEqual(body.statusHistory, [
    {
      status: 'submitted',
      at: '2026-12-19T01:30:00.000Z',
      publicNote: 'Report submitted and waiting for shelter review.',
    },
    {
      status: 'accepted',
      at: '2026-12-19T01:45:00.000Z',
      publicNote: 'Shelter has accepted this case.',
    },
  ])

  // Private fields MUST NEVER appear anywhere in the public tracking response.
  const forbiddenKeys = [
    'reporterContact',
    'coordinates',
    'reporterLocation',
    'locationLabel',
    'notes',
    'internalNotes',
    'imageKey',
    'trackingTokenHash',
    'trackingToken',
    'assignedShelterId',
    'assignedResponderName',
    'urgency',
    'urgencyKey',
  ]
  for (const key of forbiddenKeys) {
    assert.equal(key in body, false, `response must not expose ${key}`)
  }
  assert.equal(response.body.includes('+91-90000-00000'), false)
  assert.equal(response.body.includes('28.5931'), false)
  assert.equal(response.body.includes('Elm Street Bakery'), false)
  assert.equal(response.body.includes('gate code 4421'), false)
  assert.equal(response.body.includes('Priya Sharma'), false)
  assert.equal(response.body.includes('private-photo.jpg'), false)
  assert.equal(response.body.includes(VALID_HASH), false)
  assert.equal(response.body.includes(VALID_TOKEN), false)

  // Logs must NEVER leak token, hash, or private report details.
  assert.equal(errorLogs.length, 0)
  assert.equal(infoLogs.length, 1)
  const serializedLogs = JSON.stringify(infoLogs)
  assert.equal(serializedLogs.includes(VALID_TOKEN), false)
  assert.equal(serializedLogs.includes(VALID_HASH), false)
  assert.equal(serializedLogs.includes('+91-90000-00000'), false)
  assert.equal(serializedLogs.includes('28.5931'), false)
  assert.equal(serializedLogs.includes('gate code'), false)
})

test('rejects missing header token and ignores query string tokens without querying DB', async () => {
  let dbCalls = 0
  const app = createTrackReportHandler({
    repository: {
      async getReportByCaseId() {
        dbCalls += 1
        return STORED_REPORT
      },
    },
    env: {},
    logger: { info: () => {}, error: () => {} },
  })

  const missingHeader = await app(
    makeEvent({
      headers: {},
      rawQueryString: `token=${VALID_TOKEN}&trackingToken=${VALID_TOKEN}&x-tracking-token=${VALID_TOKEN}`,
      queryStringParameters: {
        token: VALID_TOKEN,
        trackingToken: VALID_TOKEN,
        'x-tracking-token': VALID_TOKEN,
      },
    }),
  )

  assert.equal(missingHeader.statusCode, 401)
  assert.equal(dbCalls, 0)
  assert.deepEqual(JSON.parse(missingHeader.body), {
    error: 'unauthorized',
    message: 'Invalid case ID or tracking token.',
    requestId: 'req-track-001',
  })

  const blankHeader = await app(makeEvent({ headers: { 'x-tracking-token': '   ' } }))
  assert.equal(blankHeader.statusCode, 401)
  assert.equal(dbCalls, 0)

  const whitespaceHeader = await app(
    makeEvent({ headers: { 'x-tracking-token': 'bad token with spaces' } }),
  )
  assert.equal(whitespaceHeader.statusCode, 401)
  assert.equal(dbCalls, 0)
})

test('invalid token and unknown caseId return identical responses and never leak secrets to logs', async () => {
  const wrongToken = generateTrackingToken()
  const logs: Array<{ message: string; meta: Record<string, unknown> }> = []

  const appFound = createTrackReportHandler({
    repository: {
      async getReportByCaseId() {
        return STORED_REPORT
      },
    },
    env: {},
    logger: {
      info: (message, meta) => logs.push({ message, meta }),
      error: (message, meta) => logs.push({ message, meta }),
    },
  })

  const appMissing = createTrackReportHandler({
    repository: {
      async getReportByCaseId() {
        return null
      },
    },
    env: {},
    logger: {
      info: (message, meta) => logs.push({ message, meta }),
      error: (message, meta) => logs.push({ message, meta }),
    },
  })

  const wrongResp = await appFound(makeEvent({ headers: { 'x-tracking-token': wrongToken } }))
  const missingResp = await appMissing(makeEvent({ headers: { 'x-tracking-token': VALID_TOKEN } }))

  assert.equal(wrongResp.statusCode, 401)
  assert.equal(missingResp.statusCode, 401)
  assert.equal(wrongResp.body, missingResp.body)

  const serializedLogs = JSON.stringify(logs)
  assert.equal(serializedLogs.includes(wrongToken), false)
  assert.equal(serializedLogs.includes(VALID_TOKEN), false)
  assert.equal(serializedLogs.includes(VALID_HASH), false)
  assert.equal(serializedLogs.includes(VALID_CASE_ID), false)
})

test('always runs token verification even when caseId does not exist', async () => {
  let verifyCalled = 0
  const app = createTrackReportHandler({
    repository: {
      async getReportByCaseId() {
        return null
      },
    },
    verifyToken: (supplied, storedHash) => {
      verifyCalled += 1
      return verifyTrackingToken(supplied, storedHash)
    },
    env: {},
    logger: { info: () => {}, error: () => {} },
  })

  const resp = await app(makeEvent())
  assert.equal(resp.statusCode, 401)
  assert.equal(verifyCalled, 1)
})

test('rejects malformed caseId with 400 and does not query DB', async () => {
  let dbCalls = 0
  const app = createTrackReportHandler({
    repository: {
      async getReportByCaseId() {
        dbCalls += 1
        return STORED_REPORT
      },
    },
    env: {},
    logger: { info: () => {}, error: () => {} },
  })

  for (const badId of ['', 'WP-123', 'WP-0000000000', '../secret', 'INVALID-ID']) {
    const resp = await app(makeEvent({ pathParameters: { caseId: badId } }))
    assert.equal(resp.statusCode, 400)
    assert.equal(JSON.parse(resp.body).error, 'invalid_case_id')
  }
  assert.equal(dbCalls, 0)
})

test('rejects non-GET methods, handles unexpected DB errors safely, and never emits wildcard CORS', async () => {
  const errorLogs: Array<{ message: string; meta: Record<string, unknown> }> = []
  const app = createTrackReportHandler({
    repository: {
      async getReportByCaseId() {
        throw new Error('DynamoDB sensitive error 999')
      },
    },
    env: { ALLOWED_ORIGIN: '*' },
    logger: {
      info: () => {},
      error: (message, meta) => errorLogs.push({ message, meta }),
    },
  })

  const postResp = await app(
    makeEvent({
      requestContext: {
        ...makeEvent().requestContext,
        http: { ...makeEvent().requestContext.http, method: 'POST' },
      },
    }),
  )
  assert.equal(postResp.statusCode, 405)

  const errResp = await app(makeEvent())
  assert.equal(errResp.statusCode, 500)
  assert.equal(errResp.headers['Access-Control-Allow-Origin'], undefined)
  assert.equal(errResp.body.includes('sensitive error 999'), false)
  assert.equal(errorLogs.length, 1)
  assert.equal(JSON.stringify(errorLogs[0]).includes('sensitive error 999'), false)
  assert.equal(JSON.stringify(errorLogs[0]).includes(VALID_TOKEN), false)

  const prevTable = process.env.REPORTS_TABLE_NAME
  delete process.env.REPORTS_TABLE_NAME
  const origErr = console.error
  console.error = () => {}
  try {
    const misconfigResp = await defaultHandler(makeEvent())
    assert.equal(misconfigResp.statusCode, 500)
  } finally {
    console.error = origErr
    if (prevTable !== undefined) process.env.REPORTS_TABLE_NAME = prevTable
  }
})

test('tracking verification and caseId format helpers behave securely', () => {
  assert.equal(isValidCaseId(VALID_CASE_ID), true)
  assert.equal(isValidCaseId('WP-INVALID!'), false)
  assert.equal(isValidCaseId('WP-0O1I234567'), false)

  assert.equal(verifyTrackingToken(VALID_TOKEN, VALID_HASH), true)
  assert.equal(verifyTrackingToken(VALID_TOKEN.toUpperCase() === VALID_TOKEN ? 'x' : generateTrackingToken(), VALID_HASH), false)
  assert.equal(verifyTrackingToken('', VALID_HASH), false)
  assert.equal(verifyTrackingToken(VALID_TOKEN, 'not-a-hex-hash'), false)
  assert.equal(verifyTrackingToken(VALID_TOKEN, 'a'.repeat(63)), false)
})
