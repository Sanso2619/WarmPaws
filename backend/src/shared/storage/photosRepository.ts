import type {
  GetObjectCommand as GetObjectCommandType,
  HeadObjectCommand as HeadObjectCommandType,
  PutObjectCommand as PutObjectCommandType,
  S3Client as S3ClientType,
} from '@aws-sdk/client-s3'
import {
  getExpectedContentTypeForKey,
  hasValidImageSignature,
  isValidProcessedImageKey,
  MAX_PHOTO_BYTES,
  normalizeContentType,
  type AllowedPhotoContentType,
} from '../photos/policy.ts'

export interface PresignUploadParams {
  key: string
  contentType: AllowedPhotoContentType
  contentLength: number
  expiresInSeconds: number
}

export interface PhotosPresignRepository {
  /** Generates a short-lived presigned S3 PUT URL locked to key, contentType, and contentLength. */
  createPresignedUploadUrl(params: PresignUploadParams): Promise<string>
}

export interface PhotosReadPresignRepository {
  /** Generates a short-lived presigned S3 GET URL for authorised shelter review only. */
  createPresignedReadUrl(key: string, expiresInSeconds: number): Promise<string>
}

export type PendingPhotoVerificationResult =
  | { ok: true }
  | { ok: false; reason: 'not_found' | 'invalid_type' | 'invalid_size' | 'invalid_signature' }

export interface PendingPhotosVerifier {
  /** Checks that a pending upload exists in private S3 and matches allowed type, size, and header signature. */
  verifyPendingPhoto(imageKey: string): Promise<PendingPhotoVerificationResult>
}

interface S3ClientBundle {
  s3Client: S3ClientType
  PutObjectCommand: typeof PutObjectCommandType
  HeadObjectCommand: typeof HeadObjectCommandType
  GetObjectCommand: typeof GetObjectCommandType
}

async function createS3ClientBundle(): Promise<S3ClientBundle> {
  const { S3Client, PutObjectCommand, HeadObjectCommand, GetObjectCommand } =
    await import('@aws-sdk/client-s3')
  const s3Client = new S3Client({})
  return { s3Client, PutObjectCommand, HeadObjectCommand, GetObjectCommand }
}

function isS3NotFoundError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false
  const candidate = error as {
    name?: unknown
    Code?: unknown
    $metadata?: { httpStatusCode?: unknown }
  }
  return (
    candidate.name === 'NotFound' ||
    candidate.name === 'NoSuchKey' ||
    candidate.Code === 'NotFound' ||
    candidate.Code === 'NoSuchKey' ||
    candidate.$metadata?.httpStatusCode === 404
  )
}

/**
 * Generates short-lived presigned PUT URLs targeting the private S3 bucket.
 * `@aws-sdk/client-s3` is loaded lazily and externalized because AWS Lambda
 * `nodejs22.x` provides it in the runtime; `@aws-sdk/s3-request-presigner`
 * is bundled with the function.
 */
export function createS3PhotosPresignRepository(bucketName: string): PhotosPresignRepository {
  let bundlePromise: Promise<{
    s3Client: S3ClientType
    PutObjectCommand: typeof PutObjectCommandType
    getSignedUrl: (
      client: S3ClientType,
      command: InstanceType<typeof PutObjectCommandType>,
      options: { expiresIn: number },
    ) => Promise<string>
  }> | null = null

  function getBundle() {
    if (!bundlePromise) {
      bundlePromise = (async () => {
        const [{ s3Client, PutObjectCommand }, { getSignedUrl }] = await Promise.all([
          createS3ClientBundle(),
          import('@aws-sdk/s3-request-presigner'),
        ])
        return { s3Client, PutObjectCommand, getSignedUrl }
      })()
    }
    return bundlePromise
  }

  return {
    async createPresignedUploadUrl(params: PresignUploadParams): Promise<string> {
      const { s3Client, PutObjectCommand, getSignedUrl } = await getBundle()
      const command = new PutObjectCommand({
        Bucket: bucketName,
        Key: params.key,
        ContentType: params.contentType,
        ContentLength: params.contentLength,
      })
      return getSignedUrl(s3Client, command, { expiresIn: params.expiresInSeconds })
    },
  }
}

