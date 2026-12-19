import {
  generatePendingImageKey,
  MAX_PHOTO_BYTES,
  parseAndValidatePresignUpload,
  PRESIGN_EXPIRES_IN_SECONDS,
  type AllowedPhotoContentType,
} from '../../shared/photos/policy.ts'
import {
  createS3PhotosPresignRepository,
  type PhotosPresignRepository,
} from '../../shared/storage/photosRepository.ts'
import type {
  ApiErrorResponse,
  HttpApiEvent,
  HttpApiResponse,
  PresignUploadResponse,
} from '../../shared/types/index.ts'

const RATE_LIMIT_WINDOW_MS = 60_000
const RATE_LIMIT_MAX_REQUESTS = 10
const RATE_LIMIT_MAX_TRACKED_IPS = 1_000

export interface PresignUploadDeps {
  repository: PhotosPresignRepository
  generateImageKey?: (contentType: AllowedPhotoContentType) => string
  expiresInSeconds?: number
  now?: () => number
  rateLimitMaxRequests?: number
  rateLimitWindowMs?: number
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

function buildJsonHeaders(
  env: NodeJS.ProcessEnv,
  extra?: Record<string, string>,
): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...extra,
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
  payload: PresignUploadResponse | ApiErrorResponse,
  env: NodeJS.ProcessEnv,
  extraHeaders?: Record<string, string>,
): HttpApiResponse {
  return {
    statusCode,
    headers: buildJsonHeaders(env, extraHeaders),
    body: JSON.stringify(payload),
  }
}

/**
 * Best-effort in-memory per-IP fixed-window limiter (per warm Lambda container).
 * Complements API Gateway route-level throttling without extra paid services.
 */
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

export function createPresignUploadHandler(deps: PresignUploadDeps) {
  const keyFn = deps.generateImageKey ?? generatePendingImageKey
  const expiresInSeconds = deps.expiresInSeconds ?? PRESIGN_EXPIRES_IN_SECONDS
  const nowFn = deps.now ?? (() => Date.now())
  const checkRateLimit = createInMemoryRateLimiter(
    deps.rateLimitMaxRequests ?? RATE_LIMIT_MAX_REQUESTS,
    deps.rateLimitWindowMs ?? RATE_LIMIT_WINDOW_MS,
  )
  const logger = deps.logger ?? {
    info: (message, meta) => console.info(message, meta),
    error: (message, meta) => console.error(message, meta),
  }

  return async function handlePresignUpload(event: HttpApiEvent): Promise<HttpApiResponse> {
    const env = deps.env ?? process.env
    const requestId = event?.requestContext?.requestId
    const method = event?.requestContext?.http?.method?.toUpperCase()

    if (method && method !== 'POST') {
      return jsonResponse(
        405,
        {
          error: 'method_not_allowed',
          message: 'Only POST requests are supported on /uploads/presign.',
          requestId,
        },
        env,
      )
    }

    const sourceIp = event?.requestContext?.http?.sourceIp?.trim()
    if (sourceIp) {
      const limit = checkRateLimit(sourceIp, nowFn())
      if (!limit.allowed) {
        // Log only non-sensitive metadata (never log raw caller IP).
        logger.info('photo_presign_rate_limited', { requestId })
        return jsonResponse(
          429,
          {
            error: 'rate_limited',
            message: 'Too many upload requests. Please wait a moment and try again.',
            requestId,
          },
          env,
          { 'Retry-After': String(limit.retryAfterSec) },
        )
      }
    }

    const parsed = parseAndValidatePresignUpload(event?.body, Boolean(event?.isBase64Encoded))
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

    const { contentType, fileSizeBytes } = parsed.value
    const imageKey = keyFn(contentType)

    try {
      const uploadUrl = await deps.repository.createPresignedUploadUrl({
        key: imageKey,
        contentType,
        contentLength: fileSizeBytes,
        expiresInSeconds,
      })

      // Never log the presigned URL or caller credentials.
      logger.info('photo_presign_issued', {
        requestId,
        contentType,
        fileSizeBytes,
        expiresInSeconds,
      })

      return jsonResponse(
        200,
        {
          uploadUrl,
          imageKey,
          method: 'PUT',
          headers: {
            'Content-Type': contentType,
          },
          expiresIn: expiresInSeconds,
          maxBytes: MAX_PHOTO_BYTES,
        },
        env,
      )
    } catch (error) {
      logger.error('photo_presign_failed', {
        requestId,
        errorName: error instanceof Error ? error.name : 'unknown_error',
      })
      return jsonResponse(
        500,
        {
          error: 'internal_error',
          message: 'Unable to prepare photo upload right now. Please try again.',
          requestId,
        },
        env,
      )
    }
  }
}

let defaultHandler: ((event: HttpApiEvent) => Promise<HttpApiResponse>) | null = null

export async function handler(event: HttpApiEvent): Promise<HttpApiResponse> {
  const bucketName = process.env.PHOTOS_BUCKET_NAME?.trim()
  if (!bucketName) {
    console.error('photo_presign_misconfigured', {
      requestId: event?.requestContext?.requestId,
      reason: 'missing_photos_bucket_name',
    })
    return jsonResponse(
      500,
      {
        error: 'internal_error',
        message: 'Unable to prepare photo upload right now. Please try again.',
        requestId: event?.requestContext?.requestId,
      },
      process.env,
    )
  }

  if (!defaultHandler) {
    defaultHandler = createPresignUploadHandler({
      repository: createS3PhotosPresignRepository(bucketName),
    })
  }

  return defaultHandler(event)
}
