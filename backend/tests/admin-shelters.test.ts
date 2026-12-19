import assert from 'node:assert/strict'
import test from 'node:test'
import { createAdminSheltersHandler } from '../src/functions/admin-shelters/app.ts'
import {
  generateShelterId,
  isValidShelterId,
} from '../src/shared/admin/shelterOnboarding.ts'
import type { AdminSheltersRepository } from '../src/shared/storage/adminSheltersRepository.ts'
import type { CognitoShelterAdmin } from '../src/shared/storage/cognitoAdminClient.ts'
import type { HttpApiEvent, ShelterRecord } from '../src/shared/types/index.ts'

const APPROVER_CLAIMS = {
  sub: 'platform-owner-01',
  'cognito:groups': ['platform_approvers'],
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
        sourceIp: '198.51.100.4',
        userAgent: 'unit-test/1.0',
      },
      authorizer: input.claims ? { jwt: { claims: input.claims } } : undefined,
      requestId: 'req-admin-001',
      routeKey: input.routeKey,
      stage: '$default',
      time: '19/Dec/2026:11:00:00 +0000',
      timeEpoch: 1797678000000,
    },
    isBase64Encoded: false,
  }
}

function makeMemoryHarness() {
  const shelters = new Map<string, ShelterRecord>()
  const addedToGroup: string[] = []
  const removedFromGroup: string[] = []
  const invitedEmails: string[] = []
  let conflictNextDecision = false
  let inviteError: Error | null = null
  let groupSyncError: Error | null = null

  const sheltersRepository: AdminSheltersRepository = {
    async getShelterById(id) {
      return shelters.get(id) ?? null
    },
    async existsByOrganisationCode(code) {
      return Array.from(shelters.values()).some((s) => s.organisationCode === code)
    },
    async existsByOwnerUserId(sub) {
      return Array.from(shelters.values()).some((s) => s.ownerUserId === sub)
    },
    async listByVerificationStatus(status, limit) {
      return Array.from(shelters.values())
        .filter((s) => s.verificationStatus === status)
        .slice(0, limit)
    },
    async createPendingShelter(record) {
      shelters.set(record.shelterId, { ...record })
    },
    async attachInvitedUser(input) {
      const existing = shelters.get(input.shelterId)
      if (!existing || existing.ownerUserId || existing.verificationStatus === 'suspended') {
        const err = new Error('conflict')
        err.name = 'ConditionalCheckFailedException'
        throw err
      }
      const updated: ShelterRecord = {
        ...existing,
        ownerUserId: input.ownerUserId,
        invitedEmail: input.invitedEmail,
        updatedAt: input.updatedAt,
      }
      shelters.set(updated.shelterId, updated)
      return updated
    },
    async applyVerificationDecision(input) {
      if (conflictNextDecision) {
        conflictNextDecision = false
        const err = new Error('conflict')
        err.name = 'ConditionalCheckFailedException'
        throw err
      }
      const existing = shelters.get(input.shelterId)
      if (!existing) {
        const err = new Error('missing')
        err.name = 'ConditionalCheckFailedException'
        throw err
      }
      if (input.decision === 'approve' && existing.verificationStatus !== 'pending') {
        const err = new Error('not_pending')
        err.name = 'ConditionalCheckFailedException'
        throw err
      }
      if (input.decision === 'reject' && existing.verificationStatus === 'suspended') {
        const err = new Error('already_suspended')
        err.name = 'ConditionalCheckFailedException'
        throw err
      }
      const updated: ShelterRecord = {
        ...existing,
        verificationStatus: input.decision === 'approve' ? 'verified' : 'suspended',
        updatedAt: input.decidedAt,
        verifiedByUserId: input.decidedByUserId,
        ...(input.decision === 'approve'
          ? { verifiedAt: input.decidedAt }
          : { rejectedAt: input.decidedAt }),
        ...(input.verificationNote ? { verificationNote: input.verificationNote } : {}),
      }
      shelters.set(updated.shelterId, updated)
      return updated
    },
  }

  const cognitoAdmin: CognitoShelterAdmin = {
    async inviteShelterUser(input) {
      if (inviteError) {
        const err = inviteError
        inviteError = null
        throw err
      }
      invitedEmails.push(input.email)
      return { userSub: `cognito-sub-${invitedEmails.length}` }
    },
    async addUserToVerifiedSheltersGroup(username) {
      if (groupSyncError) {
        const err = groupSyncError
        groupSyncError = null
        throw err
      }
      addedToGroup.push(username)
    },
    async removeUserFromVerifiedSheltersGroup(username) {
      removedFromGroup.push(username)
    },
  }

  return {
    shelters,
    addedToGroup,
    removedFromGroup,
    invitedEmails,
    setConflictNextDecision(v: boolean) {
      conflictNextDecision = v
    },
    setInviteError(err: Error | null) {
      inviteError = err
    },
    setGroupSyncError(err: Error | null) {
      groupSyncError = err
    },
    sheltersRepository,
    cognitoAdmin,
  }
}

