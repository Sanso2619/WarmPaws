import { randomUUID } from 'node:crypto'
import {
  isValidProcessedImageKey,
  PRESIGN_EXPIRES_IN_SECONDS,
} from '../../shared/photos/policy.ts'
import { isValidCaseId } from '../../shared/reports/tracking.ts'
import { authorizeVerifiedShelter } from '../../shared/shelter/auth.ts'
import {
  encodePaginationCursor,
  INCOMING_QUEUE_STATUSES,
  isAllowedStatusTransition,
  parseDecisionRequest,
  parseListCasesQuery,
  parseStatusUpdateRequest,
} from '../../shared/shelter/workflow.ts'
import {
  createLambdaNotificationDispatcher,
  type NotificationDispatcher,
} from '../../shared/storage/notificationsRepository.ts'
import {
  createS3PhotosReadPresignRepository,
  type PhotosReadPresignRepository,
} from '../../shared/storage/photosRepository.ts'
import { isConditionalCheckFailedError } from '../../shared/storage/reportsRepository.ts'
import {
  createDynamoDbShelterCasesRepository,
  type ShelterCasesRepository,
} from '../../shared/storage/shelterCasesRepository.ts'
import {
  createDynamoDbSheltersReadRepository,
  type SheltersReadRepository,
} from '../../shared/storage/sheltersRepository.ts'
import type {
  ApiErrorResponse,
  HttpApiEvent,
  HttpApiResponse,
  RescueReportRecord,
  ShelterCaseDetailResponse,
  ShelterCaseListResponse,
  ShelterCaseMutationResponse,
  ShelterCaseSummary,
  ShelterInternalNote,
} from '../../shared/types/index.ts'

export interface ShelterCasesDeps {
  sheltersRepository: SheltersReadRepository
  casesRepository: ShelterCasesRepository
  photosReadRepository?: PhotosReadPresignRepository
  notificationDispatcher?: NotificationDispatcher
  now?: () => Date
  generateNoteId?: () => string
  photoExpiresInSeconds?: number
  env?: NodeJS.ProcessEnv
  logger?: {
    info: (message: string, meta: Record<string, unknown>) => void
    error: (message: string, meta: Record<string, unknown>) => void
  }
}

type SuccessPayload =
  | ShelterCaseListResponse
  | ShelterCaseDetailResponse
  | ShelterCaseMutationResponse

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

function resolvePhotoStatus(
  record: RescueReportRecord,
): 'none' | 'pending' | 'ready' | 'failed' {
  if (
    record.imageProcessingStatus === 'ready' &&
    record.processedImageKey &&
    isValidProcessedImageKey(record.processedImageKey)
  ) {
    return 'ready'
  }
  if (record.imageProcessingStatus === 'failed') return 'failed'
  if (record.imageKey || record.imageProcessingStatus === 'pending') return 'pending'
  return 'none'
}

function toSummary(record: RescueReportRecord): ShelterCaseSummary {
  const photoStatus = resolvePhotoStatus(record)
  return {
    caseId: record.caseId,
    species: record.species,
    conditions: record.conditions,
    neighbourhood: record.neighbourhood,
    locationLabel: record.locationLabel,
    urgencyLevel: record.urgency.level,
    urgencyScore: record.urgency.score,
    status: record.status,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    hasPhoto: photoStatus === 'ready',
    photoStatus,
    ...(record.assignedShelterId ? { assignedShelterId: record.assignedShelterId } : {}),
    ...(record.assignedShelterName ? { assignedShelterName: record.assignedShelterName } : {}),
    ...(record.assignedResponderName ? { assignedResponderName: record.assignedResponderName } : {}),
  }
}

function canShelterReadCase(record: RescueReportRecord, shelterId: string): boolean {
  if (record.assignedShelterId === shelterId) return true
  if (!record.assignedShelterId && INCOMING_QUEUE_STATUSES.has(record.status)) return true
  return false
}

