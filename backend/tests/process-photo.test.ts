import assert from 'node:assert/strict'
import test from 'node:test'
import sharp from 'sharp'
import { createProcessPhotoHandler } from '../src/functions/process-photo/app.ts'
import { createTrackReportHandler } from '../src/functions/track-report/app.ts'
import {
  MAX_OUTPUT_IMAGE_DIMENSION,
  MAX_PHOTO_BYTES,
} from '../src/shared/photos/policy.ts'
import { sanitizeAnimalPhoto } from '../src/shared/photos/processor.ts'
import { generateTrackingToken, hashTrackingToken } from '../src/shared/reports/tracking.ts'
import type { ReportPhotoState } from '../src/shared/storage/photoProcessingRepository.ts'
import type { HttpApiEvent, RescueReportRecord } from '../src/shared/types/index.ts'

const CASE_ID = 'WP-9F4K2M7Q8A'
const PENDING_JPG = 'uploads/pending/0123456789abcdef0123456789abcdef.jpg'
const PROCESSED_JPG = 'uploads/processed/0123456789abcdef0123456789abcdef.jpg'

async function makeTestImage(
  format: 'jpeg' | 'png' | 'webp',
  width = 200,
  height = 120,
  withExif = false,
): Promise<Buffer> {
  const base = sharp({
    create: {
      width,
      height,
      channels: 3,
      background: { r: 31, g: 59, b: 50 },
    },
  })
  if (withExif) {
    base.withMetadata({
      exif: {
        IFD0: {
          Artist: 'Private Photographer Name',
          ImageDescription: 'GPS test 28.5931N 77.2194E',
        },
      },
    })
  }
  if (format === 'jpeg') return base.jpeg({ quality: 90 }).toBuffer()
  if (format === 'png') return base.png().toBuffer()
  return base.webp({ quality: 90 }).toBuffer()
}

test('sanitizes valid JPEG, PNG, and WebP, resizes large images without distortion, and strips EXIF/GPS metadata', async () => {
  // JPEG with EXIF/GPS metadata -> stripped cleanly
  const jpgWithExif = await makeTestImage('jpeg', 2400, 1200, true)
  const beforeMeta = await sharp(jpgWithExif).metadata()
  assert.ok(beforeMeta.exif && beforeMeta.exif.length > 0, 'fixture should contain EXIF')

  const jpgRes = await sanitizeAnimalPhoto(jpgWithExif)
  assert.equal(jpgRes.ok, true)
  if (!jpgRes.ok) return
  assert.equal(jpgRes.contentType, 'image/jpeg')
  assert.ok(jpgRes.width <= MAX_OUTPUT_IMAGE_DIMENSION)
  assert.ok(jpgRes.height <= MAX_OUTPUT_IMAGE_DIMENSION)
  // Aspect ratio 2:1 preserved (1600x800).
  assert.equal(jpgRes.width, 1600)
  assert.equal(jpgRes.height, 800)

  const afterMeta = await sharp(jpgRes.outputBytes).metadata()
  assert.equal(afterMeta.exif, undefined, 'EXIF/GPS metadata must be stripped')
  assert.equal(afterMeta.icc, undefined, 'ICC metadata must be stripped')
  assert.equal(afterMeta.xmp, undefined, 'XMP metadata must be stripped')

  // PNG
  const pngRes = await sanitizeAnimalPhoto(await makeTestImage('png', 120, 90))
  assert.equal(pngRes.ok, true)
  if (pngRes.ok) {
    assert.equal(pngRes.contentType, 'image/png')
    assert.equal(pngRes.width, 120)
    assert.equal(pngRes.height, 90)
  }

  // WebP
  const webpRes = await sanitizeAnimalPhoto(await makeTestImage('webp', 150, 150))
  assert.equal(webpRes.ok, true)
  if (webpRes.ok) {
    assert.equal(webpRes.contentType, 'image/webp')
  }
})

test('rejects malformed, unsupported, oversized, and excessive-dimension images', async () => {
  // Malformed bytes
  const corrupt = await sanitizeAnimalPhoto(Buffer.from('not-an-image-at-all'))
  assert.equal(corrupt.ok, false)

  // Spoofed JPEG header followed by garbage
  const spoofed = await sanitizeAnimalPhoto(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x01, 0x02]))
  assert.equal(spoofed.ok, false)

  // Oversized buffer (> 5 MiB)
  const oversized = await sanitizeAnimalPhoto(Buffer.alloc(MAX_PHOTO_BYTES + 1, 0x41))
  assert.deepEqual(oversized, { ok: false, errorCode: 'too_large' })

  // Excessive dimensions (> 10,000 px wide)
  const hugeDim = await makeTestImage('png', 10_001, 2)
  const dimRes = await sanitizeAnimalPhoto(hugeDim)
  assert.deepEqual(dimRes, { ok: false, errorCode: 'excessive_dimensions' })

  // Unsupported format (SVG)
  const svg = await sanitizeAnimalPhoto(
    Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>'),
  )
  assert.equal(svg.ok, false)
})

