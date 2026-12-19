import { randomBytes } from 'node:crypto'
import type { PresignUploadRequest, ValidationIssue } from '../types/index.ts'

export type AllowedPhotoContentType = 'image/jpeg' | 'image/png' | 'image/webp'

export const MAX_PHOTO_BYTES = 5 * 1024 * 1024 // 5 MiB
export const PRESIGN_EXPIRES_IN_SECONDS = 300 // 5 minutes
export const PENDING_UPLOAD_PREFIX = 'uploads/pending/'
export const PROCESSED_UPLOAD_PREFIX = 'uploads/processed/'
export const MAX_INPUT_IMAGE_DIMENSION = 10_000
export const MAX_INPUT_IMAGE_PIXELS = 40_000_000 // 40 MP anti-decompression-bomb limit
export const MAX_OUTPUT_IMAGE_DIMENSION = 1_600

const MAX_PRESIGN_BODY_BYTES = 4 * 1024

const CONTENT_TYPE_TO_EXT: Record<AllowedPhotoContentType, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
}

const EXT_TO_CONTENT_TYPE: Record<string, AllowedPhotoContentType> = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
}

// Strict match for server-generated keys only: 128-bit lowercase hex + allowed extension.
const PENDING_IMAGE_KEY_PATTERN = /^uploads\/pending\/[0-9a-f]{32}\.(jpg|png|webp)$/
const PROCESSED_IMAGE_KEY_PATTERN = /^uploads\/processed\/[0-9a-f]{32}\.(jpg|png|webp)$/

export type ParsePresignResult =
  | { ok: true; value: PresignUploadRequest }
  | {
      ok: false
      statusCode: 400 | 413
      error: 'invalid_json' | 'payload_too_large' | 'validation_failed'
      message: string
      details?: ValidationIssue[]
    }

export function isAllowedPhotoContentType(value: unknown): value is AllowedPhotoContentType {
  return typeof value === 'string' && value in CONTENT_TYPE_TO_EXT
}

export function normalizeContentType(value: string | undefined): string {
  if (!value) return ''
  return value.split(';', 1)[0].trim().toLowerCase()
}

export function generatePendingImageKey(contentType: AllowedPhotoContentType): string {
  const ext = CONTENT_TYPE_TO_EXT[contentType]
  const id = randomBytes(16).toString('hex')
  return `${PENDING_UPLOAD_PREFIX}${id}.${ext}`
}

export function isValidPendingImageKey(key: string): boolean {
  return PENDING_IMAGE_KEY_PATTERN.test(key)
}

export function isValidProcessedImageKey(key: string): boolean {
  return PROCESSED_IMAGE_KEY_PATTERN.test(key)
}

export function buildProcessedImageKey(
  pendingKey: string,
  outputContentType: AllowedPhotoContentType,
): string | null {
  if (!isValidPendingImageKey(pendingKey)) return null
  const filePart = pendingKey.slice(PENDING_UPLOAD_PREFIX.length)
  const hexId = filePart.slice(0, 32)
  const ext = CONTENT_TYPE_TO_EXT[outputContentType]
  return `${PROCESSED_UPLOAD_PREFIX}${hexId}.${ext}`
}

export function getExpectedContentTypeForKey(key: string): AllowedPhotoContentType | null {
  if (!isValidPendingImageKey(key)) return null
  const ext = key.slice(key.lastIndexOf('.') + 1)
  return EXT_TO_CONTENT_TYPE[ext] ?? null
}

/**
 * Lightweight binary file-signature (magic bytes) check against the first 12+ bytes.
 * Detects spoofed Content-Type or renamed non-image files without decoding full images.
 */