test('blocks unauthenticated users, ordinary shelter accounts, and spoofed groups', async () => {
  const h = makeMemoryHarness()
  const app = createAdminSheltersHandler({
    sheltersRepository: h.sheltersRepository,
    cognitoAdmin: h.cognitoAdmin,
    env: {},
    logger: { info: () => {}, error: () => {} },
  })

  // Unauthenticated -> 401
  assert.equal(
    (await app(makeEvent({ method: 'GET', path: '/admin/shelters', routeKey: 'GET /admin/shelters' }))).statusCode,
    401,
  )

  // Ordinary verified shelter account -> 403
  assert.equal(
    (
      await app(
        makeEvent({
          method: 'POST',
          path: '/admin/shelters',
          routeKey: 'POST /admin/shelters',
          claims: { sub: 'shelter-user', 'cognito:groups': ['verified_shelters'] },
          body: JSON.stringify({}),
        }),
      )
    ).statusCode,
    403,
  )

  // Substring spoof group -> 403
  assert.equal(
    (
      await app(
        makeEvent({
          method: 'POST',
          path: '/admin/shelters',
          routeKey: 'POST /admin/shelters',
          claims: { sub: 'attacker', 'cognito:groups': 'fake_platform_approvers' },
          body: JSON.stringify({}),
        }),
      )
    ).statusCode,
    403,
  )
})

test('creates pending shelter ignoring self-verified/owner spoof fields and prevents duplicates', async () => {
  const h = makeMemoryHarness()
  const app = createAdminSheltersHandler({
    sheltersRepository: h.sheltersRepository,
    cognitoAdmin: h.cognitoAdmin,
    now: () => new Date('2026-12-19T11:00:00.000Z'),
    env: {},
    logger: { info: () => {}, error: () => {} },
  })

  const createBody = JSON.stringify({
    shelterName: 'Southside Animal Care',
    organisationCode: 'wp-south-01',
    contactEmail: 'Ops@Southside.Example',
    contactPhone: '+91-9876543210',
    primaryRegion: 'South District',
    verificationSummary: 'Registered charity verified via NGO registry check.',
    // Spoofed fields that MUST be ignored:
    shelterId: 'shl-spoofed',
    verificationStatus: 'verified',
    role: 'platform_approvers',
    ownerUserId: 'attacker-sub',
  })

  const resp = await app(
    makeEvent({
      method: 'POST',
      path: '/admin/shelters',
      routeKey: 'POST /admin/shelters',
      claims: APPROVER_CLAIMS,
      body: createBody,
    }),
  )
  assert.equal(resp.statusCode, 201)
  const created = JSON.parse(resp.body) as Record<string, unknown>
  assert.equal(isValidShelterId(String(created.shelterId)), true)
  assert.notEqual(created.shelterId, 'shl-spoofed')
  assert.equal(created.organisationCode, 'WP-SOUTH-01')
  assert.equal(created.contactEmail, 'ops@southside.example')
  assert.equal(created.verificationStatus, 'pending')
  assert.equal(created.hasAssignedUser, false)

  // Duplicate organisationCode -> 409 Conflict
  const dupResp = await app(
    makeEvent({
      method: 'POST',
      path: '/admin/shelters',
      routeKey: 'POST /admin/shelters',
      claims: APPROVER_CLAIMS,
      body: createBody,
    }),
  )
  assert.equal(dupResp.statusCode, 409)
  assert.equal(h.addedToGroup.length, 0)
})

