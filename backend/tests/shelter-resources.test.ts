import assert from 'node:assert/strict'
import test from 'node:test'
import { createShelterResourcesHandler } from '../src/functions/shelter-resources/app.ts'
import {
  generateResourceId,
  isValidResourceId,
  MAX_RESOURCE_QUANTITY,
} from '../src/shared/shelter/resources.ts'
import type { ShelterResourcesRepository } from '../src/shared/storage/shelterResourcesRepository.ts'
import type {
  HttpApiEvent,
  ShelterRecord,
  ShelterResourceRecord,
} from '../src/shared/types/index.ts'

const RES_A = 'res-0123456789abcdef'
const RES_B = 'res-fedcba9876543210'

const SHELTER_A: ShelterRecord = {
  shelterId: 'shelter-a',
  ownerUserId: 'sub-a',
  organisationCode: 'WP-A',
  shelterName: 'Northside Shelter',
  verificationStatus: 'verified',
  primaryRegion: 'North',
  contactEmail: 'a@example.org',
  createdAt: '2026-12-01T00:00:00.000Z',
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
      requestId: 'req-res-001',
      routeKey: input.routeKey,
      stage: '$default',
      time: '19/Dec/2026:02:30:00 +0000',
      timeEpoch: 1797647400000,
    },
    isBase64Encoded: false,
  }
}

const VALID_CLAIMS = {
  sub: 'sub-a',
  'cognito:groups': ['verified_shelters'],
}

function makeMemoryResourcesRepo(initial: ShelterResourceRecord[] = []): {
  repo: ShelterResourcesRepository
  store: Map<string, ShelterResourceRecord>
  setConflictNext: (value: boolean) => void
} {
  const store = new Map<string, ShelterResourceRecord>(
    initial.map((item) => [`${item.shelterId}#${item.resourceId}`, { ...item }]),
  )
  let conflictNext = false

  const keyOf = (shelterId: string, resourceId: string) => `${shelterId}#${resourceId}`

  return {
    store,
    setConflictNext(value: boolean) {
      conflictNext = value
    },
    repo: {
      async listResourcesByShelter(shelterId) {
        return Array.from(store.values()).filter((item) => item.shelterId === shelterId)
      },
      async getResource(shelterId, resourceId) {
        return store.get(keyOf(shelterId, resourceId)) ?? null
      },
      async createResource(record) {
        if (conflictNext) {
          conflictNext = false
          const err = new Error('exists')
          err.name = 'ConditionalCheckFailedException'
          throw err
        }
        const k = keyOf(record.shelterId, record.resourceId)
        if (store.has(k)) {
          const err = new Error('exists')
          err.name = 'ConditionalCheckFailedException'
          throw err
        }
        store.set(k, { ...record })
      },
      async updateResource(input) {
        if (conflictNext) {
          conflictNext = false
          const err = new Error('conflict')
          err.name = 'ConditionalCheckFailedException'
          throw err
        }
        const k = keyOf(input.shelterId, input.resourceId)
        const existing = store.get(k)
        if (!existing) {
          const err = new Error('missing')
          err.name = 'ConditionalCheckFailedException'
          throw err
        }
        const nextQty =
          input.patch.quantity !== undefined
            ? input.patch.quantity
            : input.patch.quantityDelta !== undefined
              ? existing.quantity + input.patch.quantityDelta
              : existing.quantity
        const updated: ShelterResourceRecord = {
          ...existing,
          ...(input.patch.label !== undefined ? { label: input.patch.label } : {}),
          ...(input.patch.category !== undefined ? { category: input.patch.category } : {}),
          ...(input.patch.unit !== undefined ? { unit: input.patch.unit } : {}),
          ...(input.patch.target !== undefined ? { target: input.patch.target } : {}),
          quantity: nextQty,
          updatedAt: input.updatedAt,
          version: (existing.version ?? 1) + 1,
          ...(input.patch.note === null
            ? { note: undefined }
            : input.patch.note !== undefined
              ? { note: input.patch.note }
              : {}),
        }
        store.set(k, updated)
        return updated
      },
      async deleteResource(input) {
        if (conflictNext) {
          conflictNext = false
          const err = new Error('conflict')
          err.name = 'ConditionalCheckFailedException'
          throw err
        }
        const k = keyOf(input.shelterId, input.resourceId)
        if (!store.has(k)) {
          const err = new Error('missing')
          err.name = 'ConditionalCheckFailedException'
          throw err
        }
        store.delete(k)
      },
    },
  }
}