function toDetail(
  record: RescueReportRecord,
  photoPresignedUrl: string | undefined,
  photoExpiresIn: number,
): ShelterCaseDetailResponse {
  return {
    caseId: record.caseId,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    neighbourhood: record.neighbourhood,
    locationLabel: record.locationLabel,
    coordinates: record.coordinates,
    ...(record.reporterLocation ? { reporterLocation: record.reporterLocation } : {}),
    ...(record.reporterContact ? { reporterContact: record.reporterContact } : {}),
    species: record.species,
    speciesConfirmedByHuman: record.speciesConfirmedByHuman,
    conditions: record.conditions,
    notes: record.notes,
    ...(record.ambientTempC !== undefined ? { ambientTempC: record.ambientTempC } : {}),
    ...(record.windKph !== undefined ? { windKph: record.windKph } : {}),
    urgency: record.urgency,
    status: record.status,
    statusHistory: Array.isArray(record.statusHistory) ? record.statusHistory : [],
    ...(record.assignedShelterId ? { assignedShelterId: record.assignedShelterId } : {}),
    ...(record.assignedShelterName ? { assignedShelterName: record.assignedShelterName } : {}),
    ...(record.assignedResponderName ? { assignedResponderName: record.assignedResponderName } : {}),
    internalNotes: Array.isArray(record.internalNotes)
      ? record.internalNotes.map((note) => ({
          id: note.id,
          at: note.at,
          authorLabel: note.authorLabel,
          text: note.text,
        }))
      : [],
    ...(record.outcomeSummary ? { outcomeSummary: record.outcomeSummary } : {}),
    photoStatus: resolvePhotoStatus(record),
    ...(photoPresignedUrl ? { photoPresignedUrl, photoExpiresIn } : {}),
  }
}

function toMutationResponse(record: RescueReportRecord): ShelterCaseMutationResponse {
  return {
    caseId: record.caseId,
    status: record.status,
    updatedAt: record.updatedAt,
    assignedShelterId: record.assignedShelterId ?? '',
    assignedShelterName: record.assignedShelterName ?? '',
    ...(record.assignedResponderName ? { assignedResponderName: record.assignedResponderName } : {}),
    ...(record.outcomeSummary ? { outcomeSummary: record.outcomeSummary } : {}),
  }
}

