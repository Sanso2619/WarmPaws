import assert from 'node:assert/strict'
import test from 'node:test'
import {
  createShelterProfileHandler,
  type ShelterGroupActivator,
  type ShelterProfileRepository,
} from '../src/functions/shelter-profile/app.ts'
import { authorizeVerifiedShelter } from '../src/shared/shelter/auth.ts'
import type { HttpApiEvent, ShelterRecord } from '../src/shared/types/index.ts'

function makeEvent(overrides: Partial<HttpApiEvent> & {
  method?: string
  path?: string
  claims?: Record<string, string | boolean | string[]>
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
  const records = initial.map((r) => ({ ...r }))
  return {
    records,
    async getShelterByOwnerUserId(ownerUserId) {
      return records.find((r) => r.ownerUserId === ownerUserId) ?? null
    },
    async existsByOrganisationCode(code) {
      return records.some((r) => r.organisationCode === code)
    },
    async createActiveShelter(record) {
      records.push({ ...record })
    },
    async activatePendingShelter({ shelterId, activatedAt }) {
      const idx = records.findIndex((r) => r.shelterId === shelterId && r.verificationStatus === 'pending')
      if (idx === -1) {
        throw new Error('ConditionalCheckFailedException')
      }
      records[idx] = {
        ...records[idx],
        verificationStatus: 'verified',
        verifiedAt: activatedAt,
        updatedAt: activatedAt,
        verificationSummary: 'Automatically activated after Cognito email verification.',
      }
      return { ...records[idx] }
    },
  }
}

function makeActivator(options: { fail?: boolean } = {}): ShelterGroupActivator & { addedUsers: string[] } {
  const addedUsers: string[] = []
  return {
    addedUsers,
    async addUserToVerifiedSheltersGroup(username) {
      if (options.fail) {
        throw new Error('CognitoServiceUnavailable')
      }
      addedUsers.push(username)
    },
  }
}

test('rejects unauthenticated callers and unverified or missing email_verified claims', async () => {
  const repo = makeRepo()
  const groupActivator = makeActivator()
  const handler = createShelterProfileHandler({ repository: repo, groupActivator })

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

  const missingEmailClaim = await handler(
    makeEvent({
      claims: { sub: 'sub-2', email: 'new@shelter.org' },
      body: JSON.stringify({ shelterName: 'New Shelter', contactPhone: '+919876543210' }),
    }),
  )
  assert.equal(missingEmailClaim.statusCode, 403)
  assert.equal(JSON.parse(missingEmailClaim.body).error, 'email_not_verified')

  assert.equal(repo.records.length, 0)
  assert.equal(groupActivator.addedUsers.length, 0)
})

test('auto-activates email-verified shelter profile, adds to verified_shelters group, hides internal fields, and logs no PII', async () => {
  const repo = makeRepo()
  const groupActivator = makeActivator()
  const logs: Array<Record<string, unknown>> = []
  const handler = createShelterProfileHandler({
    repository: repo,
    groupActivator,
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
      claims: { sub: 'cognito-sub-42', email: 'team@greenhaven.org', email_verified: 'true' },
      body: JSON.stringify({
        shelterName: 'Green Haven Rescue',
        contactPhone: '+91 98765 43210',
        contactEmail: 'spoof@attacker.example',
        shelterId: 'shl-ffffffffffffffff',
        ownerUserId: 'another-user',
        organisationCode: 'SPOOFED',
        verificationStatus: 'suspended',
        role: 'platform_approvers',
      }),
    }),
  )

  assert.equal(res.statusCode, 201)
  const body = JSON.parse(res.body)
  assert.equal(body.shelterId, 'shl-0123456789abcdef')
  assert.equal(body.organisationCode, 'WP-ABCDEFGHJK')
  assert.equal(body.contactEmail, 'team@greenhaven.org')
  assert.equal(body.verificationStatus, 'verified')
  assert.equal('verificationSummary' in body, false)
  assert.equal('verificationNote' in body, false)
  assert.equal('verifiedByUserId' in body, false)

  assert.equal(repo.records.length, 1)
  assert.equal(repo.records[0].ownerUserId, 'cognito-sub-42')
  assert.equal(repo.records[0].verificationStatus, 'verified')
  assert.equal(repo.records[0].verifiedAt, '2026-12-20T04:00:00.000Z')
  assert.deepEqual(groupActivator.addedUsers, ['cognito-sub-42'])

  // No sensitive PII logged
  const serializedLogs = JSON.stringify(logs)
  assert.equal(serializedLogs.includes('team@greenhaven.org'), false)
  assert.equal(serializedLogs.includes('98765'), false)
  assert.equal(serializedLogs.includes('cognito-sub-42'), false)

  // Duplicate attempt on verified profile is idempotent and ensures group sync
  const dup = await handler(
    makeEvent({
      claims: { sub: 'cognito-sub-42', email: 'team@greenhaven.org', email_verified: true },
      body: JSON.stringify({ shelterName: 'Another Name', contactPhone: '+919876543210' }),
    }),
  )
  assert.equal(dup.statusCode, 200)
  assert.equal(JSON.parse(dup.body).verificationStatus, 'verified')
  assert.equal(JSON.parse(dup.body).shelterName, 'Green Haven Rescue')
  assert.deepEqual(groupActivator.addedUsers, ['cognito-sub-42', 'cognito-sub-42'])

  // GET /shelter/profile returns own safe active view
  const getRes = await handler(
    makeEvent({
      method: 'GET',
      path: '/shelter/profile',
      claims: { sub: 'cognito-sub-42', email: 'team@greenhaven.org', email_verified: true },
    }),
  )
  assert.equal(getRes.statusCode, 200)
  assert.equal(JSON.parse(getRes.body).verificationStatus, 'verified')
})