test('invites user without verified group, handles invite failures, approves atomically, and removes group on reject', async () => {
  const h = makeMemoryHarness()
  const logs: Array<{ message: string; meta: Record<string, unknown> }> = []
  const app = createAdminSheltersHandler({
    sheltersRepository: h.sheltersRepository,
    cognitoAdmin: h.cognitoAdmin,
    now: () => new Date('2026-12-19T11:05:00.000Z'),
    env: {},
    logger: {
      info: (message, meta) => logs.push({ message, meta }),
      error: (message, meta) => logs.push({ message, meta }),
    },
  })

  const shelterId = String(
    JSON.parse(
      (
        await app(
          makeEvent({
            method: 'POST',
            path: '/admin/shelters',
            routeKey: 'POST /admin/shelters',
            claims: APPROVER_CLAIMS,
            body: JSON.stringify({
              shelterName: 'Eastside Rescue',
              organisationCode: 'WP-EAST-01',
              contactEmail: 'hello@east.example',
              primaryRegion: 'East Zone',
              verificationSummary: 'Verified shelter visit completed on site.',
            }),
          }),
        )
      ).body,
    ).shelterId,
  )

  // Cognito UsernameExistsException -> 409
  const existsErr = new Error('exists')
  existsErr.name = 'UsernameExistsException'
  h.setInviteError(existsErr)
  assert.equal(
    (
      await app(
        makeEvent({
          method: 'POST',
          path: `/admin/shelters/${shelterId}/invite`,
          routeKey: 'POST /admin/shelters/{shelterId}/invite',
          pathParameters: { shelterId },
          claims: APPROVER_CLAIMS,
          body: JSON.stringify({ email: 'lead@east.example' }),
        }),
      )
    ).statusCode,
    409,
  )

  // Unexpected Cognito failure -> 502 without leaking internal error message
  h.setInviteError(new Error('sensitive cognito failure'))
  const failInvite = await app(
    makeEvent({
      method: 'POST',
      path: `/admin/shelters/${shelterId}/invite`,
      routeKey: 'POST /admin/shelters/{shelterId}/invite',
      pathParameters: { shelterId },
      claims: APPROVER_CLAIMS,
      body: JSON.stringify({ email: 'lead@east.example' }),
    }),
  )
  assert.equal(failInvite.statusCode, 502)
  assert.equal(failInvite.body.includes('sensitive cognito failure'), false)

  // Successful invite does NOT add user to verified_shelters yet, and does not log email/temp password
  const inviteResp = await app(
    makeEvent({
      method: 'POST',
      path: `/admin/shelters/${shelterId}/invite`,
      routeKey: 'POST /admin/shelters/{shelterId}/invite',
      pathParameters: { shelterId },
      claims: APPROVER_CLAIMS,
      body: JSON.stringify({ email: 'lead@east.example' }),
    }),
  )
  assert.equal(inviteResp.statusCode, 200)
  const inviteBody = JSON.parse(inviteResp.body) as Record<string, unknown>
  assert.equal(inviteBody.addedToVerifiedGroup, false)
  assert.equal('temporaryPassword' in inviteBody, false)
  assert.equal(h.addedToGroup.length, 0)
  assert.equal(JSON.stringify(logs).includes('lead@east.example'), false)

  // Duplicate invite to same shelter -> 409
  assert.equal(
    (
      await app(
        makeEvent({
          method: 'POST',
          path: `/admin/shelters/${shelterId}/invite`,
          routeKey: 'POST /admin/shelters/{shelterId}/invite',
          pathParameters: { shelterId },
          claims: APPROVER_CLAIMS,
          body: JSON.stringify({ email: 'second@east.example' }),
        }),
      )
    ).statusCode,
    409,
  )

  // Concurrent approval conflict -> 409 without touching Cognito group
  h.setConflictNextDecision(true)
  assert.equal(
    (
      await app(
        makeEvent({
          method: 'POST',
          path: `/admin/shelters/${shelterId}/decision`,
          routeKey: 'POST /admin/shelters/{shelterId}/decision',
          pathParameters: { shelterId },
          claims: APPROVER_CLAIMS,
          body: JSON.stringify({ decision: 'approve' }),
        }),
      )
    ).statusCode,
    409,
  )
  assert.equal(h.addedToGroup.length, 0)

  // Approve -> marks verified AND adds assigned user to verified_shelters
  const approveResp = await app(
    makeEvent({
      method: 'POST',
      path: `/admin/shelters/${shelterId}/decision`,
      routeKey: 'POST /admin/shelters/{shelterId}/decision',
      pathParameters: { shelterId },
      claims: APPROVER_CLAIMS,
      body: JSON.stringify({ decision: 'approve', note: 'Approved by owner.' }),
    }),
  )
  assert.equal(approveResp.statusCode, 200)
  assert.equal(JSON.parse(approveResp.body).verificationStatus, 'verified')
  assert.deepEqual(h.addedToGroup, ['cognito-sub-1'])

  // Re-approving verified shelter -> 409
  assert.equal(
    (
      await app(
        makeEvent({
          method: 'POST',
          path: `/admin/shelters/${shelterId}/decision`,
          routeKey: 'POST /admin/shelters/{shelterId}/decision',
          pathParameters: { shelterId },
          claims: APPROVER_CLAIMS,
          body: JSON.stringify({ decision: 'approve' }),
        }),
      )
    ).statusCode,
    409,
  )

  // Reject / suspend -> marks suspended AND removes user from verified_shelters
  const rejectResp = await app(
    makeEvent({
      method: 'POST',
      path: `/admin/shelters/${shelterId}/decision`,
      routeKey: 'POST /admin/shelters/{shelterId}/decision',
      pathParameters: { shelterId },
      claims: APPROVER_CLAIMS,
      body: JSON.stringify({ decision: 'reject', note: 'Revoked after audit.' }),
    }),
  )
  assert.equal(rejectResp.statusCode, 200)
  assert.equal(JSON.parse(rejectResp.body).verificationStatus, 'suspended')
  assert.deepEqual(h.removedFromGroup, ['cognito-sub-1'])

  // Inviting user to rejected/suspended shelter -> 409
  assert.equal(
    (
      await app(
        makeEvent({
          method: 'POST',
          path: `/admin/shelters/${shelterId}/invite`,
          routeKey: 'POST /admin/shelters/{shelterId}/invite',
          pathParameters: { shelterId },
          claims: APPROVER_CLAIMS,
          body: JSON.stringify({ email: 'new@east.example' }),
        }),
      )
    ).statusCode,
    409,
  )

  assert.equal(isValidShelterId(generateShelterId()), true)
})

