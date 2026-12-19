import { generateShelterId } from '../../shared/admin/shelterOnboarding.ts'
import {
  generateSelfOrganisationCode,
  parseSelfRegisterRequest,
  toShelterProfileView,
} from '../../shared/shelter/profile.ts'
import { isConditionalCheckFailedError } from '../../shared/storage/reportsRepository.ts'
import type {
  ApiErrorResponse,
  HttpApiEvent,
  HttpApiResponse,
  ShelterProfileResponse,
  ShelterRecord,
} from '../../shared/types/index.ts'

export interface ShelterProfileRepository {
  getShelterByOwnerUserId(ownerUserId: string): Promise<ShelterRecord | null>
  existsByOrganisationCode(organisationCode: string): Promise<boolean>
  createPendingShelter(record: ShelterRecord): Promise<void>
}

export interface ShelterProfileDeps {
  repository: ShelterProfileRepository
  now?: () => Date
  generateShelterId?: () => string
  generateOrganisationCode?: () => string
  env?: NodeJS.ProcessEnv
  logger?: {
    info: (message: string, meta: Record<string, unknown>) => void
    error: (message: string, meta: Record<string, unknown>) => void
  }
}

const MAX_CODE_ATTEMPTS = 5
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

function resolveAllowedOrigin(env: NodeJS.ProcessEnv): string {
  const configured = env.ALLOWED_ORIGIN?.trim()
  return configured && configured !== '*' ? configured : ''
}

