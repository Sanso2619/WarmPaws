import {
  buildProcessedImageKey,
  isValidPendingImageKey,
} from '../../shared/photos/policy.ts'
import {
  sanitizeAnimalPhoto,
  type SanitizePhotoResult,
} from '../../shared/photos/processor.ts'
import { isValidCaseId } from '../../shared/reports/tracking.ts'
import {
  createDynamoDbPhotoProcessingReportsRepository,
  createS3PhotoProcessingRepository,
  type PhotoProcessingReportsRepository,
  type PhotoProcessingS3Repository,
} from '../../shared/storage/photoProcessingRepository.ts'
import type { ImageProcessingErrorCode } from '../../shared/types/index.ts'

export interface ProcessPhotoEvent {
  caseId?: unknown
  sourceKey?: unknown
}

export interface ProcessPhotoResult {
  status: 'ready' | 'failed' | 'skipped'
  reason?: string
  processedImageKey?: string
}

export interface ProcessPhotoDeps {
  s3Repository: PhotoProcessingS3Repository
  reportsRepository: PhotoProcessingReportsRepository
  sanitize?: (inputBytes: Uint8Array) => Promise<SanitizePhotoResult>
  now?: () => Date
  logger?: {
    info: (message: string, meta: Record<string, unknown>) => void
    error: (message: string, meta: Record<string, unknown>) => void
  }
}

export function createProcessPhotoHandler(deps: ProcessPhotoDeps) {
  const sanitizeFn = deps.sanitize ?? sanitizeAnimalPhoto
  const nowFn = deps.now ?? (() => new Date())
  const logger = deps.logger ?? {
    info: (message, meta) => console.info(message, meta),
    error: (message, meta) => console.error(message, meta),
  }

  async function failSafely(
    caseId: string,
    sourceKey: string,
    errorCode: ImageProcessingErrorCode,
    cleanupPending: boolean,
  ): Promise<ProcessPhotoResult> {
    await deps.reportsRepository.markPhotoFailed({
      caseId,
      sourceKey,
      errorCode,
      updatedAt: nowFn().toISOString(),
    })

    if (cleanupPending) {
      try {
        await deps.s3Repository.deletePendingObject(sourceKey)
      } catch {
        // Pending lifecycle rule expires leftovers after 1 day.
      }
    }

    logger.info('photo_processing_failed', { caseId, errorCode })
    return { status: 'failed', reason: errorCode }
  }

  return async function handleProcessPhoto(
    event: ProcessPhotoEvent,
  ): Promise<ProcessPhotoResult> {
    const rawCaseId = typeof event?.caseId === 'string' ? event.caseId.trim().toUpperCase() : ''
    const sourceKey = typeof event?.sourceKey === 'string' ? event.sourceKey.trim() : ''

    if (!isValidCaseId(rawCaseId) || !isValidPendingImageKey(sourceKey)) {
      logger.info('photo_processing_invalid_event', {
        validCaseId: isValidCaseId(rawCaseId),
        validSourceKey: isValidPendingImageKey(sourceKey),
      })
      return { status: 'skipped', reason: 'invalid_event' }
    }

    const reportState = await deps.reportsRepository.getReportPhotoState(rawCaseId)
    if (!reportState) {
      logger.info('photo_processing_skipped', { caseId: rawCaseId, reason: 'missing_report' })
      return { status: 'skipped', reason: 'missing_report' }
    }

    // Idempotent duplicate handling: never reprocess or overwrite a ready image.
    if (reportState.imageProcessingStatus === 'ready' && reportState.processedImageKey) {
      logger.info('photo_processing_skipped', { caseId: rawCaseId, reason: 'already_ready' })
      return {
        status: 'skipped',
        reason: 'already_ready',
        processedImageKey: reportState.processedImageKey,
      }
    }

    if (reportState.imageKey !== sourceKey) {
      logger.info('photo_processing_skipped', { caseId: rawCaseId, reason: 'source_mismatch' })
      return { status: 'skipped', reason: 'source_mismatch' }
    }

    let sourceBytes: Uint8Array | null
    try {
      sourceBytes = await deps.s3Repository.getPendingObjectBytes(sourceKey)
    } catch (error) {
      if (error instanceof Error && error.message === 'photo_too_large') {
        return failSafely(rawCaseId, sourceKey, 'too_large', true)
      }
      logger.error('photo_processing_download_error', {
        caseId: rawCaseId,
        errorName: error instanceof Error ? error.name : 'unknown_error',
      })
      return failSafely(rawCaseId, sourceKey, 'processing_error', false)
    }

    if (!sourceBytes) {
      return failSafely(rawCaseId, sourceKey, 'source_not_found', false)
    }

    const sanitized = await sanitizeFn(sourceBytes)
    if (!sanitized.ok) {
      return failSafely(rawCaseId, sourceKey, sanitized.errorCode, true)
    }

    const processedImageKey = buildProcessedImageKey(sourceKey, sanitized.contentType)
    if (!processedImageKey) {
      return failSafely(rawCaseId, sourceKey, 'processing_error', false)
    }

    try {
      await deps.s3Repository.putProcessedObject({
        key: processedImageKey,
        body: sanitized.outputBytes,
        contentType: sanitized.contentType,
      })
    } catch (error) {
      logger.error('photo_processing_upload_error', {
        caseId: rawCaseId,
        errorName: error instanceof Error ? error.name : 'unknown_error',
      })
      return failSafely(rawCaseId, sourceKey, 'processing_error', false)
    }

    const updated = await deps.reportsRepository.markPhotoReady({
      caseId: rawCaseId,
      sourceKey,
      processedImageKey,
      processedAt: nowFn().toISOString(),
    })

    if (!updated) {
      logger.info('photo_processing_skipped', { caseId: rawCaseId, reason: 'concurrent_update' })
      return { status: 'skipped', reason: 'concurrent_update' }
    }

    // Best-effort removal of untrusted pending object; 1-day lifecycle rule backs this up.
    try {
      await deps.s3Repository.deletePendingObject(sourceKey)
    } catch {
      // Non-fatal cleanup error.
    }

    logger.info('photo_processing_ready', {
      caseId: rawCaseId,
      contentType: sanitized.contentType,
      width: sanitized.width,
      height: sanitized.height,
    })

    return { status: 'ready', processedImageKey }
  }
}

let defaultHandler: ((event: ProcessPhotoEvent) => Promise<ProcessPhotoResult>) | null = null

export async function handler(event: ProcessPhotoEvent): Promise<ProcessPhotoResult> {
  const bucketName = process.env.PHOTOS_BUCKET_NAME?.trim()
  const tableName = process.env.REPORTS_TABLE_NAME?.trim()

  if (!bucketName || !tableName) {
    console.error('photo_processing_misconfigured', { reason: 'missing_env' })
    throw new Error('photo_processing_misconfigured')
  }

  if (!defaultHandler) {
    defaultHandler = createProcessPhotoHandler({
      s3Repository: createS3PhotoProcessingRepository(bucketName),
      reportsRepository: createDynamoDbPhotoProcessingReportsRepository(tableName),
    })
  }

  return defaultHandler(event)
}
