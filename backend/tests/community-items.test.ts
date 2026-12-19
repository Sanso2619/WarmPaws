import assert from 'node:assert/strict'
import test from 'node:test'
import { createCommunityItemsHandler } from '../src/functions/community-items/app.ts'
import {
  approximateCoordinates,
  generateCommunityItemId,
  isValidCommunityItemId,
} from '../src/shared/community/validation.ts'
import type { CommunityItemsRepository } from '../src/shared/storage/communityRepository.ts'
import type { CommunityItemRecord, HttpApiEvent } from '../src/shared/types/index.ts'

const APPROVER_CLAIMS = {
  sub: 'approver-sub-01',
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
  sourceIp?: string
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
        sourceIp: input.sourceIp ?? '198.51.100.20',
        userAgent: 'unit-test/1.0',
      },
      authorizer: input.claims ? { jwt: { claims: input.claims } } : undefined,
      requestId: 'req-com-001',
      routeKey: input.routeKey,
      stage: '$default',
      time: '19/Dec/2026:03:00:00 +0000',
      timeEpoch: 1797649200000,
    },
    isBase64Encoded: false,
  }
}

function makeMemoryRepo(): {
  repo: CommunityItemsRepository
  store: Map<string, CommunityItemRecord>
  setConflictNext: (value: boolean) => void
} {
  const store = new Map<string, CommunityItemRecord>()
  let conflictNext = false

  return {
    store,
    setConflictNext(value: boolean) {
      conflictNext = value
    },
    repo: {
      async queryApprovedItems(input) {
        const items = Array.from(store.values()).filter((item) => {
          if (item.moderationStatus !== 'approved') return false
          if (input.itemType && item.itemType !== input.itemType) return false
          if (input.species && item.species !== input.species) return false
          if (input.neighbourhoodKey && item.neighbourhoodKey !== input.neighbourhoodKey) return false
          return true
        })
        return { items: items.slice(0, input.limit) }
      },
      async getItemById(itemId) {
        return store.get(itemId) ?? null
      },
      async createPendingItem(record) {
        store.set(record.itemId, { ...record })
      },
      async moderateItem(input) {
        if (conflictNext) {
          conflictNext = false
          const err = new Error('conflict')
          err.name = 'ConditionalCheckFailedException'
          throw err
        }
        const found = Array.from(store.values()).find(
          (item) => item.itemType === input.itemType && item.itemKey === input.itemKey,
        )
        if (!found || found.moderationStatus !== 'pending') {
          const err = new Error('conflict')
          err.name = 'ConditionalCheckFailedException'
          throw err
        }
        const updated: CommunityItemRecord = {
          ...found,
          moderationStatus: input.nextStatus,
          moderatedAt: input.moderatedAt,
          moderatedByUserId: input.moderatedByUserId,
          updatedAt: input.moderatedAt,
          ...(input.moderationNote ? { moderationNote: input.moderationNote } : {}),
        }
        store.set(updated.itemId, updated)
        return updated
      },
    },
  }
}

test('public POST creates pending item with rounded coords and ignores client moderation/id/contact fields', async () => {
  const { repo, store } = makeMemoryRepo()
  const app = createCommunityItemsHandler({
    repository: repo,
    now: () => new Date('2026-12-19T03:00:00.000Z'),
    env: { ALLOWED_ORIGIN: 'http://localhost:5173' },
    logger: { info: () => {}, error: () => {} },
  })

  const createResp = await app(
    makeEvent({
      method: 'POST',
      path: '/community/items',
      routeKey: 'POST /community/items',
      body: JSON.stringify({
        itemType: 'sighting',
        neighbourhood: 'North Park',
        locationLabel: 'Near park entrance',
        coordinates: { lat: 28.593842, lng: 77.219731 },
        species: 'dog',
        description: 'Friendly stray resting near the bench.',
        // Untrusted fields that MUST be ignored:
        itemId: 'com-forged0000000000',
        moderationStatus: 'approved',
        moderationNote: 'auto-approved',
        reporterContact: '+91-99999-88888',
      }),
    }),
  )

  assert.equal(createResp.statusCode, 201)
  const created = JSON.parse(createResp.body) as Record<string, unknown>
  assert.equal(isValidCommunityItemId(String(created.itemId)), true)
  assert.notEqual(created.itemId, 'com-forged0000000000')
  assert.equal(created.moderationStatus, 'pending')

  const saved = store.get(String(created.itemId))!
  assert.equal(saved.moderationStatus, 'pending')
  assert.deepEqual(saved.coordinates, { lat: 28.59, lng: 77.22 })
  assert.equal(saved.moderationNote, undefined)
  assert.equal('reporterContact' in saved, false)

  // Pending item MUST NOT appear in public list or GET by ID.
  const listPending = await app(
    makeEvent({ method: 'GET', path: '/community/items', routeKey: 'GET /community/items' }),
  )
  assert.equal(listPending.statusCode, 200)
  assert.equal(JSON.parse(listPending.body).items.length, 0)

  const getPending = await app(
    makeEvent({
      method: 'GET',
      path: `/community/items/${String(created.itemId)}`,
      routeKey: 'GET /community/items/{itemId}',
      pathParameters: { itemId: String(created.itemId) },
    }),
  )
  assert.equal(getPending.statusCode, 404)
})

