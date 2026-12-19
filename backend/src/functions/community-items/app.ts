import { authorizePlatformApprover } from '../../shared/community/auth.ts'
import {
  approximateCoordinates,
  encodeCommunityCursor,
  generateCommunityItemId,
  isValidCommunityItemId,
  normalizeNeighbourhoodKey,
  parseCreateCommunityItemRequest,
  parseListCommunityQuery,
  parseModerationRequest,
} from '../../shared/community/validation.ts'
import {
  createDynamoDbCommunityRepository,
  type CommunityItemsRepository,
} from '../../shared/storage/communityRepository.ts'
import { isConditionalCheckFailedError } from '../../shared/storage/reportsRepository.ts'
import type {
  ApiErrorResponse,
  CommunityItemListResponse,
  CommunityItemRecord,
  CreateCommunityItemResponse,
  HttpApiEvent,
  HttpApiResponse,
  ModerateCommunityItemResponse,
  PublicCommunityItemView,
} from '../../shared/types/index.ts'

const RATE_LIMIT_WINDOW_MS = 60_000
const RATE_LIMIT_MAX_REQUESTS = 10
const RATE_LIMIT_MAX_TRACKED_IPS = 1_000

export interface CommunityItemsDeps {
  repository: CommunityItemsRepository
  now?: () => Date
  generateItemId?: () => string
  nowMs?: () => number
  rateLimitMaxRequests?: number
  rateLimitWindowMs?: number
  env?: NodeJS.ProcessEnv
  logger?: {
    info: (message: string, meta: Record<string, unknown>) => void
    error: (message: string, meta: Record<string, unknown>) => void
  }
}

type SuccessPayload =
  | CommunityItemListResponse
  | PublicCommunityItemView
  | CreateCommunityItemResponse
  | ModerateCommunityItemResponse

function resolveAllowedOrigin(env: NodeJS.ProcessEnv): string {
  const configured = env.ALLOWED_ORIGIN?.trim()
  return configured && configured !== '*' ? configured : ''
}

function jsonResponse(
  statusCode: number,
  payload: SuccessPayload | ApiErrorResponse,
  env: NodeJS.ProcessEnv,
  extraHeaders?: Record<string, string>,
): HttpApiResponse {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders,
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

function createInMemoryRateLimiter(maxRequests: number, windowMs: number) {
  const buckets = new Map<string, { count: number; resetAt: number }>()

  return function check(ip: string, nowMs: number): { allowed: true } | { allowed: false; retryAfterSec: number } {
    if (buckets.size >= RATE_LIMIT_MAX_TRACKED_IPS) {
      for (const [key, entry] of buckets) {
        if (entry.resetAt <= nowMs) buckets.delete(key)
      }
      if (buckets.size >= RATE_LIMIT_MAX_TRACKED_IPS) {
        const oldestKey = buckets.keys().next().value
        if (oldestKey !== undefined) buckets.delete(oldestKey)
      }
    }

    const existing = buckets.get(ip)
    if (!existing || existing.resetAt <= nowMs) {
      buckets.set(ip, { count: 1, resetAt: nowMs + windowMs })
      return { allowed: true }
    }
    if (existing.count >= maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((existing.resetAt - nowMs) / 1000))
      return { allowed: false, retryAfterSec }
    }
    existing.count += 1
    return { allowed: true }
  }
}

/** Strict public projection: approximate coords only, zero moderation or contact fields. */
function toPublicView(record: CommunityItemRecord): PublicCommunityItemView {
  return {
    itemId: record.itemId,
    itemType: record.itemType,
    neighbourhood: record.neighbourhood,
    locationLabel: record.locationLabel,
    approximateCoordinates: approximateCoordinates(record.coordinates),
    ...(record.species ? { species: record.species } : {}),
    description: record.description,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  }
}