test('rejects unauthenticated, non-group, and unverified shelter callers', async () => {
  let shelterRecord: ShelterRecord | null = SHELTER_A
  const { repo } = makeMemoryResourcesRepo()
  const app = createShelterResourcesHandler({
    sheltersRepository: {
      async getShelterByOwnerUserId() {
        return shelterRecord
      },
    },
    resourcesRepository: repo,
    env: {},
    logger: { info: () => {}, error: () => {} },
  })

  assert.equal(
    (await app(makeEvent({ method: 'GET', path: '/shelter/resources', routeKey: 'GET /shelter/resources' }))).statusCode,
    401,
  )
  assert.equal(
    (
      await app(
        makeEvent({
          method: 'GET',
          path: '/shelter/resources',
          routeKey: 'GET /shelter/resources',
          claims: { sub: 'sub-a', 'cognito:groups': ['other'] },
        }),
      )
    ).statusCode,
    403,
  )

  shelterRecord = { ...SHELTER_A, verificationStatus: 'pending' }
  assert.equal(
    (
      await app(
        makeEvent({
          method: 'GET',
          path: '/shelter/resources',
          routeKey: 'GET /shelter/resources',
          claims: VALID_CLAIMS,
        }),
      )
    ).statusCode,
    403,
  )
})

test('lists only authenticated shelter resources with shortage calculation and hides shelterId', async () => {
  const { repo } = makeMemoryResourcesRepo([
    {
      shelterId: 'shelter-a',
      resourceId: RES_A,
      label: 'Wool blankets',
      category: 'warmth',
      quantity: 6,
      target: 15,
      unit: 'blankets',
      updatedAt: '2026-12-19T01:00:00.000Z',
      version: 1,
    },
    {
      shelterId: 'shelter-b',
      resourceId: RES_B,
      label: 'Secret Shelter B Stock',
      category: 'nutrition',
      quantity: 100,
      target: 10,
      unit: 'kg',
      updatedAt: '2026-12-19T01:00:00.000Z',
      version: 1,
    },
  ])

  const app = createShelterResourcesHandler({
    sheltersRepository: { async getShelterByOwnerUserId() { return SHELTER_A } },
    resourcesRepository: repo,
    env: {},
    logger: { info: () => {}, error: () => {} },
  })

  const resp = await app(
    makeEvent({
      method: 'GET',
      path: '/shelter/resources',
      routeKey: 'GET /shelter/resources',
      claims: VALID_CLAIMS,
      queryStringParameters: { shelterId: 'shelter-b' },
    }),
  )
  assert.equal(resp.statusCode, 200)
  const body = JSON.parse(resp.body) as { items: Array<Record<string, unknown>> }
  assert.equal(body.items.length, 1)
  assert.equal(body.items[0].resourceId, RES_A)
  assert.equal(body.items[0].isShortage, true)
  assert.equal(body.items[0].shortfall, 9)
  assert.equal('shelterId' in body.items[0], false)
  assert.equal(resp.body.includes('Secret Shelter B Stock'), false)
})