test('promotes legacy pending profile to verified preserving identity/details, adds to verified_shelters, and avoids duplicates', async () => {
  const legacyPending: ShelterRecord = {
    shelterId: 'shl-legacy0000000001',
    ownerUserId: 'legacy-sub-1',
    organisationCode: 'WP-LEGACY0001',
    shelterName: 'Legacy Shelter',
    verificationStatus: 'pending',
    primaryRegion: 'South Delhi',
    contactEmail: 'legacy@shelter.org',
    contactPhone: '+919876543210',
    createdAt: '2026-12-19T00:00:00.000Z',
    updatedAt: '2026-12-19T00:00:00.000Z',
  }
  const repo = makeRepo([legacyPending])
  const groupActivator = makeActivator()
  const logs: Array<Record<string, unknown>> = []
  const handler = createShelterProfileHandler({
    repository: repo,
    groupActivator,
    now: () => new Date('2026-12-20T05:00:00.000Z'),
    logger: {
      info: (_msg, meta) => logs.push(meta),
      error: (_msg, meta) => logs.push(meta),
    },
  })

  // Unverified email must still be rejected even when a legacy pending profile exists.
  const denied = await handler(
    makeEvent({
      claims: { sub: 'legacy-sub-1', email: 'legacy@shelter.org', email_verified: false },
      body: JSON.stringify({}),
    }),
  )
  assert.equal(denied.statusCode, 403)
  assert.equal(JSON.parse(denied.body).error, 'email_not_verified')
  assert.equal(repo.records[0].verificationStatus, 'pending')
  assert.equal(groupActivator.addedUsers.length, 0)

  // Email-verified sign-in activates the SAME profile even if request body carries fallback/different values.
  const res = await handler(
    makeEvent({
      claims: { sub: 'legacy-sub-1', email: 'legacy@shelter.org', email_verified: true },
      body: JSON.stringify({
        shelterName: 'Different Fallback Name',
        contactPhone: '0000000',
        shelterId: 'shl-spoofed000000000',
        organisationCode: 'WP-SPOOFED00',
      }),
    }),
  )
  assert.equal(res.statusCode, 200)
  const body = JSON.parse(res.body)
  assert.equal(body.shelterId, 'shl-legacy0000000001')
  assert.equal(body.organisationCode, 'WP-LEGACY0001')
  assert.equal(body.shelterName, 'Legacy Shelter')
  assert.equal(body.contactEmail, 'legacy@shelter.org')
  assert.equal(body.contactPhone, '+919876543210')
  assert.equal(body.primaryRegion, 'South Delhi')
  assert.equal(body.createdAt, '2026-12-19T00:00:00.000Z')
  assert.equal(body.verificationStatus, 'verified')

  assert.equal(repo.records.length, 1)
  assert.equal(repo.records[0].verificationStatus, 'verified')
  assert.equal(repo.records[0].verifiedAt, '2026-12-20T05:00:00.000Z')
  assert.deepEqual(groupActivator.addedUsers, ['legacy-sub-1'])

  const serializedLogs = JSON.stringify(logs)
  assert.equal(serializedLogs.includes('legacy@shelter.org'), false)
  assert.equal(serializedLogs.includes('98765'), false)
  assert.equal(serializedLogs.includes('legacy-sub-1'), false)
})