export function createCommunityItemsHandler(deps: CommunityItemsDeps) {
  const nowFn = deps.now ?? (() => new Date())
  const nowMsFn = deps.nowMs ?? (() => Date.now())
  const idFn = deps.generateItemId ?? generateCommunityItemId
  const checkRateLimit = createInMemoryRateLimiter(
    deps.rateLimitMaxRequests ?? RATE_LIMIT_MAX_REQUESTS,
    deps.rateLimitWindowMs ?? RATE_LIMIT_WINDOW_MS,
  )
  const logger = deps.logger ?? {
    info: (message, meta) => console.info(message, meta),
    error: (message, meta) => console.error(message, meta),
  }

  return async function handleCommunityItems(event: HttpApiEvent): Promise<HttpApiResponse> {
    const env = deps.env ?? process.env
    const requestId = event?.requestContext?.requestId
    const method = event?.requestContext?.http?.method?.toUpperCase() ?? ''
    const rawPath = event?.rawPath ?? event?.requestContext?.http?.path ?? ''
    const routeKey = event?.routeKey ?? `${method} ${rawPath}`

    try {
      // 1. GET /community/items (Public — approved items only)
      if (
        routeKey === 'GET /community/items' ||
        (method === 'GET' && rawPath === '/community/items')
      ) {
        const parsedQuery = parseListCommunityQuery(event.queryStringParameters)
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

        const page = await deps.repository.queryApprovedItems(parsedQuery.value)
        // Defense-in-depth: never return non-approved items even if a filter/index ever drifted.
        const approvedOnly = page.items.filter((item) => item.moderationStatus === 'approved')

        return jsonResponse(
          200,
          {
            items: approvedOnly.map(toPublicView),
            ...(page.lastEvaluatedKey
              ? { nextCursor: encodeCommunityCursor(page.lastEvaluatedKey) }
              : {}),
          },
          env,
        )
      }

      // 2. POST /community/items (Public — enters pending moderation)
      if (
        routeKey === 'POST /community/items' ||
        (method === 'POST' && rawPath === '/community/items')
      ) {
        const sourceIp = event?.requestContext?.http?.sourceIp?.trim()
        if (sourceIp) {
          const limit = checkRateLimit(sourceIp, nowMsFn())
          if (!limit.allowed) {
            logger.info('community_item_rate_limited', { requestId })
            return jsonResponse(
              429,
              {
                error: 'rate_limited',
                message: 'Too many community submissions. Please wait and try again.',
                requestId,
              },
              env,
              { 'Retry-After': String(limit.retryAfterSec) },
            )
          }
        }

        const parsed = parseCreateCommunityItemRequest(event.body, Boolean(event.isBase64Encoded))
        if (!parsed.ok) {
          return jsonResponse(
            parsed.statusCode,
            {
              error: parsed.error,
              message: parsed.message,
              requestId,
              ...(parsed.details ? { details: parsed.details } : {}),
            },
            env,
          )
        }

        const nowIso = nowFn().toISOString()
        const itemId = idFn()
        const input = parsed.value

        const record: CommunityItemRecord = {
          itemType: input.itemType,
          itemKey: `${nowIso}#${itemId}`,
          itemId,
          neighbourhoodKey: normalizeNeighbourhoodKey(input.neighbourhood),
          neighbourhood: input.neighbourhood,
          locationLabel: input.locationLabel,
          coordinates: input.coordinates, // Already rounded to 2 decimal places
          ...(input.species ? { species: input.species } : {}),
          description: input.description,
          moderationStatus: 'pending',
          createdAt: nowIso,
          updatedAt: nowIso,
          payload: {},
        }

        await deps.repository.createPendingItem(record)

        logger.info('community_item_submitted', {
          requestId,
          itemId,
          itemType: record.itemType,
          moderationStatus: 'pending',
        })

        return jsonResponse(
          201,
          {
            itemId,
            itemType: record.itemType,
            moderationStatus: 'pending',
            createdAt: nowIso,
            message: 'Submission received and queued for review before public listing.',
          },
          env,
        )
      }

      const rawItemId = event.pathParameters?.itemId
      const itemId = typeof rawItemId === 'string' ? rawItemId.trim().toLowerCase() : ''

      // 3. GET /community/items/{itemId} (Public — approved only; 404 otherwise)
      if (
        routeKey === 'GET /community/items/{itemId}' ||
        (method === 'GET' && /^\/community\/items\/[^/]+$/.test(rawPath))
      ) {
        if (!isValidCommunityItemId(itemId)) {
          return jsonResponse(
            400,
            { error: 'invalid_item_id', message: 'Provide a valid item ID.', requestId },
            env,
          )
        }

        const record = await deps.repository.getItemById(itemId)
        if (!record || record.moderationStatus !== 'approved') {
          return jsonResponse(
            404,
            { error: 'not_found', message: 'Community item not found.', requestId },
            env,
          )
        }

        return jsonResponse(200, toPublicView(record), env)
      }

      // 4. PATCH /community/items/{itemId}/moderation (PlatformApproversGroup only)
      if (
        routeKey === 'PATCH /community/items/{itemId}/moderation' ||
        (method === 'PATCH' && /^\/community\/items\/[^/]+\/moderation$/.test(rawPath))
      ) {
        const auth = authorizePlatformApprover(event)
        if (!auth.ok) {
          logger.info('community_moderation_denied', { requestId, statusCode: auth.statusCode })
          return jsonResponse(
            auth.statusCode,
            { error: auth.error, message: auth.message, requestId },
            env,
          )
        }

        if (!isValidCommunityItemId(itemId)) {
          return jsonResponse(
            400,
            { error: 'invalid_item_id', message: 'Provide a valid item ID.', requestId },
            env,
          )
        }

        const parsed = parseModerationRequest(event.body, Boolean(event.isBase64Encoded))
        if (!parsed.ok) {
          return jsonResponse(
            parsed.statusCode,
            {
              error: parsed.error,
              message: parsed.message,
              requestId,
              ...(parsed.details ? { details: parsed.details } : {}),
            },
            env,
          )
        }

        const existing = await deps.repository.getItemById(itemId)
        if (!existing) {
          return jsonResponse(
            404,
            { error: 'not_found', message: 'Community item not found.', requestId },
            env,
          )
        }

        if (existing.moderationStatus !== 'pending') {
          return jsonResponse(
            409,
            {
              error: 'conflict',
              message: 'This item has already been moderated.',
              requestId,
            },
            env,
          )
        }

        const moderatedAt = nowFn().toISOString()
        const nextStatus = parsed.value.decision === 'approve' ? 'approved' : 'rejected'

        try {
          const updated = await deps.repository.moderateItem({
            itemType: existing.itemType,
            itemKey: existing.itemKey,
            nextStatus,
            moderatedAt,
            moderatedByUserId: auth.userId,
            moderationNote: parsed.value.note,
          })

          logger.info('community_item_moderated', {
            requestId,
            itemId,
            decision: parsed.value.decision,
            moderationStatus: updated.moderationStatus,
          })

          return jsonResponse(
            200,
            {
              itemId: updated.itemId,
              moderationStatus: nextStatus,
              moderatedAt,
            },
            env,
          )
        } catch (error) {
          if (isConditionalCheckFailedError(error)) {
            return jsonResponse(
              409,
              {
                error: 'conflict',
                message: 'This item has already been moderated concurrently.',
                requestId,
              },
              env,
            )
          }
          throw error
        }
      }

      return jsonResponse(
        405,
        { error: 'method_not_allowed', message: 'Unsupported route or method.', requestId },
        env,
      )
    } catch (error) {
      logger.error('community_items_error', {
        requestId,
        errorName: error instanceof Error ? error.name : 'unknown_error',
      })
      return jsonResponse(
        500,
        {
          error: 'internal_error',
          message: 'Unable to process community item request right now.',
          requestId,
        },
        env,
      )
    }
  }
}

let defaultHandler: ((event: HttpApiEvent) => Promise<HttpApiResponse>) | null = null

export async function handler(event: HttpApiEvent): Promise<HttpApiResponse> {
  const tableName = process.env.COMMUNITY_TABLE_NAME?.trim()
  if (!tableName) {
    console.error('community_items_misconfigured', {
      requestId: event?.requestContext?.requestId,
      reason: 'missing_community_table_name',
    })
    return jsonResponse(
      500,
      {
        error: 'internal_error',
        message: 'Unable to process community item request right now.',
        requestId: event?.requestContext?.requestId,
      },
      process.env,
    )
  }

  if (!defaultHandler) {
    defaultHandler = createCommunityItemsHandler({
      repository: createDynamoDbCommunityRepository(tableName),
    })
  }

  return defaultHandler(event)
}