test('validates submission types, fields, oversized payloads, and enforces per-IP rate limiting', async () => {
  const { repo } = makeMemoryRepo()
  let clockMs = 10_000
  const app = createCommunityItemsHandler({
    repository: repo,
    nowMs: () => clockMs,
    rateLimitMaxRequests: 2,
    rateLimitWindowMs: 60_000,
    env: {},
    logger: { info: () => {}, error: () => {} },
  })

  // Missing species on sighting -> 400
  assert.equal(
    (
      await app(
        makeEvent({
          method: 'POST',
          path: '/community/items',
          routeKey: 'POST /community/items',
          sourceIp: '203.0.113.1',
          body: JSON.stringify({
            itemType: 'sighting',
            neighbourhood: 'Area',
            locationLabel: 'Spot',
            coordinates: { lat: 28.5, lng: 77.2 },
            description: 'Spotted near gate',
          }),
        }),
      )
    ).statusCode,
    400,
  )

  // Valid winter_hazard without species -> 201
  assert.equal(
    (
      await app(
        makeEvent({
          method: 'POST',
          path: '/community/items',
          routeKey: 'POST /community/items',
          sourceIp: '203.0.113.1',
          body: JSON.stringify({
            itemType: 'winter_hazard',
            neighbourhood: 'West Lane',
            locationLabel: 'Bridge crossing',
            coordinates: { lat: 28.6123, lng: 77.2298 },
            description: 'Slippery icy patch where dogs cross.',
          }),
        }),
      )
    ).statusCode,
    201,
  )

  // Third request from same IP within window -> 429
  const limited = await app(
    makeEvent({
      method: 'POST',
      path: '/community/items',
      routeKey: 'POST /community/items',
      sourceIp: '203.0.113.1',
      body: JSON.stringify({
        itemType: 'water_station',
        neighbourhood: 'West Lane',
        locationLabel: 'Corner tap',
        coordinates: { lat: 28.6, lng: 77.2 },
        description: 'Fresh water bowl refilled daily.',
      }),
    }),
  )
  assert.equal(limited.statusCode, 429)
  assert.equal(limited.headers['Retry-After'], '60')

  // Oversized payload rejected with 413 on a fresh IP.
  clockMs += 60_001
  assert.equal(
    (
      await app(
        makeEvent({
          method: 'POST',
          path: '/community/items',
          routeKey: 'POST /community/items',
          sourceIp: '203.0.113.2',
          body: 'x'.repeat(10_000),
        }),
      )
    ).statusCode,
    413,
  )

  // Anonymous DELETE is rejected (405).
  assert.equal(
    (
      await app(
        makeEvent({
          method: 'DELETE',
          path: `/community/items/${generateCommunityItemId()}`,
          routeKey: 'DELETE /community/items/{itemId}',
        }),
      )
    ).statusCode,
    405,
  )
})

