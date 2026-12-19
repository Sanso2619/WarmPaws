import {
  generateCaseId,
  generateTrackingToken,
  hashTrackingToken,
} from '../../shared/reports/tracking.ts'
import { calculateUrgency, formatUrgencyKey } from '../../shared/reports/urgency.ts'
import { parseAndValidateCreateReport } from '../../shared/reports/validation.ts'
import {
  createLambdaNotificationDispatcher,
  type NotificationDispatcher,
} from '../../shared/storage/notificationsRepository.ts'
import {
  createLambdaPhotoProcessingDispatcher,
  type PhotoProcessingDispatcher,
} from '../../shared/storage/photoProcessingRepository.ts'
import {
  createS3PendingPhotosVerifier,
  type PendingPhotosVerifier,
} from '../../shared/storage/photosRepository.ts'
import {
  createDynamoDbReportsRepository,
  isConditionalCheckFailedError,
  type ReportsRepository,
} from '../../shared/storage/reportsRepository.ts'
import type {
  ApiErrorResponse,
  CreateReportResponse,
  HttpApiEvent,
  HttpApiResponse,
  RescueReportRecord,
} from '../../shared/types/index.ts'

const MAX_CASE_ID_ATTEMPTS = 3

export interface CreateReportDeps {
  repository: ReportsRepository
  photosVerifier?: PendingPhotosVerifier
  photoProcessingDispatcher?: PhotoProcessingDispatcher
  notificationDispatcher?: NotificationDispatcher
  now?: () => Date
  generateCaseId?: () => string
  generateTrackingToken?: () => string
  hashTrackingToken?: (token: string) => string
  env?: NodeJS.ProcessEnv
  logger?: {
    info: (message: string, meta: Record<string, unknown>) => void
    error: (message: string, meta: Record<string, unknown>) => void
  }
}

function resolveAllowedOrigin(env: NodeJS.ProcessEnv): string {
  const configured = env.ALLOWED_ORIGIN?.trim()
  // Never emit a wildcard CORS origin header.
  return configured && configured !== '*' ? configured : ''
}

function buildJsonHeaders(env: NodeJS.ProcessEnv): Record<string, string> {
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

  return headers
}

function jsonResponse(
  statusCode: number,
  payload: CreateReportResponse | ApiErrorResponse,
  env: NodeJS.ProcessEnv,
): HttpApiResponse {
  return {
    statusCode,
    headers: buildJsonHeaders(env),
    body: JSON.stringify(payload),
  }
}

