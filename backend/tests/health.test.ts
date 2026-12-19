import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import test from 'node:test'
import { buildHealthPayload, handler } from '../src/functions/health/app.ts'
import type { HttpApiEvent } from '../src/shared/types/index.ts'

const sampleEventPath = resolve(import.meta.dirname, '../events/sample-event.json')
const sampleEvent = JSON.parse(readFileSync(sampleEventPath, 'utf8')) as HttpApiEvent

test('returns 200 JSON health payload with safe headers', async () => {
  const previousEnv = process.env.ENVIRONMENT_NAME
  const previousOrigin = process.env.ALLOWED_ORIGIN
  const previousVersion = process.env.SERVICE_VERSION

  process.env.ENVIRONMENT_NAME = 'development'
  process.env.ALLOWED_ORIGIN = 'http://localhost:5173'
  process.env.SERVICE_VERSION = '0.1.0'

  try {
    const response = await handler(sampleEvent)
    assert.equal(response.statusCode, 200)
    assert.equal(response.headers['Content-Type'], 'application/json; charset=utf-8')
    assert.equal(response.headers['Cache-Control'], 'no-store')
    assert.equal(response.headers['X-Content-Type-Options'], 'nosniff')
    assert.equal(response.headers['Access-Control-Allow-Origin'], 'http://localhost:5173')
    assert.equal(response.headers['Vary'], 'Origin')

    const body = JSON.parse(response.body) as Record<string, unknown>
    assert.equal(body.status, 'ok')
    assert.equal(body.service, 'warmpaws-api')
    assert.equal(body.environment, 'development')
    assert.equal(body.version, '0.1.0')
    assert.equal(typeof body.timestamp, 'string')
    assert.ok(!Number.isNaN(Date.parse(String(body.timestamp))))
  } finally {
    process.env.ENVIRONMENT_NAME = previousEnv
    process.env.ALLOWED_ORIGIN = previousOrigin
    process.env.SERVICE_VERSION = previousVersion
  }
})

test('never emits wildcard Access-Control-Allow-Origin header', async () => {
  const previousOrigin = process.env.ALLOWED_ORIGIN
  process.env.ALLOWED_ORIGIN = '*'

  try {
    const response = await handler(sampleEvent)
    assert.equal(response.statusCode, 200)
    assert.equal(response.headers['Access-Control-Allow-Origin'], undefined)
  } finally {
    process.env.ALLOWED_ORIGIN = previousOrigin
  }
})

test('rejects unsupported HTTP methods with 405', async () => {
  const postEvent: HttpApiEvent = {
    ...sampleEvent,
    routeKey: 'POST /health',
    requestContext: {
      ...sampleEvent.requestContext,
      http: {
        ...sampleEvent.requestContext.http,
        method: 'POST',
      },
    },
  }

  const response = await handler(postEvent)
  assert.equal(response.statusCode, 405)
  const body = JSON.parse(response.body) as Record<string, unknown>
  assert.equal(body.error, 'method_not_allowed')
  assert.equal(body.requestId, 'sample-request-id-001')
})

test('buildHealthPayload uses provided clock and defaults safely', () => {
  const fixedDate = new Date('2026-12-19T01:00:00.000Z')
  const payload = buildHealthPayload({}, fixedDate)
  assert.deepEqual(payload, {
    status: 'ok',
    service: 'warmpaws-api',
    environment: 'development',
    version: '0.1.0',
    timestamp: '2026-12-19T01:00:00.000Z',
  })
})

test('returns 500 JSON without leaking stack traces on unexpected error', async () => {
  const originalToIso = Date.prototype.toISOString
  const originalConsoleError = console.error
  const logged: unknown[][] = []

  console.error = (...args: unknown[]) => {
    logged.push(args)
  }
  Date.prototype.toISOString = () => {
    throw new Error('simulated clock failure')
  }

  try {
    const response = await handler(sampleEvent)
    assert.equal(response.statusCode, 500)
    const body = JSON.parse(response.body) as Record<string, unknown>
    assert.equal(body.error, 'internal_error')
    assert.equal(body.message, 'Unable to complete health check.')
    assert.equal(body.requestId, 'sample-request-id-001')
    assert.ok(!response.body.includes('simulated clock failure'))
    assert.equal(logged.length, 1)
  } finally {
    Date.prototype.toISOString = originalToIso
    console.error = originalConsoleError
  }
})