test('handles concurrent activation conflicts cleanly for legacy pending profiles', async () => {
  const legacyPending: ShelterRecord = {
    shelterId: 'shl-race000000000001',
    ownerUserId: 'race-sub-1',
    organisationCode: 'WP-RACE000001',
    shelterName: 'Race Shelter',
    verificationStatus: 'pending',
    primaryRegion: 'West Delhi',
    contactEmail: 'race@shelter.org',
    contactPhone: '+919876543210',
    createdAt: '2026-12-19T00:00:00.000Z',
    updatedAt: '2026-12-19T00:00:00.000Z',
  }

  let currentStatus: ShelterRecord['verificationStatus'] = 'verified'
  let callCount = 0
  const repo: ShelterProfileRepository = {
    async getShelterByOwnerUserId() {
      const state = callCount++ === 0 ? 'pending' : currentStatus
      return { ...legacyPending, verificationStatus: state }
    },
    async existsByOrganisationCode() {
      return false
    },
    async createActiveShelter() {
      throw new Error('should_not_create_duplicate')
    },
    async activatePendingShelter() {
      const err = new Error('ConditionalCheckFailedException')
      err.name = 'ConditionalCheckFailedException'
      throw err
    },
  }

  const groupActivator = makeActivator()
  const handler = createShelterProfileHandler({ repository: repo, groupActivator })

  const verifiedRes = await handler(
    makeEvent({
      claims: { sub: 'race-sub-1', email: 'race@shelter.org', email_verified: true },
      body: JSON.stringify({}),
    }),
  )
  assert.equal(verifiedRes.statusCode, 200)
  assert.equal(JSON.parse(verifiedRes.body).shelterId, 'shl-race000000000001')
  assert.equal(JSON.parse(verifiedRes.body).verificationStatus, 'verified')
  assert.deepEqual(groupActivator.addedUsers, ['race-sub-1'])

  // If concurrent admin action suspended the profile, stay blocked and do not add group membership.
  currentStatus = 'suspended'
  callCount = 0
  const suspendedActivator = makeActivator()
  const suspendedHandler = createShelterProfileHandler({
    repository: repo,
    groupActivator: suspendedActivator,
  })
  const suspendedRes = await suspendedHandler(
    makeEvent({
      claims: { sub: 'race-sub-1', email: 'race@shelter.org', email_verified: true },
      body: JSON.stringify({}),
    }),
  )
  assert.equal(suspendedRes.statusCode, 403)
  assert.equal(JSON.parse(suspendedRes.body).error, 'account_suspended')
  assert.equal(suspendedActivator.addedUsers.length, 0)
})

