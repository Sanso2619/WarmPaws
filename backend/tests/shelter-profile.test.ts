import assert from 'node:assert/strict'
import test from 'node:test'
import {
  createShelterProfileHandler,
  type ShelterProfileRepository,
} from '../src/functions/shelter-profile/app.ts'
import type { HttpApiEvent, ShelterRecord } from '../src/shared/types/index.ts'

function makeEvent(overrides: Partial<HttpApiEvent> & {
  method?: string
  path?: string
  claims?: Record<string, string | boolean>
} = {}): HttpApiEvent {
  const method = overrides.method ?? 'POST'
  const path = overrides.path ?? '/shelter/register'
  return {
    version: '2.0',
    routeKey: `${method} ${path}`,
    rawPath: path,
    rawQueryString: '',
    headers: {},
    requestContext: {
      accountId: '000000000000',
      apiId: 'test',
      domainName: 'api.example.com',
      domainPrefix: 'api',
      http: { method, path, protocol: 'HTTP/1.1', sourceIp: '203.0.113.10', userAgent: 'test' },
      requestId: 'req-profile-1',
      routeKey: `${method} ${path}`,
      stage: '$default',
      time: '20/Dec/2026:00:00:00 +0000',
      timeEpoch: 1797724800000,
      ...(overrides.claims
        ? { authorizer: { jwt: { claims: overrides.claims } } }
        : {}),
    },
    body: overrides.body,
    isBase64Encoded: false,
  }
}

function makeRepo(initial: ShelterRecord[] = []): ShelterProfileRepository & { records: ShelterRecord[] } {
  const records = [...initial]
  return {
    records,
    async getShelterByOwnerUserId(ownerUserId) {
      return records.find((r) => r.ownerUserId === ownerUserId) ?? null
    },
    async existsByOrganisationCode(code) {
      return records.some((r) => r.organisationCode === code)
    },
    async createPendingShelter(record) {
      records.push(record)
    },
  }
}

test('rejects unauthenticated callers and unverified email addresses', async () => {
  const repo = makeRepo()
  const handler = createShelterProfileHandler({ repository: repo })

  const unauth = await handler(makeEvent({ method: 'GET', path: '/shelter/profile' }))
  assert.equal(unauth.statusCode, 401)

  const unverifiedEmail = await handler(
    makeEvent({
      claims: { sub: 'sub-1', email: 'new@shelter.org', email_verified: false },
      body: JSON.stringify({ shelterName: 'New Shelter', contactPhone: '+919876543210' }),
    }),
  )
  assert.equal(unverifiedEmail.statusCode, 403)
  assert.equal(JSON.parse(unverifiedEmail.body).error, 'email_not_verified')
  assert.equal(repo.records.length, 0)
})

test('creates pending shelter profile ignoring spoofed fields and hides internal fields', async () => {
  const repo = makeRepo()
  const logs: Array<Record<string, unknown>> = []
  const handler = createShelterProfileHandler({
    repository: repo,
    now: () => new Date('2026-12-20T04:00:00.000Z'),
    generateShelterId: () => 'shl-0123456789abcdef',
    generateOrganisationCode: () => 'WP-ABCDEFGHJK',
    logger: {
      info: (_msg, meta) => logs.push(meta),
      error: (_msg, meta) => logs.push(meta),
    },
  })

  const res = await handler(
    makeEvent({
      claims: { sub: 'cognito-sub-42', email: 'team@greenhaven.org', email_verified: true },
      body: JSON.stringify({
        shelterName: 'Green Haven Rescue',
        contactPhone: '+91 98765 43210',
        contactEmail: 'spoof@attacker.example',
        shelterId: 'shl-ffffffffffffffff',
        ownerUserId: 'another-user',
        organisationCode: 'SPOOFED',
        verificationStatus: 'verified',
        role: 'platform_approvers',
      }),
    }),
  )

  assert.equal(res.statusCode, 201)
  const body = JSON.parse(res.body)
  assert.equal(body.shelterId, 'shl-0123456789abcdef')
  assert.equal(body.organisationCode, 'WP-ABCDEFGHJK')
  assert.equal(body.contactEmail, 'team@greenhaven.org')
  assert.equal(body.verificationStatus, 'pending')
  assert.equal('verificationSummary' in body, false)
  assert.equal('verificationNote' in body, false)
  assert.equal('verifiedByUserId' in body, false)

  assert.equal(repo.records.length, 1)
  assert.equal(repo.records[0].ownerUserId, 'cognito-sub-42')
  assert.equal(repo.records[0].verificationStatus, 'pending')
  assert.equal(repo.records[0].primaryRegionKey, undefined)

  // No sensitive PII logged
  const serializedLogs = JSON.stringify(logs)
  assert.equal(serializedLogs.includes('team@greenhaven.org'), false)
  assert.equal(serializedLogs.includes('98765'), false)
  assert.equal(serializedLogs.includes('cognito-sub-42'), false)

  // Duplicate attempt rejected (cannot reset/overwrite existing profile)
  const dup = await handler(
    makeEvent({
      claims: { sub: 'cognito-sub-42', email: 'team@greenhaven.org', email_verified: true },
      body: JSON.stringify({ shelterName: 'Another Name', contactPhone: '+919876543210' }),
    }),
  )
  assert.equal(dup.statusCode, 409)
  assert.equal(JSON.parse(dup.body).error, 'profile_exists')

  // GET /shelter/profile returns own safe pending view
  const getRes = await handler(
    makeEvent({
      method: 'GET',
      path: '/shelter/profile',
      claims: { sub: 'cognito-sub-42', email: 'team@greenhaven.org', email_verified: true },
    }),
  )
  assert.equal(getRes.statusCode, 200)
  assert.equal(JSON.parse(getRes.body).verificationStatus, 'pending')
})

test('validates registration fields and returns 404 when profile does not exist', async () => {
  const repo = makeRepo()
  const handler = createShelterProfileHandler({ repository: repo })

  const missing = await handler(
    makeEvent({
      method: 'GET',
      path: '/shelter/profile',
      claims: { sub: 'unknown-sub', email_verified: true },
    }),
  )
  assert.equal(missing.statusCode, 404)

  const invalid = await handler(
    makeEvent({
      claims: { sub: 'sub-99', email: 'ok@shelter.org', email_verified: true },
      body: JSON.stringify({ shelterName: 'A', contactPhone: 'abc' }),
    }),
  )
  assert.equal(invalid.statusCode, 400)
  const err = JSON.parse(invalid.body)
  assert.equal(err.error, 'validation_failed')
  assert.equal(err.details.length, 2)
})
