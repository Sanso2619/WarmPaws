import assert from 'node:assert/strict'
import test from 'node:test'
import { createShelterInsightsHandler } from '../src/functions/shelter-insights/app.ts'
import type { HttpApiEvent, ShelterRecord, ShelterResourceRecord } from '../src/shared/types/index.ts'

const SHELTER_A: ShelterRecord = {
  shelterId: 'shelter-a',
  ownerUserId: 'sub-a',
  organisationCode: 'WP-NORTH',
  shelterName: 'Northside Shelter',
  verificationStatus: 'verified',
  primaryRegion: 'North',
  contactEmail: 'ops@north.example',
  createdAt: '2026-12-01T00:00:00.000Z',
}

function makeEvent(input?: {
  method?: string
  claims?: Record<string, string | number | boolean | string[]>
  queryStringParameters?: Record<string, string>
}): HttpApiEvent {
  return {
    version: '2.0',
    routeKey: 'GET /shelter/insights',
    rawPath: '/shelter/insights',
    rawQueryString: '',
    headers: { accept: 'application/json' },
    queryStringParameters: input?.queryStringParameters,
    requestContext: {
      accountId: '000000000000',
      apiId: 'local-api',
      domainName: 'example.execute-api.ap-south-1.amazonaws.com',
      domainPrefix: 'example',
      http: {
        method: input?.method ?? 'GET',
        path: '/shelter/insights',
        protocol: 'HTTP/1.1',
        sourceIp: '198.51.100.1',
        userAgent: 'unit-test/1.0',
      },
      authorizer: input?.claims ? { jwt: { claims: input.claims } } : undefined,
      requestId: 'req-ins-001',
      routeKey: 'GET /shelter/insights',
      stage: '$default',
      time: '19/Dec/2026:10:00:00 +0000',
      timeEpoch: 1797674400000,
    },
    isBase64Encoded: false,
  }
}

const VALID_CLAIMS = {
  sub: 'sub-a',
  'cognito:groups': ['verified_shelters'],
}

test('rejects unauthenticated, non-group, and unverified shelter callers', async () => {
  let shelter: ShelterRecord | null = SHELTER_A
  const app = createShelterInsightsHandler({
    sheltersRepository: {
      async getShelterByOwnerUserId() {
        return shelter
      },
    },
    insightsRepository: {
      async queryReportSummaries() {
        throw new Error('must not query reports')
      },
      async queryApprovedCommunityItems() {
        throw new Error('must not query community items')
      },
    },
    resourcesRepository: {
      async listResourcesByShelter() {
        throw new Error('must not query resources')
      },
    },
    env: {},
    logger: { info: () => {}, error: () => {} },
  })

  assert.equal((await app(makeEvent())).statusCode, 401)
  assert.equal(
    (await app(makeEvent({ claims: { sub: 'sub-a', 'cognito:groups': ['other'] } }))).statusCode,
    403,
  )
  shelter = { ...SHELTER_A, verificationStatus: 'pending' }
  assert.equal((await app(makeEvent({ claims: VALID_CLAIMS }))).statusCode, 403)
})