test('blocks suspended shelter accounts without adding them to verified_shelters', async () => {
  const suspended: ShelterRecord = {
    shelterId: 'shl-suspended000001',
    ownerUserId: 'susp-sub-1',
    organisationCode: 'WP-SUSP000001',
    shelterName: 'Suspended Shelter',
    verificationStatus: 'suspended',
    primaryRegion: 'North Delhi',
    contactEmail: 'susp@shelter.org',
    contactPhone: '+919876543210',
    createdAt: '2026-12-19T00:00:00.000Z',
    updatedAt: '2026-12-19T00:00:00.000Z',
  }
  const repo = makeRepo([suspended])
  const groupActivator = makeActivator()
  const handler = createShelterProfileHandler({ repository: repo, groupActivator })

  const res = await handler(
    makeEvent({
      claims: { sub: 'susp-sub-1', email: 'susp@shelter.org', email_verified: true },
      body: JSON.stringify({}),
    }),
  )
  assert.equal(res.statusCode, 403)
  assert.equal(JSON.parse(res.body).error, 'account_suspended')
  assert.equal(repo.records[0].verificationStatus, 'suspended')
  assert.equal(groupActivator.addedUsers.length, 0)
})

test('returns 502 group_sync_failed when Cognito group activation fails', async () => {
  const repo = makeRepo()
  const failingActivator = makeActivator({ fail: true })
  const handler = createShelterProfileHandler({
    repository: repo,
    groupActivator: failingActivator,
    generateShelterId: () => 'shl-syncfail00000001',
    generateOrganisationCode: () => 'WP-SYNCFAIL01',
  })

  const res = await handler(
    makeEvent({
      claims: { sub: 'sub-sync-1', email: 'sync@shelter.org', email_verified: true },
      body: JSON.stringify({ shelterName: 'Sync Retry Shelter', contactPhone: '+919876543210' }),
    }),
  )
  assert.equal(res.statusCode, 502)
  assert.equal(JSON.parse(res.body).error, 'group_sync_failed')
  assert.equal(repo.records.length, 1)
  assert.equal(repo.records[0].verificationStatus, 'verified')

  // Retry succeeds idempotently when Cognito recovers
  const recoveredHandler = createShelterProfileHandler({
    repository: repo,
    groupActivator: makeActivator(),
  })
  const retry = await recoveredHandler(
    makeEvent({
      claims: { sub: 'sub-sync-1', email: 'sync@shelter.org', email_verified: true },
      body: JSON.stringify({ shelterName: 'Sync Retry Shelter', contactPhone: '+919876543210' }),
    }),
  )
  assert.equal(retry.statusCode, 200)
  assert.equal(JSON.parse(retry.body).verificationStatus, 'verified')
})

test('validates registration fields and returns 404 when profile does not exist', async () => {
  const repo = makeRepo()
  const groupActivator = makeActivator()
  const handler = createShelterProfileHandler({ repository: repo, groupActivator })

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
  assert.equal(groupActivator.addedUsers.length, 0)
})

test('authorizeVerifiedShelter blocks unverified email claims while allowing email-verified active shelters', async () => {
  const activeShelter: ShelterRecord = {
    shelterId: 'shl-active000000001',
    ownerUserId: 'active-sub-1',
    organisationCode: 'WP-ACTIVE0001',
    shelterName: 'Active Shelter',
    verificationStatus: 'verified',
    primaryRegion: 'Central Delhi',
    contactEmail: 'active@shelter.org',
    contactPhone: '+919876543210',
    createdAt: '2026-12-19T00:00:00.000Z',
    updatedAt: '2026-12-19T00:00:00.000Z',
  }
  const shelterRepo = {
    async getShelterByOwnerUserId(userId: string) {
      return userId === activeShelter.ownerUserId ? activeShelter : null
    },
  }

  const deniedEmail = await authorizeVerifiedShelter(
    makeEvent({
      claims: {
        sub: 'active-sub-1',
        email_verified: false,
        'cognito:groups': ['verified_shelters'],
      },
    }),
    shelterRepo,
  )
  assert.equal(deniedEmail.ok, false)
  if (!deniedEmail.ok) {
    assert.equal(deniedEmail.statusCode, 403)
  }

  const allowed = await authorizeVerifiedShelter(
    makeEvent({
      claims: {
        sub: 'active-sub-1',
        email_verified: true,
        'cognito:groups': ['verified_shelters'],
      },
    }),
    shelterRepo,
  )
  assert.equal(allowed.ok, true)
  if (allowed.ok) {
    assert.equal(allowed.identity.shelterId, 'shl-active000000001')
  }
})
