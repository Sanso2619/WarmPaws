import { authorizeVerifiedShelter } from '../../shared/shelter/auth.ts'
import {
  generateResourceId,
  isValidResourceId,
  MAX_RESOURCE_QUANTITY,
  parseCreateResourceRequest,
  parseUpdateResourceRequest,
} from '../../shared/shelter/resources.ts'
import { isConditionalCheckFailedError } from '../../shared/storage/reportsRepository.ts'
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
  DeleteShelterResourceResponse,
  HttpApiEvent,
  HttpApiResponse,
  ShelterResourceListResponse,
  ShelterResourceRecord,
  ShelterResourceView,
} from '../../shared/types/index.ts'

export interface ShelterResourcesDeps {
  sheltersRepository: SheltersReadRepository
  resourcesRepository: ShelterResourcesRepository
  now?: () => Date
  generateResourceId?: () => string
  env?: NodeJS.ProcessEnv
  logger?: {
    info: (message: string, meta: Record<string, unknown>) => void
    error: (message: string, meta: Record<string, unknown>) => void
  }
}

type SuccessPayload =
  | ShelterResourceListResponse
  | ShelterResourceView
  | DeleteShelterResourceResponse

function resolveAllowedOrigin(env: NodeJS.ProcessEnv): string {
  const configured = env.ALLOWED_ORIGIN?.trim()
  return configured && configured !== '*' ? configured : ''
}