test('supports approve-first then invite-later and grants verified_shelters only when approved', async () => {
  const h = makeMemoryHarness()
  const app = createAdminSheltersHandler({
    sheltersRepository: h.sheltersRepository,
    cognitoAdmin: h.cognitoAdmin,
    now: () => new Date('2026-12-19T11:10:00.000Z'),
    env: {},
    logger: { info: () => {}, error: () => {} },
  })

  const shelterId = String(
    JSON.parse(
      (
        await app(
          makeEvent({
            method: 'POST',
            path: '/admin/shelters',
            routeKey: 'POST /admin/shelters',
            claims: APPROVER_CLAIMS,
            body: JSON.stringify({
              shelterName: 'Westside Paws',
              organisationCode: 'WP-WEST-01',
              contactEmail: 'hello@west.example',
              primaryRegion: 'West Zone',
              verificationSummary: 'Verified documents reviewed by owner.',
            }),
          }),
        )
      ).body,
    ).shelterId,
  )

  // Approve before any user is invited -> DB verified, group not yet synced.
  const approveResp = await app(
    makeEvent({
      method: 'POST',
      path: `/admin/shelters/${shelterId}/decision`,
      routeKey: 'POST /admin/shelters/{shelterId}/decision',
      pathParameters: { shelterId },
      claims: APPROVER_CLAIMS,
      body: JSON.stringify({ decision: 'approve' }),
    }),
  )
  assert.equal(approveResp.statusCode, 200)
  const approveBody = JSON.parse(approveResp.body) as Record<string, unknown>
  assert.equal(approveBody.databaseVerificationStatus, 'verified')
  assert.equal(approveBody.verifiedGroupUpdated, false)
  assert.equal(approveBody.verifiedGroupSynced, false)
  assert.equal(h.addedToGroup.length, 0)

  // Invite user after approval -> user IS added to verified_shelters immediately.
  const inviteResp = await app(
    makeEvent({
      method: 'POST',
      path: `/admin/shelters/${shelterId}/invite`,
      routeKey: 'POST /admin/shelters/{shelterId}/invite',
      pathParameters: { shelterId },
      claims: APPROVER_CLAIMS,
      body: JSON.stringify({ email: 'lead@west.example' }),
    }),
  )
  assert.equal(inviteResp.statusCode, 200)
  const inviteBody = JSON.parse(inviteResp.body) as Record<string, unknown>
  assert.equal(inviteBody.databaseVerificationStatus, 'verified')
  assert.equal(inviteBody.addedToVerifiedGroup, true)
  assert.equal(inviteBody.verifiedGroupSynced, true)
  assert.deepEqual(h.addedToGroup, ['cognito-sub-1'])
})