export function createReportHandler(deps: CreateReportDeps) {
  const nowFn = deps.now ?? (() => new Date())
  const caseIdFn = deps.generateCaseId ?? generateCaseId
  const tokenFn = deps.generateTrackingToken ?? generateTrackingToken
  const hashFn = deps.hashTrackingToken ?? hashTrackingToken
  const logger = deps.logger ?? {
    info: (message, meta) => console.info(message, meta),
    error: (message, meta) => console.error(message, meta),
  }

  return async function handleCreateReport(event: HttpApiEvent): Promise<HttpApiResponse> {
    const env = deps.env ?? process.env
    const requestId = event?.requestContext?.requestId
    const method = event?.requestContext?.http?.method?.toUpperCase()

    if (method && method !== 'POST') {
      return jsonResponse(
        405,
        {
          error: 'method_not_allowed',
          message: 'Only POST requests are supported on /reports.',
          requestId,
        },
        env,
      )
    }

    const parsed = parseAndValidateCreateReport(event?.body, Boolean(event?.isBase64Encoded))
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

    const input = parsed.value

    // Verify any referenced photo upload exists in private S3 and matches allowed type/size.
    if (input.imageKey) {
      if (!deps.photosVerifier) {
        logger.error('report_photo_verifier_unavailable', {
          requestId,
        })
        return jsonResponse(
          500,
          {
            error: 'internal_error',
            message: 'Unable to verify the attached photo right now. Please try again.',
            requestId,
          },
          env,
        )
      }

      try {
        const verification = await deps.photosVerifier.verifyPendingPhoto(input.imageKey)
        if (!verification.ok) {
          logger.info('report_photo_verification_failed', {
            requestId,
            reason: verification.reason,
          })
          return jsonResponse(
            400,
            {
              error: 'invalid_image_reference',
              message: 'The referenced photo upload could not be verified.',
              requestId,
            },
            env,
          )
        }
      } catch (error) {
        logger.error('report_photo_verification_error', {
          requestId,
          errorName: error instanceof Error ? error.name : 'unknown_error',
        })
        return jsonResponse(
          500,
          {
            error: 'internal_error',
            message: 'Unable to verify the attached photo right now. Please try again.',
            requestId,
          },
          env,
        )
      }
    }

    const createdAt = nowFn().toISOString()

    // Always compute urgency and initialize workflow fields server-side.
    // Client-supplied status, urgency, shelter assignment, verification, or IDs are ignored.
    const urgency = calculateUrgency({
      conditions: input.conditions,
      species: input.species,
      ambientTempC: input.ambientTempC,
      windKph: input.windKph,
    })
    const urgencyKey = formatUrgencyKey(urgency.score, createdAt)

    const trackingToken = tokenFn()
    const trackingTokenHash = hashFn(trackingToken)

    for (let attempt = 1; attempt <= MAX_CASE_ID_ATTEMPTS; attempt++) {
      const caseId = caseIdFn()

      const record: RescueReportRecord = {
        caseId,
        trackingTokenHash,
        createdAt,
        updatedAt: createdAt,
        reportPartition: 'REPORT',
        neighbourhoodKey: input.neighbourhood.trim().toLowerCase().replace(/\s+/g, ' '),
        neighbourhood: input.neighbourhood,
        locationLabel: input.locationLabel,
        coordinates: input.coordinates,
        ...(input.reporterLocation ? { reporterLocation: input.reporterLocation } : {}),
        species: input.species,
        speciesConfirmedByHuman: input.speciesConfirmedByHuman,
        conditions: input.conditions,
        notes: input.notes,
        ...(input.ambientTempC !== undefined ? { ambientTempC: input.ambientTempC } : {}),
        ...(input.windKph !== undefined ? { windKph: input.windKph } : {}),
        ...(input.imageKey
          ? {
              imageKey: input.imageKey,
              imageProcessingStatus: 'pending' as const,
            }
          : {}),
        urgency,
        urgencyKey,
        status: 'submitted',
        statusHistory: [
          {
            status: 'submitted',
            at: createdAt,
            publicNote: 'Report submitted and waiting for shelter review.',
          },
        ],
        internalNotes: [],
        ...(input.reporterContact ? { reporterContact: input.reporterContact } : {}),
        ...(input.reporterEmail ? { reporterEmail: input.reporterEmail } : {}),
        emailUpdatesOptIn: input.emailUpdatesOptIn === true,
      }

      try {
        await deps.repository.putNewReport(record)

        // Asynchronously notify matching verified, opted-in shelters.
        // Failures must never roll back or break report submission.
        if (deps.notificationDispatcher) {
          try {
            await deps.notificationDispatcher.dispatch({
              eventType: 'new_report',
              caseId,
            })
          } catch (notifyError) {
            logger.error('report_notification_dispatch_failed', {
              requestId,
              caseId,
              errorName: notifyError instanceof Error ? notifyError.name : 'unknown_error',
            })
          }
        }

        // Asynchronously decode, sanitise, and strip metadata in ProcessPhotoFunction.
        // Never block or fail life-safety report submission on dispatch errors.
        if (input.imageKey && deps.photoProcessingDispatcher) {
          try {
            await deps.photoProcessingDispatcher.dispatch({
              caseId,
              sourceKey: input.imageKey,
            })
          } catch (dispatchError) {
            logger.error('report_photo_dispatch_failed', {
              requestId,
              caseId,
              errorName: dispatchError instanceof Error ? dispatchError.name : 'unknown_error',
            })
          }
        }

        // Log strictly non-sensitive operational metadata (never contact, exact coords, notes, or token).
        logger.info('report_created', {
          requestId,
          caseId,
          status: record.status,
          urgencyLevel: urgency.level,
          species: record.species,
        })

        const responseBody: CreateReportResponse = {
          caseId,
          trackingToken,
          status: record.status,
          urgencyLevel: urgency.level,
          species: record.species,
          neighbourhood: record.neighbourhood,
          createdAt,
          message:
            'Report received. Save both your case ID and tracking token to check updates later.',
        }

        return jsonResponse(201, responseBody, env)
      } catch (error) {
        if (isConditionalCheckFailedError(error)) {
          if (attempt < MAX_CASE_ID_ATTEMPTS) continue
          logger.error('report_case_id_collision_exhausted', {
            requestId,
            attempts: attempt,
          })
          return jsonResponse(
            503,
            {
              error: 'service_unavailable',
              message: 'Unable to assign a unique case ID right now. Please try again.',
              requestId,
            },
            env,
          )
        }

        logger.error('report_create_failed', {
          requestId,
          errorName: error instanceof Error ? error.name : 'unknown_error',
        })

        return jsonResponse(
          500,
          {
            error: 'internal_error',
            message: 'Unable to save the report right now. Please try again.',
            requestId,
          },
          env,
        )
      }
    }

    return jsonResponse(
      500,
      {
        error: 'internal_error',
        message: 'Unable to save the report right now. Please try again.',
        requestId,
      },
      env,
    )
  }
}

let defaultHandler: ((event: HttpApiEvent) => Promise<HttpApiResponse>) | null = null

export async function handler(event: HttpApiEvent): Promise<HttpApiResponse> {
  const tableName = process.env.REPORTS_TABLE_NAME?.trim()
  if (!tableName) {
    console.error('report_create_misconfigured', {
      requestId: event?.requestContext?.requestId,
      reason: 'missing_reports_table_name',
    })
    return jsonResponse(
      500,
      {
        error: 'internal_error',
        message: 'Unable to save the report right now. Please try again.',
        requestId: event?.requestContext?.requestId,
      },
      process.env,
    )
  }

  if (!defaultHandler) {
    const photosBucketName = process.env.PHOTOS_BUCKET_NAME?.trim()
    const processPhotoArn = process.env.PROCESS_PHOTO_FUNCTION_ARN?.trim()
    const sendNotificationArn = process.env.SEND_NOTIFICATION_FUNCTION_ARN?.trim()
    defaultHandler = createReportHandler({
      repository: createDynamoDbReportsRepository(tableName),
      photosVerifier: photosBucketName
        ? createS3PendingPhotosVerifier(photosBucketName)
        : undefined,
      photoProcessingDispatcher: processPhotoArn
        ? createLambdaPhotoProcessingDispatcher(processPhotoArn)
        : undefined,
      notificationDispatcher: sendNotificationArn
        ? createLambdaNotificationDispatcher(sendNotificationArn)
        : undefined,
    })
  }

  return defaultHandler(event)
}