test('POST creates resource with server-generated ID, derived shelterId, and validates ranges/fields', async () => {
  const { repo, store } = makeMemoryResourcesRepo()
  const app = createShelterResourcesHandler({
    sheltersRepository: { async getShelterByOwnerUserId() { return SHELTER_A } },
    resourcesRepository: repo,
    now: () => new Date('2026-12-19T02:30:00.000Z'),
    env: {},
    logger: { info: () => {}, error: () => {} },
  })

  // Spoofed shelterId and resourceId are ignored.
  const okResp = await app(
    makeEvent({
      method: 'POST',
      path: '/shelter/resources',
      routeKey: 'POST /shelter/resources',
      claims: VALID_CLAIMS,
      body: JSON.stringify({
        shelterId: 'shelter-b',
        resourceId: 'res-spoofed',
        label: 'Insulated boxes',
        category: 'warmth',
        quantity: 20,
        target: 12,
        unit: 'boxes',
        note: 'Dry storage room',
      }),
    }),
  )
  assert.equal(okResp.statusCode, 201)
  const created = JSON.parse(okResp.body) as Record<string, unknown>
  assert.equal(isValidResourceId(String(created.resourceId)), true)
  assert.notEqual(created.resourceId, 'res-spoofed')
  assert.equal(created.isShortage, false)
  assert.equal(created.shortfall, 0)
  assert.equal(created.version, 1)
  assert.equal(store.has(`shelter-a#${String(created.resourceId)}`), true)
  assert.equal(store.has(`shelter-b#${String(created.resourceId)}`), false)

  // Negative quantity, invalid category, bad unit, huge number rejected.
  const badResp = await app(
    makeEvent({
      method: 'POST',
      path: '/shelter/resources',
      routeKey: 'POST /shelter/resources',
      claims: VALID_CLAIMS,
      body: JSON.stringify({
        label: 'x',
        category: 'invalid',
        quantity: -5,
        target: MAX_RESOURCE_QUANTITY + 1,
        unit: '123-bad',
      }),
    }),
  )
  assert.equal(badResp.statusCode, 400)
  const badFields = (
    JSON.parse(badResp.body) as { details: Array<{ field: string }> }
  ).details.map((d) => d.field)
  assert.ok(badFields.includes('label'))
  assert.ok(badFields.includes('category'))
  assert.ok(badFields.includes('quantity'))
  assert.ok(badFields.includes('target'))
  assert.ok(badFields.includes('unit'))
})