test('reconciles failed Cognito group sync via /sync-access idempotently without reverting to pending', async () => {
  const h = makeMemoryHarness()
  const app = createAdminSheltersHandler({
    sheltersRepository: h.sheltersRepository,
    cognitoAdmin: h.cognitoAdmin,
    now: () => new Date('2026-12-19T11:15:00.000Z'),
    env: {},
    logger: { info: () => {}, error: () => {} },
  })

  const shelterId = String(
    JSON.parse(
      (
        await app(
          makeEvent({
            method: 'POST',
            path: '/admin/shelters',
            routeKey: 'POST /admin/shelters',
            claims: APPROVER_CLAIMS,
            body: JSON.stringify({
              shelterName: 'Central Rescue',
              organisationCode: 'WP-CENT-01',
              contactEmail: 'hello@central.example',
              primaryRegion: 'Central Zone',
              verificationSummary: 'Registration confirmed with municipal directory.',
            }),
          }),
        )
      ).body,
    ).shelterId,
  )

  // Invite while pending -> not added to verified group.
  await app(
    makeEvent({
      method: 'POST',
      path: `/admin/shelters/${shelterId}/invite`,
      routeKey: 'POST /admin/shelters/{shelterId}/invite',
      pathParameters: { shelterId },
      claims: APPROVER_CLAIMS,
      body: JSON.stringify({ email: 'lead@central.example' }),
    }),
  )

  // Reconcile while still pending -> ensures user is absent from verified_shelters.
  const pendingSync = await app(
    makeEvent({
      method: 'POST',
      path: `/admin/shelters/${shelterId}/sync-access`,
      routeKey: 'POST /admin/shelters/{shelterId}/sync-access',
      pathParameters: { shelterId },
      claims: APPROVER_CLAIMS,
    }),
  )
  assert.equal(pendingSync.statusCode, 200)
  assert.equal(JSON.parse(pendingSync.body).action, 'ensured_absent')
  assert.deepEqual(h.removedFromGroup, ['cognito-sub-1'])

  // Simulate Cognito failure right after DB approves.
  h.setGroupSyncError(new Error('cognito outage'))
  const partialApprove = await app(
    makeEvent({
      method: 'POST',
      path: `/admin/shelters/${shelterId}/decision`,
      routeKey: 'POST /admin/shelters/{shelterId}/decision',
      pathParameters: { shelterId },
      claims: APPROVER_CLAIMS,
      body: JSON.stringify({ decision: 'approve' }),
    }),
  )
  assert.equal(partialApprove.statusCode, 502)
  const partialBody = JSON.parse(partialApprove.body) as Record<string, unknown>
  assert.equal(partialBody.error, 'group_sync_failed')
  assert.equal(partialBody.databaseVerificationStatus, 'verified')
  assert.equal(partialBody.verifiedGroupSynced, false)
  assert.equal(h.shelters.get(shelterId)?.verificationStatus, 'verified')

  // Non-owner cannot call /sync-access (401/403).
  assert.equal(
    (
      await app(
        makeEvent({
          method: 'POST',
          path: `/admin/shelters/${shelterId}/sync-access`,
          routeKey: 'POST /admin/shelters/{shelterId}/sync-access',
          pathParameters: { shelterId },
          claims: { sub: 'shelter-user', 'cognito:groups': ['verified_shelters'] },
        }),
      )
    ).statusCode,
    403,
  )

  // Retry via /sync-access succeeds without changing DB status back to pending (and is idempotent).
  const retrySync1 = await app(
    makeEvent({
      method: 'POST',
      path: `/admin/shelters/${shelterId}/sync-access`,
      routeKey: 'POST /admin/shelters/{shelterId}/sync-access',
      pathParameters: { shelterId },
      claims: APPROVER_CLAIMS,
    }),
  )
  assert.equal(retrySync1.statusCode, 200)
  const retryBody = JSON.parse(retrySync1.body) as Record<string, unknown>
  assert.equal(retryBody.databaseVerificationStatus, 'verified')
  assert.equal(retryBody.verifiedGroupSynced, true)
  assert.equal(retryBody.action, 'ensured_present')
  assert.deepEqual(h.addedToGroup, ['cognito-sub-1'])

  const retrySync2 = await app(
    makeEvent({
      method: 'POST',
      path: `/admin/shelters/${shelterId}/sync-access`,
      routeKey: 'POST /admin/shelters/{shelterId}/sync-access',
      pathParameters: { shelterId },
      claims: APPROVER_CLAIMS,
    }),
  )
  assert.equal(retrySync2.statusCode, 200)
  assert.equal(h.shelters.get(shelterId)?.verificationStatus, 'verified')
})