function jsonResponse(
  statusCode: number,
  payload: SuccessPayload | ApiErrorResponse,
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

function toView(record: ShelterResourceRecord): ShelterResourceView {
  const shortfall = Math.max(0, record.target - record.quantity)
  return {
    resourceId: record.resourceId,
    label: record.label,
    category: record.category,
    quantity: record.quantity,
    unit: record.unit,
    target: record.target,
    isShortage: shortfall > 0,
    shortfall,
    version: record.version ?? 1,
    updatedAt: record.updatedAt,
    ...(record.note ? { note: record.note } : {}),
  }
}

export function createShelterResourcesHandler(deps: ShelterResourcesDeps) {
  const nowFn = deps.now ?? (() => new Date())
  const idFn = deps.generateResourceId ?? generateResourceId
  const logger = deps.logger ?? {
    info: (message, meta) => console.info(message, meta),
    error: (message, meta) => console.error(message, meta),
  }

  return async function handleShelterResources(event: HttpApiEvent): Promise<HttpApiResponse> {
    const env = deps.env ?? process.env
    const requestId = event?.requestContext?.requestId
    const method = event?.requestContext?.http?.method?.toUpperCase() ?? ''
    const rawPath = event?.rawPath ?? event?.requestContext?.http?.path ?? ''
    const routeKey = event?.routeKey ?? `${method} ${rawPath}`

    try {
      // Every route requires Cognito JWT + verified_shelters group + verified DynamoDB shelter.
      const auth = await authorizeVerifiedShelter(event, deps.sheltersRepository)
      if (!auth.ok) {
        logger.info('shelter_resources_access_denied', { requestId, statusCode: auth.statusCode })
        return jsonResponse(
          auth.statusCode,
          { error: auth.error, message: auth.message, requestId },
          env,
        )
      }
      const { identity } = auth

      // 1. GET /shelter/resources
      if (
        routeKey === 'GET /shelter/resources' ||
        (method === 'GET' && rawPath === '/shelter/resources')
      ) {
        const items = await deps.resourcesRepository.listResourcesByShelter(identity.shelterId)
        logger.info('shelter_resources_listed', {
          requestId,
          shelterId: identity.shelterId,
          count: items.length,
        })
        return jsonResponse(200, { items: items.map(toView) }, env)
      }

      // 2. POST /shelter/resources
      if (
        routeKey === 'POST /shelter/resources' ||
        (method === 'POST' && rawPath === '/shelter/resources')
      ) {
        const parsed = parseCreateResourceRequest(event.body, Boolean(event.isBase64Encoded))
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

        const record: ShelterResourceRecord = {
          shelterId: identity.shelterId,
          resourceId: idFn(),
          label: parsed.value.label,
          category: parsed.value.category,
          quantity: parsed.value.quantity,
          target: parsed.value.target,
          unit: parsed.value.unit,
          updatedAt: nowFn().toISOString(),
          version: 1,
          ...(parsed.value.note ? { note: parsed.value.note } : {}),
        }

        try {
          await deps.resourcesRepository.createResource(record)
        } catch (error) {
          if (isConditionalCheckFailedError(error)) {
            return jsonResponse(
              409,
              {
                error: 'conflict',
                message: 'Resource already exists. Please try again.',
                requestId,
              },
              env,
            )
          }
          throw error
        }

        logger.info('shelter_resource_created', {
          requestId,
          shelterId: identity.shelterId,
          resourceId: record.resourceId,
        })

        return jsonResponse(201, toView(record), env)
      }

      const rawResourceId = event.pathParameters?.resourceId
      const resourceId = typeof rawResourceId === 'string' ? rawResourceId.trim().toLowerCase() : ''

      // 3. PATCH /shelter/resources/{resourceId}
      if (
        routeKey === 'PATCH /shelter/resources/{resourceId}' ||
        (method === 'PATCH' && /^\/shelter\/resources\/[^/]+$/.test(rawPath))
      ) {
        if (!isValidResourceId(resourceId)) {
          return jsonResponse(
            400,
            { error: 'invalid_resource_id', message: 'Provide a valid resource ID.', requestId },
            env,
          )
        }

        const parsed = parseUpdateResourceRequest(event.body, Boolean(event.isBase64Encoded))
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

        const existing = await deps.resourcesRepository.getResource(identity.shelterId, resourceId)
        if (!existing) {
          return jsonResponse(
            404,
            { error: 'not_found', message: 'Resource not found.', requestId },
            env,
          )
        }

        if (
          parsed.value.expectedVersion !== undefined &&
          (existing.version ?? 1) !== parsed.value.expectedVersion
        ) {
          return jsonResponse(
            409,
            {
              error: 'conflict',
              message: 'Resource has been updated concurrently. Refresh and try again.',
              requestId,
            },
            env,
          )
        }

        if (parsed.value.quantityDelta !== undefined) {
          const nextQty = existing.quantity + parsed.value.quantityDelta
          if (nextQty < 0) {
            return jsonResponse(
              400,
              {
                error: 'insufficient_stock',
                message: 'Stock quantity cannot become negative.',
                requestId,
              },
              env,
            )
          }
          if (nextQty > MAX_RESOURCE_QUANTITY) {
            return jsonResponse(
              400,
              {
                error: 'validation_failed',
                message: `Stock quantity cannot exceed ${MAX_RESOURCE_QUANTITY}.`,
                requestId,
              },
              env,
            )
          }
        }

        try {
          const updated = await deps.resourcesRepository.updateResource({
            shelterId: identity.shelterId,
            resourceId,
            patch: parsed.value,
            updatedAt: nowFn().toISOString(),
          })

          logger.info('shelter_resource_updated', {
            requestId,
            shelterId: identity.shelterId,
            resourceId,
          })

          return jsonResponse(200, toView(updated), env)
        } catch (error) {
          if (isConditionalCheckFailedError(error)) {
            return jsonResponse(
              409,
              {
                error: 'conflict',
                message: 'Stock update conflicted with a concurrent change or insufficient stock.',
                requestId,
              },
              env,
            )
          }
          throw error
        }
      }

      // 4. DELETE /shelter/resources/{resourceId}
      if (
        routeKey === 'DELETE /shelter/resources/{resourceId}' ||
        (method === 'DELETE' && /^\/shelter\/resources\/[^/]+$/.test(rawPath))
      ) {
        if (!isValidResourceId(resourceId)) {
          return jsonResponse(
            400,
            { error: 'invalid_resource_id', message: 'Provide a valid resource ID.', requestId },
            env,
          )
        }

        let expectedVersion: number | undefined
        const rawExpected = event.queryStringParameters?.expectedVersion?.trim()
        if (rawExpected) {
          const parsedVer = Number(rawExpected)
          if (!Number.isInteger(parsedVer) || parsedVer < 1) {
            return jsonResponse(
              400,
              {
                error: 'validation_failed',
                message: 'expectedVersion must be a positive integer.',
                requestId,
              },
              env,
            )
          }
          expectedVersion = parsedVer
        }

        const existing = await deps.resourcesRepository.getResource(identity.shelterId, resourceId)
        if (!existing) {
          return jsonResponse(
            404,
            { error: 'not_found', message: 'Resource not found.', requestId },
            env,
          )
        }

        try {
          await deps.resourcesRepository.deleteResource({
            shelterId: identity.shelterId,
            resourceId,
            expectedVersion,
          })

          logger.info('shelter_resource_deleted', {
            requestId,
            shelterId: identity.shelterId,
            resourceId,
          })

          return jsonResponse(200, { resourceId, deleted: true }, env)
        } catch (error) {
          if (isConditionalCheckFailedError(error)) {
            return jsonResponse(
              409,
              {
                error: 'conflict',
                message: 'Resource was modified or removed concurrently. Refresh and try again.',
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
      logger.error('shelter_resources_error', {
        requestId,
        errorName: error instanceof Error ? error.name : 'unknown_error',
      })
      return jsonResponse(
        500,
        {
          error: 'internal_error',
          message: 'Unable to process shelter resource request right now.',
          requestId,
        },
        env,
      )
    }
  }
}

let defaultHandler: ((event: HttpApiEvent) => Promise<HttpApiResponse>) | null = null

export async function handler(event: HttpApiEvent): Promise<HttpApiResponse> {
  const resourcesTableName = process.env.RESOURCES_TABLE_NAME?.trim()
  const sheltersTableName = process.env.SHELTERS_TABLE_NAME?.trim()

  if (!resourcesTableName || !sheltersTableName) {
    console.error('shelter_resources_misconfigured', {
      requestId: event?.requestContext?.requestId,
      reason: 'missing_table_env',
    })
    return jsonResponse(
      500,
      {
        error: 'internal_error',
        message: 'Unable to process shelter resource request right now.',
        requestId: event?.requestContext?.requestId,
      },
      process.env,
    )
  }

  if (!defaultHandler) {
    defaultHandler = createShelterResourcesHandler({
      sheltersRepository: createDynamoDbSheltersReadRepository(sheltersTableName),
      resourcesRepository: createDynamoDbShelterResourcesRepository(resourcesTableName),
    })
  }

  return defaultHandler(event)
}
