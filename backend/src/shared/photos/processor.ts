import sharp from 'sharp'
import type { ImageProcessingErrorCode } from '../types/index.ts'
import {
  MAX_INPUT_IMAGE_DIMENSION,
  MAX_INPUT_IMAGE_PIXELS,
  MAX_OUTPUT_IMAGE_DIMENSION,
  MAX_PHOTO_BYTES,
  type AllowedPhotoContentType,
} from './policy.ts'

export type SanitizePhotoResult =
  | {
      ok: true
      outputBytes: Buffer
      contentType: AllowedPhotoContentType
      width: number
      height: number
    }
  | {
      ok: false
      errorCode: ImageProcessingErrorCode
    }

const SHARP_FORMAT_TO_CONTENT_TYPE: Record<string, AllowedPhotoContentType> = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
}

/**
 * Decodes, validates, resizes, re-encodes, and strips all EXIF/GPS/XMP/IPTC
 * metadata from an untrusted animal photograph using Sharp (libvips).
 *
 * Security notes:
 * - Rejects files > 5 MiB, > 40 MP, or with width/height > 10,000 px.
 * - Rejects non-JPEG/PNG/WebP formats, animated/multi-page files, and corrupt streams.
 * - Sharp omits all metadata by default when `.withMetadata()` is not called.
 */
export async function sanitizeAnimalPhoto(inputBytes: Uint8Array): Promise<SanitizePhotoResult> {
  if (inputBytes.byteLength < 1 || inputBytes.byteLength > MAX_PHOTO_BYTES) {
    return { ok: false, errorCode: inputBytes.byteLength > MAX_PHOTO_BYTES ? 'too_large' : 'invalid_image' }
  }

  try {
    const buffer = Buffer.from(inputBytes)
    const instance = sharp(buffer, {
      limitInputPixels: MAX_INPUT_IMAGE_PIXELS,
      sequentialRead: true,
      failOn: 'error',
      pages: 1,
    })

    const metadata = await instance.metadata()
    const contentType = metadata.format ? SHARP_FORMAT_TO_CONTENT_TYPE[metadata.format] : undefined
    if (!contentType) {
      return { ok: false, errorCode: 'unsupported_format' }
    }

    const width = metadata.width ?? 0
    const height = metadata.height ?? 0
    if (width < 1 || height < 1) {
      return { ok: false, errorCode: 'invalid_image' }
    }
    if (
      width > MAX_INPUT_IMAGE_DIMENSION ||
      height > MAX_INPUT_IMAGE_DIMENSION ||
      width * height > MAX_INPUT_IMAGE_PIXELS
    ) {
      return { ok: false, errorCode: 'excessive_dimensions' }
    }

    // Apply orientation before metadata is stripped so portrait photos stay upright.
    const pipeline = sharp(buffer, {
      limitInputPixels: MAX_INPUT_IMAGE_PIXELS,
      sequentialRead: true,
      failOn: 'error',
      pages: 1,
    })
      .rotate()
      .resize({
        width: MAX_OUTPUT_IMAGE_DIMENSION,
        height: MAX_OUTPUT_IMAGE_DIMENSION,
        fit: 'inside',
        withoutEnlargement: true,
      })

    if (contentType === 'image/jpeg') {
      pipeline.jpeg({ quality: 82, mozjpeg: true })
    } else if (contentType === 'image/png') {
      pipeline.png({ compressionLevel: 9 })
    } else {
      pipeline.webp({ quality: 82 })
    }

    const { data, info } = await pipeline.toBuffer({ resolveWithObject: true })
    return {
      ok: true,
      outputBytes: data,
      contentType,
      width: info.width,
      height: info.height,
    }
  } catch (error) {
    const message = error instanceof Error ? error.message.toLowerCase() : ''
    if (message.includes('pixel limit') || message.includes('exceeds')) {
      return { ok: false, errorCode: 'excessive_dimensions' }
    }
    if (message.includes('unsupported image format')) {
      return { ok: false, errorCode: 'unsupported_format' }
    }
    return { ok: false, errorCode: 'invalid_image' }
  }
}