test('aggregates reports, approved-only community items, recurring hazards, and shelter-only shortages without exposing private data', async () => {
  const capturedQueries: Array<{ kind: string; neighbourhoodKey: string | null; startIso: string; endIso: string }> = []
  const queriedShelters: string[] = []

  const resourcesA: ShelterResourceRecord[] = [
    {
      shelterId: 'shelter-a',
      resourceId: 'res-0123456789abcdef',
      label: 'Wool blankets',
      category: 'warmth',
      quantity: 4,
      target: 14,
      unit: 'blankets',
      updatedAt: '2026-12-19T00:00:00.000Z',
      version: 1,
    },
    {
      shelterId: 'shelter-a',
      resourceId: 'res-1123456789abcdef',
      label: 'Dry food',
      category: 'nutrition',
      quantity: 30,
      target: 20,
      unit: 'kg',
      updatedAt: '2026-12-19T00:00:00.000Z',
      version: 1,
    },
  ]

  const app = createShelterInsightsHandler({
    sheltersRepository: {
      async getShelterByOwnerUserId() {
        return SHELTER_A
      },
    },
    insightsRepository: {
      async queryReportSummaries(input) {
        capturedQueries.push({ kind: 'reports', ...input })
        return {
          items: [
            {
              neighbourhood: 'North Park',
              neighbourhoodKey: 'north park',
              status: 'submitted',
              urgencyLevel: 'critical',
              createdAt: '2026-12-18T12:00:00.000Z',
            },
            {
              neighbourhood: 'North Park',
              neighbourhoodKey: 'north park',
              status: 'en_route',
              urgencyLevel: 'high',
              createdAt: '2026-12-18T15:00:00.000Z',
            },
            {
              neighbourhood: 'North Park',
              neighbourhoodKey: 'north park',
              status: 'rescued',
              urgencyLevel: 'moderate',
              createdAt: '2026-12-17T08:00:00.000Z',
            },
            {
              neighbourhood: 'North Park',
              neighbourhoodKey: 'north park',
              status: 'declined',
              urgencyLevel: 'low',
              createdAt: '2026-12-16T08:00:00.000Z',
            },
          ],
          truncated: false,
        }
      },
      async queryApprovedCommunityItems(input) {
        capturedQueries.push({ kind: 'community', ...input })
        return {
          items: [
            {
              itemType: 'winter_hazard',
              neighbourhood: 'North Park',
              neighbourhoodKey: 'north park',
              moderationStatus: 'approved',
              createdAt: '2026-12-18T09:00:00.000Z',
            },
            {
              itemType: 'winter_hazard',
              neighbourhood: 'North Park',
              neighbourhoodKey: 'north park',
              moderationStatus: 'approved',
              createdAt: '2026-12-18T11:00:00.000Z',
            },
            {
              itemType: 'feeding_station',
              neighbourhood: 'North Park',
              neighbourhoodKey: 'north park',
              moderationStatus: 'approved',
              createdAt: '2026-12-15T11:00:00.000Z',
            },
            // Defense-in-depth: non-approved item must be ignored.
            {
              itemType: 'sighting',
              neighbourhood: 'North Park',
              neighbourhoodKey: 'north park',
              moderationStatus: 'pending',
              createdAt: '2026-12-19T01:00:00.000Z',
            },
          ],
          truncated: false,
        }
      },
    },
    resourcesRepository: {
      async listResourcesByShelter(shelterId) {
        queriedShelters.push(shelterId)
        return resourcesA
      },
    },
    now: () => new Date('2026-12-19T10:00:00.000Z'),
    env: { ALLOWED_ORIGIN: 'http://localhost:5173' },
    logger: { info: () => {}, error: () => {} },
  })

  const resp = await app(
    makeEvent({
      claims: VALID_CLAIMS,
      queryStringParameters: { area: 'North Park', period: '7d', shelterId: 'shelter-b' },
    }),
  )

  assert.equal(resp.statusCode, 200)
  assert.deepEqual(queriedShelters, ['shelter-a'])
  assert.equal(capturedQueries[0].neighbourhoodKey, 'north park')
  assert.equal(capturedQueries[0].startIso, '2026-12-12T10:00:00.000Z')
  assert.equal(capturedQueries[0].endIso, '2026-12-19T10:00:00.000Z')

  const body = JSON.parse(resp.body) as {
    area: string
    periodDays: number
    rescueDemand: {
      totalReports: number
      openCases: number
      resolvedCases: number
      byUrgency: Record<string, number>
      byStatus: Record<string, number>
    }
    communityProtection: {
      totalApprovedItems: number
      byType: Record<string, number>
      recurringHazardAreas: Array<{ area: string; hazardCount: number }>
    }
    resourceNeeds: {
      totalItems: number
      shortageCount: number
      healthyCount: number
      lowStockCategories: Array<{ category: string; shortageItems: number; totalShortfall: number }>
    }
    areaRiskSummary: {
      classification: string
      score: number | null
      methodology: string
      factors: Array<{ factor: string; points: number }>
    }
    dataCoverage: {
      isPartial: boolean
      truncatedSources: string[]
    }
  }

  assert.equal(body.area, 'North Park')
  assert.equal(body.periodDays, 7)
  assert.equal(body.rescueDemand.totalReports, 4)
  assert.equal(body.rescueDemand.openCases, 2)
  assert.equal(body.rescueDemand.resolvedCases, 1)
  assert.equal(body.rescueDemand.byUrgency.critical, 1)
  assert.equal(body.rescueDemand.byStatus.declined, 1)

  assert.equal(body.communityProtection.totalApprovedItems, 3)
  assert.equal(body.communityProtection.byType.sighting, 0)
  assert.equal(body.communityProtection.byType.winter_hazard, 2)
  assert.deepEqual(body.communityProtection.recurringHazardAreas, [
    { area: 'North Park', hazardCount: 2 },
  ])

  assert.equal(body.resourceNeeds.totalItems, 2)
  assert.equal(body.resourceNeeds.shortageCount, 1)
  assert.equal(body.resourceNeeds.healthyCount, 1)
  assert.deepEqual(body.resourceNeeds.lowStockCategories, [
    { category: 'warmth', shortageItems: 1, totalShortfall: 10 },
  ])

  // 14 (open) + 18 (critical+high) + 10 (recurring hazard) + 5 (shortage) = 47 -> high
  assert.equal(body.areaRiskSummary.score, 47)
  assert.equal(body.areaRiskSummary.classification, 'high')
  assert.equal(body.areaRiskSummary.methodology, 'explainable_heuristic')
  assert.equal(body.areaRiskSummary.factors.length, 4)
  assert.equal(body.dataCoverage.isPartial, false)
  assert.deepEqual(body.dataCoverage.truncatedSources, [])

  // Privacy: no individual case IDs, contacts, coordinates, notes, or tokens in payload.
  for (const forbidden of [
    'caseId',
    'reporterContact',
    'coordinates',
    'internalNotes',
    'trackingTokenHash',
    'moderationNote',
    'locationLabel',
  ]) {
    assert.equal(resp.body.includes(forbidden), false, `must not leak ${forbidden}`)
  }
})