export function hasValidImageSignature(
  headerBytes: Uint8Array,
  expectedType: AllowedPhotoContentType,
): boolean {
  if (expectedType === 'image/jpeg') {
    return (
      headerBytes.length >= 3 &&
      headerBytes[0] === 0xff &&
      headerBytes[1] === 0xd8 &&
      headerBytes[2] === 0xff
    )
  }

  if (expectedType === 'image/png') {
    return (
      headerBytes.length >= 8 &&
      headerBytes[0] === 0x89 &&
      headerBytes[1] === 0x50 &&
      headerBytes[2] === 0x4e &&
      headerBytes[3] === 0x47 &&
      headerBytes[4] === 0x0d &&
      headerBytes[5] === 0x0a &&
      headerBytes[6] === 0x1a &&
      headerBytes[7] === 0x0a
    )
  }

  if (expectedType === 'image/webp') {
    return (
      headerBytes.length >= 12 &&
      headerBytes[0] === 0x52 && // R
      headerBytes[1] === 0x49 && // I
      headerBytes[2] === 0x46 && // F
      headerBytes[3] === 0x46 && // F
      headerBytes[8] === 0x57 && // W
      headerBytes[9] === 0x45 && // E
      headerBytes[10] === 0x42 && // B
      headerBytes[11] === 0x50 // P
    )
  }

  return false
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Strictly validates `POST /uploads/presign` requests.
 * Client-supplied object keys, filenames, bucket names, prefixes, and expiry
 * overrides are intentionally ignored.
 */
export function parseAndValidatePresignUpload(
  rawBody: string | undefined,
  isBase64Encoded: boolean = false,
): ParsePresignResult {
  if (!rawBody || rawBody.trim().length === 0) {
    return {
      ok: false,
      statusCode: 400,
      error: 'invalid_json',
      message: 'Request body is required and must be valid JSON.',
    }
  }

  if (Buffer.byteLength(rawBody, 'utf8') > MAX_PRESIGN_BODY_BYTES * 2) {
    return {
      ok: false,
      statusCode: 413,
      error: 'payload_too_large',
      message: `Request body must not exceed ${MAX_PRESIGN_BODY_BYTES} bytes.`,
    }
  }

  const text = isBase64Encoded
    ? Buffer.from(rawBody, 'base64').toString('utf8')
    : rawBody

  if (Buffer.byteLength(text, 'utf8') > MAX_PRESIGN_BODY_BYTES) {
    return {
      ok: false,
      statusCode: 413,
      error: 'payload_too_large',
      message: `Request body must not exceed ${MAX_PRESIGN_BODY_BYTES} bytes.`,
    }
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return {
      ok: false,
      statusCode: 400,
      error: 'invalid_json',
      message: 'Request body must be valid JSON.',
    }
  }

  if (!isPlainObject(parsed)) {
    return {
      ok: false,
      statusCode: 400,
      error: 'invalid_json',
      message: 'Request body must be a JSON object.',
    }
  }

  const issues: ValidationIssue[] = []

  const normalizedType =
    typeof parsed.contentType === 'string' ? normalizeContentType(parsed.contentType) : ''
  if (!isAllowedPhotoContentType(normalizedType)) {
    issues.push({
      field: 'contentType',
      message: 'contentType must be one of: image/jpeg, image/png, image/webp.',
    })
  }

  const fileSizeBytes = parsed.fileSizeBytes
  if (
    typeof fileSizeBytes !== 'number' ||
    !Number.isInteger(fileSizeBytes) ||
    fileSizeBytes < 1 ||
    fileSizeBytes > MAX_PHOTO_BYTES
  ) {
    issues.push({
      field: 'fileSizeBytes',
      message: `fileSizeBytes must be an integer between 1 and ${MAX_PHOTO_BYTES}.`,
    })
  }

  if (issues.length > 0 || !isAllowedPhotoContentType(normalizedType) || typeof fileSizeBytes !== 'number') {
    return {
      ok: false,
      statusCode: 400,
      error: 'validation_failed',
      message: 'One or more upload fields are missing or invalid.',
      details: issues,
    }
  }

  return {
    ok: true,
    value: {
      contentType: normalizedType,
      fileSizeBytes,
    },
  }
}