test('process-photo promotes sanitised image, handles duplicates idempotently, and marks failures safely', async () => {
  const validJpg = await makeTestImage('jpeg', 320, 240, true)
  const s3Objects = new Map<string, Uint8Array>([[PENDING_JPG, validJpg]])
  let state: ReportPhotoState = {
    caseId: CASE_ID,
    imageKey: PENDING_JPG,
    imageProcessingStatus: 'pending',
  }
  const markedFailed: string[] = []

  const app = createProcessPhotoHandler({
    s3Repository: {
      async getPendingObjectBytes(key) {
        return s3Objects.get(key) ?? null
      },
      async putProcessedObject(input) {
        s3Objects.set(input.key, input.body)
      },
      async deletePendingObject(key) {
        s3Objects.delete(key)
      },
    },
    reportsRepository: {
      async getReportPhotoState() {
        return state
      },
      async markPhotoReady(input) {
        if (state.imageProcessingStatus === 'ready') return false
        state = {
          ...state,
          processedImageKey: input.processedImageKey,
          imageProcessingStatus: 'ready',
        }
        return true
      },
      async markPhotoFailed(input) {
        markedFailed.push(input.errorCode)
        state = {
          ...state,
          processedImageKey: undefined,
          imageProcessingStatus: 'failed',
        }
        return true
      },
    },
    now: () => new Date('2026-12-19T12:00:00.000Z'),
    logger: { info: () => {}, error: () => {} },
  })

  // First invocation succeeds -> writes processed object & deletes pending original.
  const first = await app({ caseId: CASE_ID, sourceKey: PENDING_JPG })
  assert.deepEqual(first, { status: 'ready', processedImageKey: PROCESSED_JPG })
  assert.equal(s3Objects.has(PROCESSED_JPG), true)
  assert.equal(s3Objects.has(PENDING_JPG), false)
  assert.equal(state.imageProcessingStatus, 'ready')

  // Duplicate invocation is a safe idempotent no-op.
  const dup = await app({ caseId: CASE_ID, sourceKey: PENDING_JPG })
  assert.deepEqual(dup, {
    status: 'skipped',
    reason: 'already_ready',
    processedImageKey: PROCESSED_JPG,
  })

  // Missing source object marks failed (never ready).
  state = { caseId: CASE_ID, imageKey: PENDING_JPG, imageProcessingStatus: 'pending' }
  const missing = await app({ caseId: CASE_ID, sourceKey: PENDING_JPG })
  assert.deepEqual(missing, { status: 'failed', reason: 'source_not_found' })
  assert.equal(state.imageProcessingStatus, 'failed')
  assert.equal(state.processedImageKey, undefined)

  // Malformed image marks failed and deletes untrusted pending upload.
  s3Objects.set(PENDING_JPG, Buffer.from('corrupt-bytes'))
  state = { caseId: CASE_ID, imageKey: PENDING_JPG, imageProcessingStatus: 'pending' }
  const bad = await app({ caseId: CASE_ID, sourceKey: PENDING_JPG })
  assert.equal(bad.status, 'failed')
  assert.equal(s3Objects.has(PENDING_JPG), false)
  assert.equal(state.imageProcessingStatus, 'failed')
  assert.equal(markedFailed.length, 2)
})

test('public tracking never exposes pending or processed photo keys or processing metadata', async () => {
  const token = generateTrackingToken()
  const record: RescueReportRecord = {
    caseId: CASE_ID,
    trackingTokenHash: hashTrackingToken(token),
    createdAt: '2026-12-19T11:00:00.000Z',
    updatedAt: '2026-12-19T12:00:00.000Z',
    neighbourhood: 'North Park',
    locationLabel: 'Private spot',
    coordinates: { lat: 28.59, lng: 77.21 },
    species: 'dog',
    speciesConfirmedByHuman: true,
    conditions: ['wet_coat'],
    notes: 'Private note',
    imageKey: PENDING_JPG,
    processedImageKey: PROCESSED_JPG,
    imageProcessingStatus: 'ready',
    urgency: { score: 45, level: 'moderate', factors: [] },
    urgencyKey: '045#2026-12-19T11:00:00.000Z',
    status: 'submitted',
    statusHistory: [{ status: 'submitted', at: '2026-12-19T11:00:00.000Z' }],
    internalNotes: [],
  }

  const app = createTrackReportHandler({
    repository: {
      async getReportByCaseId() {
        return record
      },
    },
    env: {},
    logger: { info: () => {}, error: () => {} },
  })

  const event: HttpApiEvent = {
    version: '2.0',
    routeKey: 'GET /track/{caseId}',
    rawPath: `/track/${CASE_ID}`,
    rawQueryString: '',
    headers: { 'x-tracking-token': token },
    pathParameters: { caseId: CASE_ID },
    requestContext: {
      accountId: '000000000000',
      apiId: 'local',
      domainName: 'example.com',
      domainPrefix: 'example',
      http: {
        method: 'GET',
        path: `/track/${CASE_ID}`,
        protocol: 'HTTP/1.1',
        sourceIp: '127.0.0.1',
        userAgent: 'test',
      },
      requestId: 'req-track-photo-1',
      routeKey: 'GET /track/{caseId}',
      stage: '$default',
      time: '19/Dec/2026:12:00:00 +0000',
      timeEpoch: 1797681600000,
    },
    isBase64Encoded: false,
  }

  const resp = await app(event)
  assert.equal(resp.statusCode, 200)
  for (const secret of [
    'imageKey',
    'processedImageKey',
    'imageProcessingStatus',
    'photoPresignedUrl',
    'uploads/pending',
    'uploads/processed',
  ]) {
    assert.equal(resp.body.includes(secret), false, `public tracking must not leak ${secret}`)
  }
})