test('returns insufficient_data instead of inventing low risk when no records match', async () => {
  const app = createShelterInsightsHandler({
    sheltersRepository: {
      async getShelterByOwnerUserId() {
        return SHELTER_A
      },
    },
    insightsRepository: {
      async queryReportSummaries() {
        return { items: [], truncated: false }
      },
      async queryApprovedCommunityItems() {
        return { items: [], truncated: false }
      },
    },
    resourcesRepository: {
      async listResourcesByShelter() {
        return []
      },
    },
    now: () => new Date('2026-12-19T10:00:00.000Z'),
    env: {},
    logger: { info: () => {}, error: () => {} },
  })

  const resp = await app(
    makeEvent({ claims: VALID_CLAIMS, queryStringParameters: { period: '90' } }),
  )
  assert.equal(resp.statusCode, 200)
  const body = JSON.parse(resp.body) as {
    periodDays: number
    area: string | null
    areaRiskSummary: { classification: string; score: number | null }
  }
  assert.equal(body.periodDays, 90)
  assert.equal(body.area, null)
  assert.equal(body.areaRiskSummary.classification, 'insufficient_data')
  assert.equal(body.areaRiskSummary.score, null)
})

test('validates period, area, HTTP method, and handles errors safely', async () => {
  const app = createShelterInsightsHandler({
    sheltersRepository: {
      async getShelterByOwnerUserId() {
        return SHELTER_A
      },
    },
    insightsRepository: {
      async queryReportSummaries() {
        throw new Error('sensitive DB failure')
      },
      async queryApprovedCommunityItems() {
        return { items: [], truncated: false }
      },
    },
    resourcesRepository: {
      async listResourcesByShelter() {
        return []
      },
    },
    env: {},
    logger: { info: () => {}, error: () => {} },
  })

  assert.equal(
    (await app(makeEvent({ claims: VALID_CLAIMS, queryStringParameters: { period: '365' } }))).statusCode,
    400,
  )
  assert.equal(
    (
      await app(
        makeEvent({ claims: VALID_CLAIMS, queryStringParameters: { area: 'x'.repeat(121) } }),
      )
    ).statusCode,
    400,
  )
  assert.equal((await app(makeEvent({ method: 'POST', claims: VALID_CLAIMS }))).statusCode, 405)

  const errResp = await app(makeEvent({ claims: VALID_CLAIMS }))
  assert.equal(errResp.statusCode, 500)
  assert.equal(errResp.body.includes('sensitive DB failure'), false)
})

test('explicitly flags partial aggregates when query page cap is reached', async () => {
  const app = createShelterInsightsHandler({
    sheltersRepository: {
      async getShelterByOwnerUserId() {
        return SHELTER_A
      },
    },
    insightsRepository: {
      async queryReportSummaries() {
        return {
          items: [
            {
              neighbourhood: 'North Park',
              neighbourhoodKey: 'north park',
              status: 'submitted',
              urgencyLevel: 'high',
              createdAt: '2026-12-18T12:00:00.000Z',
            },
          ],
          truncated: true,
        }
      },
      async queryApprovedCommunityItems() {
        return { items: [], truncated: true }
      },
    },
    resourcesRepository: {
      async listResourcesByShelter() {
        return []
      },
    },
    now: () => new Date('2026-12-19T10:00:00.000Z'),
    env: {},
    logger: { info: () => {}, error: () => {} },
  })

  const resp = await app(makeEvent({ claims: VALID_CLAIMS }))
  assert.equal(resp.statusCode, 200)
  const body = JSON.parse(resp.body) as {
    areaRiskSummary: { disclaimer: string }
    dataCoverage: { isPartial: boolean; truncatedSources: string[]; note: string }
  }
  assert.equal(body.dataCoverage.isPartial, true)
  assert.deepEqual(body.dataCoverage.truncatedSources, ['reports', 'community_items'])
  assert.ok(body.dataCoverage.note.toLowerCase().includes('partial results'))
  assert.ok(body.areaRiskSummary.disclaimer.toLowerCase().includes('partial data'))
})