test('PATCH and DELETE enforce tenant isolation, prevent negative stock, and return 409 on conflicts', async () => {
  const { repo, store, setConflictNext } = makeMemoryResourcesRepo([
    {
      shelterId: 'shelter-a',
      resourceId: RES_A,
      label: 'Dry food',
      category: 'nutrition',
      quantity: 10,
      target: 20,
      unit: 'kg',
      updatedAt: '2026-12-19T01:00:00.000Z',
      version: 2,
    },
    {
      shelterId: 'shelter-b',
      resourceId: RES_B,
      label: 'Shelter B food',
      category: 'nutrition',
      quantity: 50,
      target: 10,
      unit: 'kg',
      updatedAt: '2026-12-19T01:00:00.000Z',
      version: 1,
    },
  ])

  const app = createShelterResourcesHandler({
    sheltersRepository: { async getShelterByOwnerUserId() { return SHELTER_A } },
    resourcesRepository: repo,
    now: () => new Date('2026-12-19T03:00:00.000Z'),
    env: {},
    logger: { info: () => {}, error: () => {} },
  })

  // Safe negative delta within stock succeeds.
  const decResp = await app(
    makeEvent({
      method: 'PATCH',
      path: `/shelter/resources/${RES_A}`,
      routeKey: 'PATCH /shelter/resources/{resourceId}',
      pathParameters: { resourceId: RES_A },
      claims: VALID_CLAIMS,
      body: JSON.stringify({ quantityDelta: -4, expectedVersion: 2 }),
    }),
  )
  assert.equal(decResp.statusCode, 200)
  const decBody = JSON.parse(decResp.body) as Record<string, unknown>
  assert.equal(decBody.quantity, 6)
  assert.equal(decBody.version, 3)
  assert.equal(decBody.shortfall, 14)

  // Negative stock rejected with 400.
  const negResp = await app(
    makeEvent({
      method: 'PATCH',
      path: `/shelter/resources/${RES_A}`,
      routeKey: 'PATCH /shelter/resources/{resourceId}',
      pathParameters: { resourceId: RES_A },
      claims: VALID_CLAIMS,
      body: JSON.stringify({ quantityDelta: -10 }),
    }),
  )
  assert.equal(negResp.statusCode, 400)
  assert.equal(JSON.parse(negResp.body).error, 'insufficient_stock')

  // Both quantity and quantityDelta rejected.
  const bothResp = await app(
    makeEvent({
      method: 'PATCH',
      path: `/shelter/resources/${RES_A}`,
      routeKey: 'PATCH /shelter/resources/{resourceId}',
      pathParameters: { resourceId: RES_A },
      claims: VALID_CLAIMS,
      body: JSON.stringify({ quantity: 5, quantityDelta: 1 }),
    }),
  )
  assert.equal(bothResp.statusCode, 400)

  // Stale expectedVersion -> 409 Conflict.
  const staleResp = await app(
    makeEvent({
      method: 'PATCH',
      path: `/shelter/resources/${RES_A}`,
      routeKey: 'PATCH /shelter/resources/{resourceId}',
      pathParameters: { resourceId: RES_A },
      claims: VALID_CLAIMS,
      body: JSON.stringify({ quantity: 8, expectedVersion: 2 }),
    }),
  )
  assert.equal(staleResp.statusCode, 409)

  // Conditional write race -> 409 Conflict.
  setConflictNext(true)
  const raceResp = await app(
    makeEvent({
      method: 'PATCH',
      path: `/shelter/resources/${RES_A}`,
      routeKey: 'PATCH /shelter/resources/{resourceId}',
      pathParameters: { resourceId: RES_A },
      claims: VALID_CLAIMS,
      body: JSON.stringify({ quantityDelta: -1 }),
    }),
  )
  assert.equal(raceResp.statusCode, 409)

  // Cross-tenant PATCH and DELETE blocked with 404 (Shelter B untouched).
  assert.equal(
    (
      await app(
        makeEvent({
          method: 'PATCH',
          path: `/shelter/resources/${RES_B}`,
          routeKey: 'PATCH /shelter/resources/{resourceId}',
          pathParameters: { resourceId: RES_B },
          claims: VALID_CLAIMS,
          body: JSON.stringify({ quantity: 0 }),
        }),
      )
    ).statusCode,
    404,
  )
  assert.equal(
    (
      await app(
        makeEvent({
          method: 'DELETE',
          path: `/shelter/resources/${RES_B}`,
          routeKey: 'DELETE /shelter/resources/{resourceId}',
          pathParameters: { resourceId: RES_B },
          claims: VALID_CLAIMS,
        }),
      )
    ).statusCode,
    404,
  )
  assert.equal(store.has(`shelter-b#${RES_B}`), true)

  // Malformed resourceId -> 400.
  assert.equal(
    (
      await app(
        makeEvent({
          method: 'DELETE',
          path: '/shelter/resources/bad-id',
          routeKey: 'DELETE /shelter/resources/{resourceId}',
          pathParameters: { resourceId: 'bad-id' },
          claims: VALID_CLAIMS,
        }),
      )
    ).statusCode,
    400,
  )

  // Valid DELETE removes own item.
  const delResp = await app(
    makeEvent({
      method: 'DELETE',
      path: `/shelter/resources/${RES_A}`,
      routeKey: 'DELETE /shelter/resources/{resourceId}',
      pathParameters: { resourceId: RES_A },
      claims: VALID_CLAIMS,
      queryStringParameters: { expectedVersion: '3' },
    }),
  )
  assert.equal(delResp.statusCode, 200)
  assert.deepEqual(JSON.parse(delResp.body), { resourceId: RES_A, deleted: true })
  assert.equal(store.has(`shelter-a#${RES_A}`), false)

  // Helper format check.
  assert.equal(isValidResourceId(generateResourceId()), true)
})
