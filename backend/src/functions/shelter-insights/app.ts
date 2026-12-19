import { authorizeVerifiedShelter } from '../../shared/shelter/auth.ts'
import {
  computeShelterInsights,
  parseInsightsQuery,
} from '../../shared/shelter/insights.ts'
import {
  createDynamoDbInsightsRepository,
  type InsightsDataRepository,
} from '../../shared/storage/insightsRepository.ts'
import {
  createDynamoDbShelterResourcesRepository,
  type ShelterResourcesRepository,
} from '../../shared/storage/shelterResourcesRepository.ts'
import {
  createDynamoDbSheltersReadRepository,
  type SheltersReadRepository,
} from '../../shared/storage/sheltersRepository.ts'
import type {
  ApiErrorResponse,
  HttpApiEvent,
  HttpApiResponse,
  ShelterInsightsResponse,
} from '../../shared/types/index.ts'

export interface ShelterInsightsDeps {
  sheltersRepository: SheltersReadRepository
  insightsRepository: InsightsDataRepository
  resourcesRepository: Pick<ShelterResourcesRepository, 'listResourcesByShelter'>
  now?: () => Date
  env?: NodeJS.ProcessEnv
  logger?: {
    info: (message: string, meta: Record<string, unknown>) => void
    error: (message: string, meta: Record<string, unknown>) => void
  }
}

function resolveAllowedOrigin(env: NodeJS.ProcessEnv): string {
  const configured = env.ALLOWED_ORIGIN?.trim()
  return configured && configured !== '*' ? configured : ''
}

function jsonResponse(
  statusCode: number,
  payload: ShelterInsightsResponse | ApiErrorResponse,
  env: NodeJS.ProcessEnv,
): HttpApiResponse {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  }
  const allowedOrigin = resolveAllowedOrigin(env)
  if (allowedOrigin) {
    headers['Access-Control-Allow-Origin'] = allowedOrigin
    headers['Vary'] = 'Origin'
  }
  return {
    statusCode,
    headers,
    body: JSON.stringify(payload),
  }
}

export function createShelterInsightsHandler(deps: ShelterInsightsDeps) {
  const nowFn = deps.now ?? (() => new Date())
  const logger = deps.logger ?? {
    info: (message, meta) => console.info(message, meta),
    error: (message, meta) => console.error(message, meta),
  }

  return async function handleShelterInsights(event: HttpApiEvent): Promise<HttpApiResponse> {
    const env = deps.env ?? process.env
    const requestId = event?.requestContext?.requestId
    const method = event?.requestContext?.http?.method?.toUpperCase()

    if (method && method !== 'GET' && method !== 'HEAD') {
      return jsonResponse(
        405,
        {
          error: 'method_not_allowed',
          message: 'Only GET requests are supported on /shelter/insights.',
          requestId,
        },
        env,
      )
    }

    try {
      const auth = await authorizeVerifiedShelter(event, deps.sheltersRepository)
      if (!auth.ok) {
        logger.info('shelter_insights_denied', { requestId, statusCode: auth.statusCode })
        return jsonResponse(
          auth.statusCode,
          { error: auth.error, message: auth.message, requestId },
          env,
        )
      }

      const parsedQuery = parseInsightsQuery(event.queryStringParameters)
      if (!parsedQuery.ok) {
        return jsonResponse(
          400,
          {
            error: 'validation_failed',
            message: parsedQuery.message,
            requestId,
            details: parsedQuery.details,
          },
          env,
        )
      }

      const now = nowFn()
      const windowEnd = now.toISOString()
      const windowStart = new Date(
        now.getTime() - parsedQuery.value.periodDays * 24 * 60 * 60 * 1000,
      ).toISOString()

      const [reportsResult, communityResult, resources] = await Promise.all([
        deps.insightsRepository.queryReportSummaries({
          neighbourhoodKey: parsedQuery.value.neighbourhoodKey,
          startIso: windowStart,
          endIso: windowEnd,
        }),
        deps.insightsRepository.queryApprovedCommunityItems({
          neighbourhoodKey: parsedQuery.value.neighbourhoodKey,
          startIso: windowStart,
          endIso: windowEnd,
        }),
        deps.resourcesRepository.listResourcesByShelter(auth.identity.shelterId),
      ])

      const insights = computeShelterInsights({
        area: parsedQuery.value.area,
        periodDays: parsedQuery.value.periodDays,
        windowStart,
        windowEnd,
        generatedAt: windowEnd,
        reports: reportsResult.items,
        communityItems: communityResult.items,
        resources,
        reportsTruncated: reportsResult.truncated,
        communityTruncated: communityResult.truncated,
      })

      logger.info('shelter_insights_viewed', {
        requestId,
        shelterId: auth.identity.shelterId,
        periodDays: parsedQuery.value.periodDays,
        filteredByArea: Boolean(parsedQuery.value.neighbourhoodKey),
        isPartial: insights.dataCoverage.isPartial,
      })

      return jsonResponse(200, insights, env)
    } catch (error) {
      logger.error('shelter_insights_error', {
        requestId,
        errorName: error instanceof Error ? error.name : 'unknown_error',
      })
      return jsonResponse(
        500,
        {
          error: 'internal_error',
          message: 'Unable to compute area insights right now.',
          requestId,
        },
        env,
      )
    }
  }
}

let defaultHandler: ((event: HttpApiEvent) => Promise<HttpApiResponse>) | null = null

export async function handler(event: HttpApiEvent): Promise<HttpApiResponse> {
  const reportsTableName = process.env.REPORTS_TABLE_NAME?.trim()
  const communityTableName = process.env.COMMUNITY_TABLE_NAME?.trim()
  const sheltersTableName = process.env.SHELTERS_TABLE_NAME?.trim()
  const resourcesTableName = process.env.RESOURCES_TABLE_NAME?.trim()

  if (!reportsTableName || !communityTableName || !sheltersTableName || !resourcesTableName) {
    console.error('shelter_insights_misconfigured', {
      requestId: event?.requestContext?.requestId,
      reason: 'missing_table_env',
    })
    return jsonResponse(
      500,
      {
        error: 'internal_error',
        message: 'Unable to compute area insights right now.',
        requestId: event?.requestContext?.requestId,
      },
      process.env,
    )
  }

  if (!defaultHandler) {
    defaultHandler = createShelterInsightsHandler({
      sheltersRepository: createDynamoDbSheltersReadRepository(sheltersTableName),
      insightsRepository: createDynamoDbInsightsRepository({
        reportsTableName,
        communityTableName,
      }),
      resourcesRepository: createDynamoDbShelterResourcesRepository(resourcesTableName),
    })
  }

  return defaultHandler(event)
}