export function createShelterCasesHandler(deps: ShelterCasesDeps) {
  const nowFn = deps.now ?? (() => new Date())
  const noteIdFn = deps.generateNoteId ?? (() => `note-${randomUUID()}`)
  const photoExpiresIn = deps.photoExpiresInSeconds ?? PRESIGN_EXPIRES_IN_SECONDS
  const logger = deps.logger ?? {
    info: (message, meta) => console.info(message, meta),
    error: (message, meta) => console.error(message, meta),
  }

  return async function handleShelterCases(event: HttpApiEvent): Promise<HttpApiResponse> {
    const env = deps.env ?? process.env
    const requestId = event?.requestContext?.requestId
    const method = event?.requestContext?.http?.method?.toUpperCase() ?? ''
    const rawPath = event?.rawPath ?? event?.requestContext?.http?.path ?? ''
    const routeKey = event?.routeKey ?? `${method} ${rawPath}`

    try {
      // Every route requires Cognito JWT + verified_shelters group + verified DynamoDB shelter record.
      const auth = await authorizeVerifiedShelter(event, deps.sheltersRepository)
      if (!auth.ok) {
        logger.info('shelter_access_denied', { requestId, statusCode: auth.statusCode })
        return jsonResponse(
          auth.statusCode,
          { error: auth.error, message: auth.message, requestId },
          env,
        )
      }
      const { identity } = auth

      // 1. GET /shelter/cases
      if (routeKey === 'GET /shelter/cases' || (method === 'GET' && rawPath === '/shelter/cases')) {
        const parsedQuery = parseListCasesQuery(event.queryStringParameters, identity.shelterId)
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

        const q = parsedQuery.value
        const page =
          q.scope === 'incoming'
            ? await deps.casesRepository.queryIncomingCases({
                status: q.status ?? 'submitted',
                urgency: q.urgency,
                limit: q.limit,
                exclusiveStartKey: q.exclusiveStartKey,
              })
            : await deps.casesRepository.queryShelterCases({
                shelterId: identity.shelterId,
                status: q.status,
                urgency: q.urgency,
                limit: q.limit,
                exclusiveStartKey: q.exclusiveStartKey,
              })

        logger.info('shelter_cases_listed', {
          requestId,
          shelterId: identity.shelterId,
          scope: q.scope,
          count: page.items.length,
        })

        return jsonResponse(
          200,
          {
            scope: q.scope,
            items: page.items.map(toSummary),
            ...(page.lastEvaluatedKey
              ? { nextCursor: encodePaginationCursor(page.lastEvaluatedKey) }
              : {}),
          },
          env,
        )
      }

      const rawCaseId = event.pathParameters?.caseId
      const caseId = typeof rawCaseId === 'string' ? rawCaseId.trim().toUpperCase() : ''

      // 2. GET /shelter/cases/{caseId}
      if (
        routeKey === 'GET /shelter/cases/{caseId}' ||
        (method === 'GET' && /^\/shelter\/cases\/[^/]+$/.test(rawPath))
      ) {
        if (!isValidCaseId(caseId)) {
          return jsonResponse(
            400,
            { error: 'invalid_case_id', message: 'Provide a valid case ID.', requestId },
            env,
          )
        }

        const record = await deps.casesRepository.getCaseById(caseId)
        if (!record || !canShelterReadCase(record, identity.shelterId)) {
          // Return 404 for both missing cases and cases owned by another shelter.
          return jsonResponse(
            404,
            { error: 'not_found', message: 'Case not found.', requestId },
            env,
          )
        }

        let photoPresignedUrl: string | undefined
        if (
          record.imageProcessingStatus === 'ready' &&
          record.processedImageKey &&
          isValidProcessedImageKey(record.processedImageKey) &&
          deps.photosReadRepository
        ) {
          photoPresignedUrl = await deps.photosReadRepository.createPresignedReadUrl(
            record.processedImageKey,
            photoExpiresIn,
          )
        }

        logger.info('shelter_case_viewed', {
          requestId,
          shelterId: identity.shelterId,
          caseId,
        })

        return jsonResponse(200, toDetail(record, photoPresignedUrl, photoExpiresIn), env)
      }

      // 3. POST /shelter/cases/{caseId}/decision
      if (
        routeKey === 'POST /shelter/cases/{caseId}/decision' ||
        (method === 'POST' && /^\/shelter\/cases\/[^/]+\/decision$/.test(rawPath))
      ) {
        if (!isValidCaseId(caseId)) {
          return jsonResponse(
            400,
            { error: 'invalid_case_id', message: 'Provide a valid case ID.', requestId },
            env,
          )
        }

        const parsed = parseDecisionRequest(event.body, Boolean(event.isBase64Encoded))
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

        const existing = await deps.casesRepository.getCaseById(caseId)
        if (!existing) {
          return jsonResponse(404, { error: 'not_found', message: 'Case not found.', requestId }, env)
        }
        if (existing.assignedShelterId && existing.assignedShelterId !== identity.shelterId) {
          return jsonResponse(404, { error: 'not_found', message: 'Case not found.', requestId }, env)
        }

        const nowIso = nowFn().toISOString()
        const internalNote: ShelterInternalNote | undefined = parsed.value.reason
          ? {
              id: noteIdFn(),
              at: nowIso,
              authorUserId: identity.userId,
              authorLabel: identity.shelterName,
              text: parsed.value.reason,
            }
          : undefined

        try {
          const updated = await deps.casesRepository.decideCase({
            caseId,
            decision: parsed.value.decision,
            shelterId: identity.shelterId,
            shelterName: identity.shelterName,
            updatedAt: nowIso,
            historyEntry: {
              status: parsed.value.decision === 'accept' ? 'accepted' : 'declined',
              at: nowIso,
              publicNote:
                parsed.value.decision === 'accept'
                  ? 'Accepted by shelter.'
                  : 'Declined by shelter.',
            },
            internalNote,
          })

          // Notify reporter asynchronously if they explicitly opted into email updates.
          // Never fail or roll back the decision on notification dispatch errors.
          if (
            deps.notificationDispatcher &&
            (updated.status === 'accepted' || updated.status === 'declined')
          ) {
            try {
              await deps.notificationDispatcher.dispatch({
                eventType: 'status_changed',
                caseId,
                status: updated.status,
              })
            } catch (notifyError) {
              logger.error('shelter_decision_notification_dispatch_failed', {
                requestId,
                caseId,
                errorName: notifyError instanceof Error ? notifyError.name : 'unknown_error',
              })
            }
          }

          logger.info('shelter_case_decided', {
            requestId,
            shelterId: identity.shelterId,
            caseId,
            decision: parsed.value.decision,
            status: updated.status,
          })

          return jsonResponse(200, toMutationResponse(updated), env)
        } catch (error) {
          if (isConditionalCheckFailedError(error)) {
            return jsonResponse(
              409,
              {
                error: 'conflict',
                message: 'This case has already been updated or assigned.',
                requestId,
              },
              env,
            )
          }
          throw error
        }
      }

      // 4. PATCH /shelter/cases/{caseId}/status
      if (
        routeKey === 'PATCH /shelter/cases/{caseId}/status' ||
        (method === 'PATCH' && /^\/shelter\/cases\/[^/]+\/status$/.test(rawPath))
      ) {
        if (!isValidCaseId(caseId)) {
          return jsonResponse(
            400,
            { error: 'invalid_case_id', message: 'Provide a valid case ID.', requestId },
            env,
          )
        }

        const parsed = parseStatusUpdateRequest(event.body, Boolean(event.isBase64Encoded))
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

        const existing = await deps.casesRepository.getCaseById(caseId)
        if (!existing || existing.assignedShelterId !== identity.shelterId) {
          return jsonResponse(404, { error: 'not_found', message: 'Case not found.', requestId }, env)
        }

        if (
          parsed.value.expectedCurrentStatus &&
          existing.status !== parsed.value.expectedCurrentStatus
        ) {
          return jsonResponse(
            409,
            {
              error: 'conflict',
              message: 'Case status has changed. Refresh and try again.',
              requestId,
            },
            env,
          )
        }

        if (!isAllowedStatusTransition(existing.status, parsed.value.status)) {
          return jsonResponse(
            400,
            {
              error: 'invalid_status_transition',
              message: `Cannot transition case from ${existing.status} to ${parsed.value.status}.`,
              requestId,
            },
            env,
          )
        }

        const nowIso = nowFn().toISOString()
        const internalNote: ShelterInternalNote | undefined = parsed.value.internalNote
          ? {
              id: noteIdFn(),
              at: nowIso,
              authorUserId: identity.userId,
              authorLabel: identity.shelterName,
              text: parsed.value.internalNote,
            }
          : undefined

        try {
          const updated = await deps.casesRepository.updateCaseStatus({
            caseId,
            shelterId: identity.shelterId,
            expectedCurrentStatus: existing.status,
            nextStatus: parsed.value.status,
            updatedAt: nowIso,
            historyEntry: {
              status: parsed.value.status,
              at: nowIso,
              ...(parsed.value.publicNote ? { publicNote: parsed.value.publicNote } : {}),
            },
            internalNote,
            outcomeSummary: parsed.value.outcomeSummary,
            assignedResponderName: parsed.value.assignedResponderName,
          })

          if (
            deps.notificationDispatcher &&
            (updated.status === 'en_route' ||
              updated.status === 'rescued' ||
              updated.status === 'closed')
          ) {
            try {
              await deps.notificationDispatcher.dispatch({
                eventType: 'status_changed',
                caseId,
                status: updated.status,
              })
            } catch (notifyError) {
              logger.error('shelter_status_notification_dispatch_failed', {
                requestId,
                caseId,
                errorName: notifyError instanceof Error ? notifyError.name : 'unknown_error',
              })
            }
          }

          logger.info('shelter_case_status_updated', {
            requestId,
            shelterId: identity.shelterId,
            caseId,
            fromStatus: existing.status,
            toStatus: updated.status,
          })

          return jsonResponse(200, toMutationResponse(updated), env)
        } catch (error) {
          if (isConditionalCheckFailedError(error)) {
            return jsonResponse(
              409,
              {
                error: 'conflict',
                message: 'Case status has changed concurrently. Refresh and try again.',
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
      logger.error('shelter_cases_error', {
        requestId,
        errorName: error instanceof Error ? error.name : 'unknown_error',
      })
      return jsonResponse(
        500,
        {
          error: 'internal_error',
          message: 'Unable to process shelter case request right now.',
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
  const sheltersTableName = process.env.SHELTERS_TABLE_NAME?.trim()
  const photosBucketName = process.env.PHOTOS_BUCKET_NAME?.trim()

  if (!reportsTableName || !sheltersTableName) {
    console.error('shelter_cases_misconfigured', {
      requestId: event?.requestContext?.requestId,
      reason: 'missing_table_env',
    })
    return jsonResponse(
      500,
      {
        error: 'internal_error',
        message: 'Unable to process shelter case request right now.',
        requestId: event?.requestContext?.requestId,
      },
      process.env,
    )
  }

  if (!defaultHandler) {
    const sendNotificationArn = process.env.SEND_NOTIFICATION_FUNCTION_ARN?.trim()
    defaultHandler = createShelterCasesHandler({
      sheltersRepository: createDynamoDbSheltersReadRepository(sheltersTableName),
      casesRepository: createDynamoDbShelterCasesRepository(reportsTableName),
      photosReadRepository: photosBucketName
        ? createS3PhotosReadPresignRepository(photosBucketName)
        : undefined,
      notificationDispatcher: sendNotificationArn
        ? createLambdaNotificationDispatcher(sendNotificationArn)
        : undefined,
    })
  }

  return defaultHandler(event)
}