function jsonResponse(
  statusCode: number,
  payload: ShelterProfileResponse | ApiErrorResponse,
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

function extractVerifiedJwtIdentity(event: HttpApiEvent): {
  ok: true
  userId: string
  email?: string
  requestedOrg?: string
} | {
  ok: false
  statusCode: 401 | 403
  error: string
  message: string
} {
  const claims = event?.requestContext?.authorizer?.jwt?.claims
  const rawSub = claims?.sub
  const userId = typeof rawSub === 'string' ? rawSub.trim() : ''
  if (!userId) {
    return {
      ok: false,
      statusCode: 401,
      error: 'unauthorized',
      message: 'Authentication is required.',
    }
  }

  // Never allow unverified email addresses to create shelter organisation profiles.
  const emailVerified = claims?.email_verified
  if (emailVerified === false || emailVerified === 'false') {
    return {
      ok: false,
      statusCode: 403,
      error: 'email_not_verified',
      message: 'Confirm your email address before completing shelter registration.',
    }
  }

  const rawEmail = typeof claims?.email === 'string' ? claims.email.trim().toLowerCase() : ''
  const email = rawEmail && EMAIL_PATTERN.test(rawEmail) ? rawEmail : undefined
  const rawOrg =
    typeof claims?.['custom:requestedOrg'] === 'string'
      ? claims['custom:requestedOrg'].trim()
      : ''

  return {
    ok: true,
    userId,
    ...(email ? { email } : {}),
    ...(rawOrg.length >= 2 && rawOrg.length <= 120 ? { requestedOrg: rawOrg } : {}),
  }
}

/**
 * Self-service shelter profile handler (authenticated via Cognito JWT,
 * intentionally NOT gated on `verified_shelters` so pending accounts can
 * create and inspect ONLY their own shelter profile record).
 *
 * Security invariants:
 * - Always forces `verificationStatus: 'pending'` on creation.
 * - Never grants `verified_shelters` group membership or operational access.
 * - Never trusts client-supplied shelterId, ownerUserId, or verificationStatus.
 * - Never allows overwriting an existing shelter profile.
 */
export function createShelterProfileHandler(deps: ShelterProfileDeps) {
  const nowFn = deps.now ?? (() => new Date())
  const idFn = deps.generateShelterId ?? generateShelterId
  const codeFn = deps.generateOrganisationCode ?? generateSelfOrganisationCode
  const logger = deps.logger ?? {
    info: (message, meta) => console.info(message, meta),
    error: (message, meta) => console.error(message, meta),
  }

  return async function handleShelterProfile(event: HttpApiEvent): Promise<HttpApiResponse> {
    const env = deps.env ?? process.env
    const requestId = event?.requestContext?.requestId
    const method = event?.requestContext?.http?.method?.toUpperCase() ?? ''
    const rawPath = event?.rawPath ?? event?.requestContext?.http?.path ?? ''
    const routeKey = event?.routeKey ?? `${method} ${rawPath}`

    try {
      const identity = extractVerifiedJwtIdentity(event)
      if (!identity.ok) {
        logger.info('shelter_profile_access_denied', {
          requestId,
          statusCode: identity.statusCode,
        })
        return jsonResponse(
          identity.statusCode,
          { error: identity.error, message: identity.message, requestId },
          env,
        )
      }

      // 1. GET /shelter/profile — return authenticated user's own shelter profile (pending/verified/suspended)
      if (
        routeKey === 'GET /shelter/profile' ||
        (method === 'GET' && rawPath === '/shelter/profile')
      ) {
        const existing = await deps.repository.getShelterByOwnerUserId(identity.userId)
        if (!existing) {
          return jsonResponse(
            404,
            {
              error: 'not_found',
              message: 'No shelter profile exists for this account yet.',
              requestId,
            },
            env,
          )
        }
        return jsonResponse(200, toShelterProfileView(existing), env)
      }

      // 2. POST /shelter/register — create isolated pending shelter record for authenticated user
      if (
        routeKey === 'POST /shelter/register' ||
        (method === 'POST' && rawPath === '/shelter/register')
      ) {
        const existing = await deps.repository.getShelterByOwnerUserId(identity.userId)
        if (existing) {
          return jsonResponse(
            409,
            {
              error: 'profile_exists',
              message: 'A shelter profile already exists for this account.',
              requestId,
            },
            env,
          )
        }

        const parsed = parseSelfRegisterRequest(event.body, Boolean(event.isBase64Encoded))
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

        const contactEmail = identity.email ?? parsed.value.contactEmail
        if (!contactEmail) {
          return jsonResponse(
            400,
            {
              error: 'validation_failed',
              message: 'A verified work email address is required.',
              requestId,
              details: [{ field: 'contactEmail', message: 'Enter a valid work email address.' }],
            },
            env,
          )
        }

        let organisationCode = ''
        for (let attempt = 0; attempt < MAX_CODE_ATTEMPTS; attempt++) {
          const candidate = codeFn()
          const taken = await deps.repository.existsByOrganisationCode(candidate)
          if (!taken) {
            organisationCode = candidate
            break
          }
        }
        if (!organisationCode) {
          return jsonResponse(
            503,
            {
              error: 'service_unavailable',
              message: 'Unable to allocate an organisation code right now. Please try again.',
              requestId,
            },
            env,
          )
        }

        const nowIso = nowFn().toISOString()
        const primaryRegion = parsed.value.primaryRegion ?? 'Not specified'
        const record: ShelterRecord = {
          shelterId: idFn(),
          ownerUserId: identity.userId,
          organisationCode,
          shelterName: parsed.value.shelterName,
          verificationStatus: 'pending',
          primaryRegion,
          ...(parsed.value.primaryRegion
            ? {
                primaryRegionKey: parsed.value.primaryRegion
                  .trim()
                  .toLowerCase()
                  .replace(/\s+/g, ' '),
              }
            : {}),
          contactEmail,
          contactPhone: parsed.value.contactPhone,
          verificationSummary: 'Self-registered shelter account awaiting organisation verification.',
          createdAt: nowIso,
          updatedAt: nowIso,
          createdByUserId: identity.userId,
        }

        try {
          await deps.repository.createPendingShelter(record)
        } catch (error) {
          if (isConditionalCheckFailedError(error)) {
            return jsonResponse(
              409,
              {
                error: 'conflict',
                message: 'A shelter profile conflict occurred. Please sign in again.',
                requestId,
              },
              env,
            )
          }
          throw error
        }

        // Log only non-sensitive metadata (never log email, phone, or user sub).
        logger.info('shelter_self_registered', {
          requestId,
          shelterId: record.shelterId,
          verificationStatus: 'pending',
        })

        return jsonResponse(201, toShelterProfileView(record), env)
      }

      return jsonResponse(
        405,
        { error: 'method_not_allowed', message: 'Unsupported route or method.', requestId },
        env,
      )
    } catch (error) {
      logger.error('shelter_profile_error', {
        requestId,
        errorName: error instanceof Error ? error.name : 'unknown_error',
      })
      return jsonResponse(
        500,
        {
          error: 'internal_error',
          message: 'Unable to process shelter profile request right now.',
          requestId,
        },
        env,
      )
    }
  }
}

function createDynamoDbShelterProfileRepository(tableName: string): ShelterProfileRepository {
  let bundlePromise: Promise<{
    docClient: import('@aws-sdk/lib-dynamodb').DynamoDBDocumentClient
    PutCommand: typeof import('@aws-sdk/lib-dynamodb').PutCommand
    QueryCommand: typeof import('@aws-sdk/lib-dynamodb').QueryCommand
  }> | null = null

  function getBundle() {
    if (!bundlePromise) {
      bundlePromise = (async () => {
        const [{ DynamoDBClient }, { DynamoDBDocumentClient, PutCommand, QueryCommand }] =
          await Promise.all([
            import('@aws-sdk/client-dynamodb'),
            import('@aws-sdk/lib-dynamodb'),
          ])
        return {
          docClient: DynamoDBDocumentClient.from(new DynamoDBClient({}), {
            marshallOptions: { removeUndefinedValues: true },
          }),
          PutCommand,
          QueryCommand,
        }
      })()
    }
    return bundlePromise
  }

  return {
    async getShelterByOwnerUserId(ownerUserId: string): Promise<ShelterRecord | null> {
      const { docClient, QueryCommand } = await getBundle()
      const res = await docClient.send(
        new QueryCommand({
          TableName: tableName,
          IndexName: 'OwnerUserIdIndex',
          KeyConditionExpression: 'ownerUserId = :ownerUserId',
          ExpressionAttributeValues: { ':ownerUserId': ownerUserId },
          Limit: 1,
        }),
      )
      return (res.Items?.[0] as ShelterRecord | undefined) ?? null
    },

    async existsByOrganisationCode(organisationCode: string): Promise<boolean> {
      const { docClient, QueryCommand } = await getBundle()
      const res = await docClient.send(
        new QueryCommand({
          TableName: tableName,
          IndexName: 'OrganisationCodeIndex',
          KeyConditionExpression: 'organisationCode = :code',
          ExpressionAttributeValues: { ':code': organisationCode },
          Limit: 1,
        }),
      )
      return Boolean(res.Items && res.Items.length > 0)
    },

    async createPendingShelter(record: ShelterRecord): Promise<void> {
      const { docClient, PutCommand } = await getBundle()
      await docClient.send(
        new PutCommand({
          TableName: tableName,
          Item: record,
          ConditionExpression: 'attribute_not_exists(shelterId)',
        }),
      )
    },
  }
}

let defaultHandler: ((event: HttpApiEvent) => Promise<HttpApiResponse>) | null = null

export async function handler(event: HttpApiEvent): Promise<HttpApiResponse> {
  const tableName = process.env.SHELTERS_TABLE_NAME?.trim()
  if (!tableName) {
    console.error('shelter_profile_misconfigured', {
      requestId: event?.requestContext?.requestId,
      reason: 'missing_shelters_table_name',
    })
    return jsonResponse(
      500,
      {
        error: 'internal_error',
        message: 'Unable to process shelter profile request right now.',
        requestId: event?.requestContext?.requestId,
      },
      process.env,
    )
  }

  if (!defaultHandler) {
    defaultHandler = createShelterProfileHandler({
      repository: createDynamoDbShelterProfileRepository(tableName),
    })
  }

  return defaultHandler(event)
}
