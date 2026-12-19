import {
  generateShelterId,
  isValidShelterId,
  parseCreateShelterRequest,
  parseInviteShelterUserRequest,
  parseListSheltersQuery,
  parseVerificationDecisionRequest,
} from '../../shared/admin/shelterOnboarding.ts'
import { authorizePlatformApprover } from '../../shared/community/auth.ts'
import {
  createDynamoDbAdminSheltersRepository,
  type AdminSheltersRepository,
} from '../../shared/storage/adminSheltersRepository.ts'
import {
  createCognitoShelterAdmin,
  isCognitoUsernameExistsError,
  type CognitoShelterAdmin,
} from '../../shared/storage/cognitoAdminClient.ts'
import { isConditionalCheckFailedError } from '../../shared/storage/reportsRepository.ts'
import type {
  AdminShelterListResponse,
  AdminShelterView,
  ApiErrorResponse,
  HttpApiEvent,
  HttpApiResponse,
  InviteShelterUserResponse,
  ShelterRecord,
  ShelterVerificationDecisionResponse,
  SyncShelterAccessResponse,
} from '../../shared/types/index.ts'

export interface AdminSheltersDeps {
  sheltersRepository: AdminSheltersRepository
  cognitoAdmin: CognitoShelterAdmin
  now?: () => Date
  generateShelterId?: () => string
  env?: NodeJS.ProcessEnv
  logger?: {
    info: (message: string, meta: Record<string, unknown>) => void
    error: (message: string, meta: Record<string, unknown>) => void
  }
}

type SuccessPayload =
  | AdminShelterView
  | AdminShelterListResponse
  | InviteShelterUserResponse
  | ShelterVerificationDecisionResponse
  | SyncShelterAccessResponse

function resolveAllowedOrigin(env: NodeJS.ProcessEnv): string {
  const configured = env.ALLOWED_ORIGIN?.trim()
  return configured && configured !== '*' ? configured : ''
}