/**
 * Verifies a referenced `uploads/pending/<id>.<ext>` object using `HeadObject`
 * before allowing a report submission to reference it.
 */
export function createS3PendingPhotosVerifier(bucketName: string): PendingPhotosVerifier {
  let clientPromise: Promise<S3ClientBundle> | null = null

  function getClient(): Promise<S3ClientBundle> {
    if (!clientPromise) {
      clientPromise = createS3ClientBundle()
    }
    return clientPromise
  }

  return {
    async verifyPendingPhoto(imageKey: string): Promise<PendingPhotoVerificationResult> {
      const expectedType = getExpectedContentTypeForKey(imageKey)
      if (!expectedType) {
        return { ok: false, reason: 'invalid_type' }
      }

      const { s3Client, HeadObjectCommand, GetObjectCommand } = await getClient()
      try {
        const head = await s3Client.send(
          new HeadObjectCommand({
            Bucket: bucketName,
            Key: imageKey,
          }),
        )

        const actualType = normalizeContentType(head.ContentType)
        if (actualType !== expectedType) {
          return { ok: false, reason: 'invalid_type' }
        }

        const size = head.ContentLength
        if (typeof size !== 'number' || !Number.isInteger(size) || size < 1 || size > MAX_PHOTO_BYTES) {
          return { ok: false, reason: 'invalid_size' }
        }

        // Read only the first 16 bytes to confirm the file signature matches the declared image type.
        const headerObj = await s3Client.send(
          new GetObjectCommand({
            Bucket: bucketName,
            Key: imageKey,
            Range: 'bytes=0-15',
          }),
        )
        const headerBytes = headerObj.Body
          ? await headerObj.Body.transformToByteArray()
          : new Uint8Array(0)
        if (!hasValidImageSignature(headerBytes, expectedType)) {
          return { ok: false, reason: 'invalid_signature' }
        }

        return { ok: true }
      } catch (error) {
        if (isS3NotFoundError(error)) {
          return { ok: false, reason: 'not_found' }
        }
        throw error
      }
    },
  }
}

/**
 * Generates short-lived presigned GET URLs for authorised shelter staff only.
 * Never returns permanent public URLs and restricts keys to WarmPaws prefixes.
 */
export function createS3PhotosReadPresignRepository(bucketName: string): PhotosReadPresignRepository {
  let bundlePromise: Promise<{
    s3Client: S3ClientType
    GetObjectCommand: typeof GetObjectCommandType
    getSignedUrl: (
      client: S3ClientType,
      command: InstanceType<typeof GetObjectCommandType>,
      options: { expiresIn: number },
    ) => Promise<string>
  }> | null = null

  function getBundle() {
    if (!bundlePromise) {
      bundlePromise = (async () => {
        const [{ s3Client, GetObjectCommand }, { getSignedUrl }] = await Promise.all([
          createS3ClientBundle(),
          import('@aws-sdk/s3-request-presigner'),
        ])
        return { s3Client, GetObjectCommand, getSignedUrl }
      })()
    }
    return bundlePromise
  }

  return {
    async createPresignedReadUrl(key: string, expiresInSeconds: number): Promise<string> {
      // Shelters may ONLY read sanitised images under `uploads/processed/`.
      if (!isValidProcessedImageKey(key)) {
        throw new Error('unsupported_photo_key_prefix')
      }
      const { s3Client, GetObjectCommand, getSignedUrl } = await getBundle()
      const command = new GetObjectCommand({
        Bucket: bucketName,
        Key: key,
      })
      return getSignedUrl(s3Client, command, { expiresIn: expiresInSeconds })
    },
  }
}