test('moderation requires platform_approvers, hides internal notes publicly, and handles conflicts', async () => {
  const { repo, setConflictNext } = makeMemoryRepo()
  const app = createCommunityItemsHandler({
    repository: repo,
    now: () => new Date('2026-12-19T03:10:00.000Z'),
    env: {},
    logger: { info: () => {}, error: () => {} },
  })

  // Create two pending items.
  const firstId = String(
    JSON.parse(
      (
        await app(
          makeEvent({
            method: 'POST',
            path: '/community/items',
            routeKey: 'POST /community/items',
            sourceIp: '203.0.113.10',
            body: JSON.stringify({
              itemType: 'feeding_station',
              neighbourhood: 'East Market',
              locationLabel: 'Community kiosk',
              coordinates: { lat: 28.5876, lng: 77.2439 },
              species: 'cat',
              description: 'Clean evening feeding station.',
            }),
          }),
        )
      ).body,
    ).itemId,
  )

  const secondId = String(
    JSON.parse(
      (
        await app(
          makeEvent({
            method: 'POST',
            path: '/community/items',
            routeKey: 'POST /community/items',
            sourceIp: '203.0.113.11',
            body: JSON.stringify({
              itemType: 'water_station',
              neighbourhood: 'South Lane',
              locationLabel: 'Main gate',
              coordinates: { lat: 28.51, lng: 77.21 },
              description: 'Suspicious unverified submission.',
            }),
          }),
        )
      ).body,
    ).itemId,
  )

  // Missing JWT -> 401; shelter user (not platform_approvers) -> 403.
  assert.equal(
    (
      await app(
        makeEvent({
          method: 'PATCH',
          path: `/community/items/${firstId}/moderation`,
          routeKey: 'PATCH /community/items/{itemId}/moderation',
          pathParameters: { itemId: firstId },
          body: JSON.stringify({ decision: 'approve' }),
        }),
      )
    ).statusCode,
    401,
  )
  assert.equal(
    (
      await app(
        makeEvent({
          method: 'PATCH',
          path: `/community/items/${firstId}/moderation`,
          routeKey: 'PATCH /community/items/{itemId}/moderation',
          pathParameters: { itemId: firstId },
          claims: { sub: 'shelter-user', 'cognito:groups': ['verified_shelters'] },
          body: JSON.stringify({ decision: 'approve' }),
        }),
      )
    ).statusCode,
    403,
  )

  // Concurrent conflict during moderation -> 409.
  setConflictNext(true)
  assert.equal(
    (
      await app(
        makeEvent({
          method: 'PATCH',
          path: `/community/items/${firstId}/moderation`,
          routeKey: 'PATCH /community/items/{itemId}/moderation',
          pathParameters: { itemId: firstId },
          claims: APPROVER_CLAIMS,
          body: JSON.stringify({ decision: 'approve' }),
        }),
      )
    ).statusCode,
    409,
  )

  // Approve first item with internal note.
  const approveResp = await app(
    makeEvent({
      method: 'PATCH',
      path: `/community/items/${firstId}/moderation`,
      routeKey: 'PATCH /community/items/{itemId}/moderation',
      pathParameters: { itemId: firstId },
      claims: APPROVER_CLAIMS,
      body: JSON.stringify({
        decision: 'approve',
        note: 'Internal reviewer check complete: ID #7741',
      }),
    }),
  )
  assert.equal(approveResp.statusCode, 200)
  assert.equal(JSON.parse(approveResp.body).moderationStatus, 'approved')

  // Second moderation attempt -> 409 Conflict.
  assert.equal(
    (
      await app(
        makeEvent({
          method: 'PATCH',
          path: `/community/items/${firstId}/moderation`,
          routeKey: 'PATCH /community/items/{itemId}/moderation',
          pathParameters: { itemId: firstId },
          claims: APPROVER_CLAIMS,
          body: JSON.stringify({ decision: 'reject' }),
        }),
      )
    ).statusCode,
    409,
  )

  // Reject second item -> remains hidden publicly (404).
  assert.equal(
    (
      await app(
        makeEvent({
          method: 'PATCH',
          path: `/community/items/${secondId}/moderation`,
          routeKey: 'PATCH /community/items/{itemId}/moderation',
          pathParameters: { itemId: secondId },
          claims: APPROVER_CLAIMS,
          body: JSON.stringify({ decision: 'reject', note: 'Duplicate spam' }),
        }),
      )
    ).statusCode,
    200,
  )
  assert.equal(
    (
      await app(
        makeEvent({
          method: 'GET',
          path: `/community/items/${secondId}`,
          routeKey: 'GET /community/items/{itemId}',
          pathParameters: { itemId: secondId },
        }),
      )
    ).statusCode,
    404,
  )

  // Approved item visible publicly with approximate coords and NO moderation/internal fields.
  const getApproved = await app(
    makeEvent({
      method: 'GET',
      path: `/community/items/${firstId}`,
      routeKey: 'GET /community/items/{itemId}',
      pathParameters: { itemId: firstId },
    }),
  )
  assert.equal(getApproved.statusCode, 200)
  const item = JSON.parse(getApproved.body) as Record<string, unknown>
  assert.deepEqual(item.approximateCoordinates, { lat: 28.59, lng: 77.24 })
  assert.equal('moderationNote' in item, false)
  assert.equal('moderatedByUserId' in item, false)
  assert.equal('coordinates' in item, false)
  assert.equal(getApproved.body.includes('7741'), false)

  // Filters work on public list endpoint.
  const filteredList = await app(
    makeEvent({
      method: 'GET',
      path: '/community/items',
      routeKey: 'GET /community/items',
      queryStringParameters: { type: 'feeding_station', species: 'cat', area: 'east market' },
    }),
  )
  assert.equal(filteredList.statusCode, 200)
  assert.equal(JSON.parse(filteredList.body).items.length, 1)

  const emptyFiltered = await app(
    makeEvent({
      method: 'GET',
      path: '/community/items',
      routeKey: 'GET /community/items',
      queryStringParameters: { type: 'water_station' },
    }),
  )
  assert.equal(JSON.parse(emptyFiltered.body).items.length, 0)

  assert.deepEqual(approximateCoordinates({ lat: 28.5949, lng: 77.2151 }), { lat: 28.59, lng: 77.22 })
})