function jsonResponse(
  statusCode: number,
  payload: SuccessPayload | (ApiErrorResponse & Record<string, unknown>),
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

function toAdminView(record: ShelterRecord): AdminShelterView {
  return {
    shelterId: record.shelterId,
    organisationCode: record.organisationCode,
    shelterName: record.shelterName,
    verificationStatus: record.verificationStatus,
    primaryRegion: record.primaryRegion,
    contactEmail: record.contactEmail,
    ...(record.contactPhone ? { contactPhone: record.contactPhone } : {}),
    ...(record.verificationSummary ? { verificationSummary: record.verificationSummary } : {}),
    ...(record.verificationNote ? { verificationNote: record.verificationNote } : {}),
    ...(record.invitedEmail ? { invitedEmail: record.invitedEmail } : {}),
    hasAssignedUser: Boolean(record.ownerUserId),
    createdAt: record.createdAt,
    ...(record.updatedAt ? { updatedAt: record.updatedAt } : {}),
    ...(record.verifiedAt ? { verifiedAt: record.verifiedAt } : {}),
    ...(record.rejectedAt ? { rejectedAt: record.rejectedAt } : {}),
  }
}

export function createAdminSheltersHandler(deps: AdminSheltersDeps) {
  const nowFn = deps.now ?? (() => new Date())
  const idFn = deps.generateShelterId ?? generateShelterId
  const logger = deps.logger ?? {
    info: (message, meta) => console.info(message, meta),
    error: (message, meta) => console.error(message, meta),
  }

  return async function handleAdminShelters(event: HttpApiEvent): Promise<HttpApiResponse> {
    const env = deps.env ?? process.env
    const requestId = event?.requestContext?.requestId
    const method = event?.requestContext?.http?.method?.toUpperCase() ?? ''
    const rawPath = event?.rawPath ?? event?.requestContext?.http?.path ?? ''
    const routeKey = event?.routeKey ?? `${method} ${rawPath}`

    try {
      // Every route requires Cognito JWT + exact `platform_approvers` group membership.
      const auth = authorizePlatformApprover(
        event,
        'Account is not authorised for platform shelter onboarding.',
      )
      if (!auth.ok) {
        logger.info('admin_shelter_access_denied', { requestId, statusCode: auth.statusCode })
        return jsonResponse(
          auth.statusCode,
          { error: auth.error, message: auth.message, requestId },
          env,
        )
      }

      // 1. GET /admin/shelters
      if (
        routeKey === 'GET /admin/shelters' ||
        (method === 'GET' && rawPath === '/admin/shelters')
      ) {
        const parsedQuery = parseListSheltersQuery(event.queryStringParameters)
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

        const items = await deps.sheltersRepository.listByVerificationStatus(
          parsedQuery.value.status,
          parsedQuery.value.limit,
        )
        return jsonResponse(
          200,
          { status: parsedQuery.value.status, items: items.map(toAdminView) },
          env,
        )
      }

      // 2. POST /admin/shelters — create pending shelter organisation
      if (
        routeKey === 'POST /admin/shelters' ||
        (method === 'POST' && rawPath === '/admin/shelters')
      ) {
        const parsed = parseCreateShelterRequest(event.body, Boolean(event.isBase64Encoded))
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

        const exists = await deps.sheltersRepository.existsByOrganisationCode(
          parsed.value.organisationCode,
        )
        if (exists) {
          return jsonResponse(
            409,
            {
              error: 'conflict',
              message: 'A shelter with that organisation code already exists.',
              requestId,
            },
            env,
          )
        }

        const nowIso = nowFn().toISOString()
        const record: ShelterRecord = {
          shelterId: idFn(),
          organisationCode: parsed.value.organisationCode,
          shelterName: parsed.value.shelterName,
          verificationStatus: 'pending',
          primaryRegion: parsed.value.primaryRegion,
          primaryRegionKey: parsed.value.primaryRegion.trim().toLowerCase().replace(/\s+/g, ' '),
          contactEmail: parsed.value.contactEmail,
          ...(parsed.value.contactPhone ? { contactPhone: parsed.value.contactPhone } : {}),
          verificationSummary: parsed.value.verificationSummary,
          createdAt: nowIso,
          updatedAt: nowIso,
          createdByUserId: auth.userId,
        }

        try {
          await deps.sheltersRepository.createPendingShelter(record)
        } catch (error) {
          if (isConditionalCheckFailedError(error)) {
            return jsonResponse(
              409,
              { error: 'conflict', message: 'Shelter record conflict. Please retry.', requestId },
              env,
            )
          }
          throw error
        }

        logger.info('admin_shelter_created', {
          requestId,
          shelterId: record.shelterId,
          verificationStatus: 'pending',
        })

        return jsonResponse(201, toAdminView(record), env)
      }

      const rawShelterId = event.pathParameters?.shelterId
      const shelterId = typeof rawShelterId === 'string' ? rawShelterId.trim().toLowerCase() : ''

      // 3. POST /admin/shelters/{shelterId}/invite — invite designated shelter user (NO verified group yet!)
      if (
        routeKey === 'POST /admin/shelters/{shelterId}/invite' ||
        (method === 'POST' && /^\/admin\/shelters\/[^/]+\/invite$/.test(rawPath))
      ) {
        if (!isValidShelterId(shelterId)) {
          return jsonResponse(
            400,
            { error: 'invalid_shelter_id', message: 'Provide a valid shelter ID.', requestId },
            env,
          )
        }

        const parsed = parseInviteShelterUserRequest(event.body, Boolean(event.isBase64Encoded))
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

        const shelter = await deps.sheltersRepository.getShelterById(shelterId)
        if (!shelter) {
          return jsonResponse(
            404,
            { error: 'not_found', message: 'Shelter organisation not found.', requestId },
            env,
          )
        }
        if (shelter.verificationStatus === 'suspended') {
          return jsonResponse(
            409,
            {
              error: 'conflict',
              message: 'Cannot invite a user to a rejected or suspended shelter.',
              requestId,
            },
            env,
          )
        }
        if (shelter.ownerUserId) {
          return jsonResponse(
            409,
            {
              error: 'conflict',
              message: 'This shelter already has an assigned user account.',
              requestId,
            },
            env,
          )
        }

        let invitedSub: string
        try {
          const inviteResult = await deps.cognitoAdmin.inviteShelterUser({
            email: parsed.value.email,
            shelterName: shelter.shelterName,
          })
          invitedSub = inviteResult.userSub
        } catch (error) {
          if (isCognitoUsernameExistsError(error)) {
            return jsonResponse(
              409,
              {
                error: 'conflict',
                message: 'A Cognito account with that email already exists.',
                requestId,
              },
              env,
            )
          }
          logger.error('admin_shelter_invite_failed', {
            requestId,
            shelterId,
            errorName: error instanceof Error ? error.name : 'unknown_error',
          })
          return jsonResponse(
            502,
            {
              error: 'invitation_failed',
              message: 'Unable to send shelter invitation right now.',
              requestId,
            },
            env,
          )
        }

        const subAlreadyLinked = await deps.sheltersRepository.existsByOwnerUserId(invitedSub)
        if (subAlreadyLinked) {
          return jsonResponse(
            409,
            {
              error: 'conflict',
              message: 'That user account is already assigned to another shelter.',
              requestId,
            },
            env,
          )
        }

        try {
          const updated = await deps.sheltersRepository.attachInvitedUser({
            shelterId,
            ownerUserId: invitedSub,
            invitedEmail: parsed.value.email,
            updatedAt: nowFn().toISOString(),
          })

          // Support approve-first, invite-later workflow: only grant `verified_shelters`
          // when the organisation record is already `verified` in DynamoDB.
          let addedToVerifiedGroup = false
          let verifiedGroupSynced = false
          if (updated.verificationStatus === 'verified') {
            try {
              await deps.cognitoAdmin.addUserToVerifiedSheltersGroup(invitedSub)
              addedToVerifiedGroup = true
              verifiedGroupSynced = true
            } catch (error) {
              logger.error('admin_shelter_invite_group_sync_failed', {
                requestId,
                shelterId,
                errorName: error instanceof Error ? error.name : 'unknown_error',
              })
              return jsonResponse(
                502,
                {
                  error: 'group_sync_failed',
                  message:
                    'User was linked to the verified shelter, but adding the user to verified_shelters failed. Retry via /sync-access.',
                  requestId,
                  shelterId,
                  databaseVerificationStatus: updated.verificationStatus,
                  addedToVerifiedGroup: false,
                  verifiedGroupSynced: false,
                },
                env,
              )
            }
          }

          // Never log invited email, sub, or temporary credentials.
          logger.info('admin_shelter_user_invited', {
            requestId,
            shelterId,
            verificationStatus: updated.verificationStatus,
            addedToVerifiedGroup,
            verifiedGroupSynced,
          })

          return jsonResponse(
            200,
            {
              shelterId,
              invitedEmail: parsed.value.email,
              userAssigned: true,
              addedToVerifiedGroup,
              verifiedGroupSynced,
              databaseVerificationStatus: updated.verificationStatus,
              verificationStatus: updated.verificationStatus,
            },
            env,
          )
        } catch (error) {
          if (isConditionalCheckFailedError(error)) {
            return jsonResponse(
              409,
              {
                error: 'conflict',
                message: 'Shelter state changed concurrently during invitation.',
                requestId,
              },
              env,
            )
          }
          throw error
        }
      }

      // 4. POST /admin/shelters/{shelterId}/decision — approve or reject organisation
      if (
        routeKey === 'POST /admin/shelters/{shelterId}/decision' ||
        (method === 'POST' && /^\/admin\/shelters\/[^/]+\/decision$/.test(rawPath))
      ) {
        if (!isValidShelterId(shelterId)) {
          return jsonResponse(
            400,
            { error: 'invalid_shelter_id', message: 'Provide a valid shelter ID.', requestId },
            env,
          )
        }

        const parsed = parseVerificationDecisionRequest(
          event.body,
          Boolean(event.isBase64Encoded),
        )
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

        const existing = await deps.sheltersRepository.getShelterById(shelterId)
        if (!existing) {
          return jsonResponse(
            404,
            { error: 'not_found', message: 'Shelter organisation not found.', requestId },
            env,
          )
        }

        const decidedAt = nowFn().toISOString()
        let updated: ShelterRecord
        try {
          updated = await deps.sheltersRepository.applyVerificationDecision({
            shelterId,
            decision: parsed.value.decision,
            decidedAt,
            decidedByUserId: auth.userId,
            verificationNote: parsed.value.note,
          })
        } catch (error) {
          if (isConditionalCheckFailedError(error)) {
            return jsonResponse(
              409,
              {
                error: 'conflict',
                message: 'Shelter verification status has already been decided.',
                requestId,
              },
              env,
            )
          }
          throw error
        }

        let verifiedGroupUpdated = false
        let verifiedGroupSynced = false
        if (updated.ownerUserId) {
          try {
            if (parsed.value.decision === 'approve') {
              await deps.cognitoAdmin.addUserToVerifiedSheltersGroup(updated.ownerUserId)
            } else {
              await deps.cognitoAdmin.removeUserFromVerifiedSheltersGroup(updated.ownerUserId)
            }
            verifiedGroupUpdated = true
            verifiedGroupSynced = true
          } catch (error) {
            logger.error('admin_shelter_group_sync_failed', {
              requestId,
              shelterId,
              decision: parsed.value.decision,
              errorName: error instanceof Error ? error.name : 'unknown_error',
            })
            return jsonResponse(
              502,
              {
                error: 'group_sync_failed',
                message:
                  'Organisation status was updated in DynamoDB, but updating the Cognito verified_shelters group failed. Retry via /sync-access.',
                requestId,
                shelterId,
                databaseVerificationStatus: updated.verificationStatus,
                verifiedGroupUpdated: false,
                verifiedGroupSynced: false,
              },
              env,
            )
          }
        }

        logger.info('admin_shelter_decided', {
          requestId,
          shelterId,
          decision: parsed.value.decision,
          verificationStatus: updated.verificationStatus,
          verifiedGroupUpdated,
          verifiedGroupSynced,
        })

        return jsonResponse(
          200,
          {
            shelterId,
            verificationStatus: updated.verificationStatus as 'verified' | 'suspended',
            databaseVerificationStatus: updated.verificationStatus as 'verified' | 'suspended',
            decidedAt,
            verifiedGroupUpdated,
            verifiedGroupSynced,
            ...(updated.ownerUserId
              ? {}
              : {
                  syncNote:
                    'No shelter user account is assigned yet; invite one to grant verified access.',
                }),
          },
          env,
        )
      }

      // 5. POST /admin/shelters/{shelterId}/sync-access — idempotent Cognito group reconciliation
      if (
        routeKey === 'POST /admin/shelters/{shelterId}/sync-access' ||
        (method === 'POST' && /^\/admin\/shelters\/[^/]+\/sync-access$/.test(rawPath))
      ) {
        if (!isValidShelterId(shelterId)) {
          return jsonResponse(
            400,
            { error: 'invalid_shelter_id', message: 'Provide a valid shelter ID.', requestId },
            env,
          )
        }

        const shelter = await deps.sheltersRepository.getShelterById(shelterId)
        if (!shelter) {
          return jsonResponse(
            404,
            { error: 'not_found', message: 'Shelter organisation not found.', requestId },
            env,
          )
        }

        if (!shelter.ownerUserId) {
          return jsonResponse(
            200,
            {
              shelterId,
              verificationStatus: shelter.verificationStatus,
              databaseVerificationStatus: shelter.verificationStatus,
              verifiedGroupSynced: false,
              verifiedGroupUpdated: false,
              action: 'none',
              message: 'No shelter user account is assigned to synchronise.',
            },
            env,
          )
        }

        const shouldBeVerified = shelter.verificationStatus === 'verified'
        try {
          if (shouldBeVerified) {
            await deps.cognitoAdmin.addUserToVerifiedSheltersGroup(shelter.ownerUserId)
          } else {
            await deps.cognitoAdmin.removeUserFromVerifiedSheltersGroup(shelter.ownerUserId)
          }
        } catch (error) {
          logger.error('admin_shelter_reconcile_failed', {
            requestId,
            shelterId,
            verificationStatus: shelter.verificationStatus,
            errorName: error instanceof Error ? error.name : 'unknown_error',
          })
          return jsonResponse(
            502,
            {
              error: 'group_sync_failed',
              message: 'Unable to synchronise verified_shelters group membership right now.',
              requestId,
              shelterId,
              databaseVerificationStatus: shelter.verificationStatus,
              verifiedGroupSynced: false,
            },
            env,
          )
        }

        logger.info('admin_shelter_access_synced', {
          requestId,
          shelterId,
          verificationStatus: shelter.verificationStatus,
          action: shouldBeVerified ? 'ensured_present' : 'ensured_absent',
        })

        return jsonResponse(
          200,
          {
            shelterId,
            verificationStatus: shelter.verificationStatus,
            databaseVerificationStatus: shelter.verificationStatus,
            verifiedGroupSynced: true,
            verifiedGroupUpdated: true,
            action: shouldBeVerified ? 'ensured_present' : 'ensured_absent',
            message: shouldBeVerified
              ? 'Verified shelter user membership is synchronised.'
              : 'User has been ensured absent from the verified shelter group.',
          },
          env,
        )
      }

      return jsonResponse(
        405,
        { error: 'method_not_allowed', message: 'Unsupported route or method.', requestId },
        env,
      )
    } catch (error) {
      logger.error('admin_shelters_error', {
        requestId,
        errorName: error instanceof Error ? error.name : 'unknown_error',
      })
      return jsonResponse(
        500,
        {
          error: 'internal_error',
          message: 'Unable to process shelter onboarding request right now.',
          requestId,
        },
        env,
      )
    }
  }
}

let defaultHandler: ((event: HttpApiEvent) => Promise<HttpApiResponse>) | null = null

export async function handler(event: HttpApiEvent): Promise<HttpApiResponse> {
  const sheltersTableName = process.env.SHELTERS_TABLE_NAME?.trim()
  const userPoolId = process.env.USER_POOL_ID?.trim()

  if (!sheltersTableName || !userPoolId) {
    console.error('admin_shelters_misconfigured', {
      requestId: event?.requestContext?.requestId,
      reason: 'missing_env',
    })
    return jsonResponse(
      500,
      {
        error: 'internal_error',
        message: 'Unable to process shelter onboarding request right now.',
        requestId: event?.requestContext?.requestId,
      },
      process.env,
    )
  }

  if (!defaultHandler) {
    defaultHandler = createAdminSheltersHandler({
      sheltersRepository: createDynamoDbAdminSheltersRepository(sheltersTableName),
      cognitoAdmin: createCognitoShelterAdmin(userPoolId),
    })
  }

  return defaultHandler(event)
}
