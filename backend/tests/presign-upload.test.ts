import assert from 'node:assert/strict'
import test from 'node:test'
import {
  createPresignUploadHandler,
  handler as defaultHandler,
} from '../src/functions/presign-upload/app.ts'
import {
  generatePendingImageKey,
  getExpectedContentTypeForKey,
  hasValidImageSignature,
  isValidPendingImageKey,
  MAX_PHOTO_BYTES,
  PRESIGN_EXPIRES_IN_SECONDS,
} from '../src/shared/photos/policy.ts'
import type { PresignUploadParams } from '../src/shared/storage/photosRepository.ts'
import type { HttpApiEvent } from '../src/shared/types/index.ts'

function makeEvent(overrides?: Partial<HttpApiEvent>): HttpApiEvent {
  return {
    version: '2.0',
    routeKey: 'POST /uploads/presign',
    rawPath: '/uploads/presign',
    rawQueryString: '',
    headers: { 'content-type': 'application/json' },
    requestContext: {
      accountId: '000000000000',
      apiId: 'local-api',
      domainName: 'example.execute-api.ap-south-1.amazonaws.com',
      domainPrefix: 'example',
      http: {
        method: 'POST',
        path: '/uploads/presign',
        protocol: 'HTTP/1.1',
        sourceIp: '198.51.100.10',
        userAgent: 'unit-test/1.0',
      },
      requestId: 'req-presign-001',
      routeKey: 'POST /uploads/presign',
      stage: '$default',
      time: '19/Dec/2026:02:00:00 +0000',
      timeEpoch: 1797645600000,
    },
    isBase64Encoded: false,
    ...overrides,
  }
}

test('issues short-lived presigned PUT URL with unpredictable key and ignores client keys', async () => {
  const captured: PresignUploadParams[] = []
  const logs: Array<{ message: string; meta: Record<string, unknown> }> = []
  const fakeSignedUrl =
    'https://private-bucket.s3.ap-south-1.amazonaws.com/uploads/pending/x?X-Amz-Signature=secret'

  const app = createPresignUploadHandler({
    repository: {
      async createPresignedUploadUrl(params) {
        captured.push(params)
        return fakeSignedUrl
      },
    },
    env: { ALLOWED_ORIGIN: 'http://localhost:5173' },
    logger: {
      info: (message, meta) => logs.push({ message, meta }),
      error: (message, meta) => logs.push({ message, meta }),
    },
  })

  const response = await app(
    makeEvent({
      body: JSON.stringify({
        contentType: 'image/webp',
        fileSizeBytes: 512_000,
        // Untrusted fields that MUST be ignored:
        key: 'reports/hijacked.jpg',
        imageKey: 'reports/hijacked.jpg',
        bucket: 'other-bucket',
        expiresIn: 86_400,
      }),
    }),
  )

  assert.equal(response.statusCode, 200)
  assert.equal(response.headers['Access-Control-Allow-Origin'], 'http://localhost:5173')
  assert.equal(response.headers['Cache-Control'], 'no-store')
  assert.equal(response.headers['X-Content-Type-Options'], 'nosniff')

  const body = JSON.parse(response.body) as Record<string, unknown>
  assert.equal(body.uploadUrl, fakeSignedUrl)
  assert.equal(body.method, 'PUT')
  assert.deepEqual(body.headers, { 'Content-Type': 'image/webp' })
  assert.equal(body.expiresIn, PRESIGN_EXPIRES_IN_SECONDS)
  assert.equal(body.maxBytes, MAX_PHOTO_BYTES)
  assert.match(String(body.imageKey), /^uploads\/pending\/[0-9a-f]{32}\.webp$/)
  assert.equal(response.body.includes('hijacked'), false)
  assert.equal(response.body.includes('other-bucket'), false)

  assert.equal(captured.length, 1)
  assert.equal(captured[0].key, body.imageKey)
  assert.equal(captured[0].contentType, 'image/webp')
  assert.equal(captured[0].contentLength, 512_000)
  assert.equal(captured[0].expiresInSeconds, PRESIGN_EXPIRES_IN_SECONDS)

  // Presigned URL and signature must never appear in logs.
  assert.equal(logs.length, 1)
  assert.equal(JSON.stringify(logs).includes('X-Amz-Signature'), false)
  assert.equal(JSON.stringify(logs).includes(fakeSignedUrl), false)
})

test('allows public unauthenticated requests and applies per-IP rate limiting without logging raw IPs', async () => {
  let calls = 0
  let clockMs = 1_000_000
  const logs: Array<{ message: string; meta: Record<string, unknown> }> = []

  const app = createPresignUploadHandler({
    repository: {
      async createPresignedUploadUrl() {
        calls += 1
        return 'https://private-bucket.s3.example/uploads/pending/x'
      },
    },
    now: () => clockMs,
    rateLimitMaxRequests: 2,
    rateLimitWindowMs: 60_000,
    env: {},
    logger: {
      info: (message, meta) => logs.push({ message, meta }),
      error: (message, meta) => logs.push({ message, meta }),
    },
  })

  const body = JSON.stringify({ contentType: 'image/jpeg', fileSizeBytes: 1024 })
  assert.equal((await app(makeEvent({ body }))).statusCode, 200)
  assert.equal((await app(makeEvent({ body }))).statusCode, 200)

  const limited = await app(makeEvent({ body }))
  assert.equal(limited.statusCode, 429)
  assert.equal(limited.headers['Retry-After'], '60')
  assert.equal(JSON.parse(limited.body).error, 'rate_limited')
  assert.equal(calls, 2)

  // Different IP is unaffected.
  const otherIpResp = await app(
    makeEvent({
      body,
      requestContext: {
        ...makeEvent().requestContext,
        http: { ...makeEvent().requestContext.http, sourceIp: '203.0.113.5' },
      },
    }),
  )
  assert.equal(otherIpResp.statusCode, 200)

  // Window reset allows requests again.
  clockMs += 60_001
  assert.equal((await app(makeEvent({ body }))).statusCode, 200)
  assert.equal(JSON.stringify(logs).includes('198.51.100.10'), false)
})

test('rejects unsupported content types, oversized files, invalid JSON, and non-POST methods', async () => {
  let called = false
  const app = createPresignUploadHandler({
    repository: {
      async createPresignedUploadUrl() {
        called = true
        return 'https://should-not-happen.example'
      },
    },
    rateLimitMaxRequests: 50,
    env: {},
    logger: { info: () => {}, error: () => {} },
  })

  for (const badType of ['image/svg+xml', 'image/gif', 'text/html', 'application/pdf', '']) {
    const resp = await app(
      makeEvent({ body: JSON.stringify({ contentType: badType, fileSizeBytes: 1024 }) }),
    )
    assert.equal(resp.statusCode, 400, `expected 400 for ${badType}`)
  }

  for (const badSize of [0, -10, 12.5, MAX_PHOTO_BYTES + 1, '1024']) {
    const resp = await app(
      makeEvent({ body: JSON.stringify({ contentType: 'image/png', fileSizeBytes: badSize }) }),
    )
    assert.equal(resp.statusCode, 400, `expected 400 for size ${String(badSize)}`)
  }

  const badJson = await app(makeEvent({ body: '{oops' }))
  assert.equal(badJson.statusCode, 400)

  const huge = await app(makeEvent({ body: 'x'.repeat(10_000) }))
  assert.equal(huge.statusCode, 413)

  const getResp = await app(
    makeEvent({
      requestContext: {
        ...makeEvent().requestContext,
        http: { ...makeEvent().requestContext.http, method: 'GET' },
      },
    }),
  )
  assert.equal(getResp.statusCode, 405)
  assert.equal(called, false)
})

test('fails safely on S3 error, wildcard CORS, and missing PHOTOS_BUCKET_NAME', async () => {
  const errorLogs: Array<{ message: string; meta: Record<string, unknown> }> = []
  const app = createPresignUploadHandler({
    repository: {
      async createPresignedUploadUrl() {
        throw new Error('sensitive S3 detail 42')
      },
    },
    env: { ALLOWED_ORIGIN: '*' },
    logger: {
      info: () => {},
      error: (message, meta) => errorLogs.push({ message, meta }),
    },
  })

  const resp = await app(
    makeEvent({ body: JSON.stringify({ contentType: 'image/jpeg', fileSizeBytes: 2048 }) }),
  )
  assert.equal(resp.statusCode, 500)
  assert.equal(resp.headers['Access-Control-Allow-Origin'], undefined)
  assert.equal(resp.body.includes('sensitive S3 detail'), false)
  assert.equal(errorLogs.length, 1)
  assert.equal(JSON.stringify(errorLogs).includes('sensitive S3 detail'), false)

  const prevBucket = process.env.PHOTOS_BUCKET_NAME
  delete process.env.PHOTOS_BUCKET_NAME
  const origErr = console.error
  console.error = () => {}
  try {
    const misconfigResp = await defaultHandler(
      makeEvent({ body: JSON.stringify({ contentType: 'image/jpeg', fileSizeBytes: 2048 }) }),
    )
    assert.equal(misconfigResp.statusCode, 500)
  } finally {
    console.error = origErr
    if (prevBucket !== undefined) process.env.PHOTOS_BUCKET_NAME = prevBucket
  }
})

test('photo key generation and format checks stay strictly aligned', () => {
  const jpgKey = generatePendingImageKey('image/jpeg')
  const pngKey = generatePendingImageKey('image/png')
  const webpKey = generatePendingImageKey('image/webp')
  const secondJpg = generatePendingImageKey('image/jpeg')

  assert.notEqual(jpgKey, secondJpg)
  assert.equal(isValidPendingImageKey(jpgKey), true)
  assert.equal(isValidPendingImageKey(pngKey), true)
  assert.equal(isValidPendingImageKey(webpKey), true)
  assert.equal(getExpectedContentTypeForKey(jpgKey), 'image/jpeg')
  assert.equal(getExpectedContentTypeForKey(pngKey), 'image/png')
  assert.equal(getExpectedContentTypeForKey(webpKey), 'image/webp')

  assert.equal(isValidPendingImageKey('reports/0123456789abcdef0123456789abcdef.jpg'), false)
  assert.equal(isValidPendingImageKey('uploads/pending/custom-name.jpg'), false)
  assert.equal(isValidPendingImageKey('uploads/pending/0123456789abcdef0123456789abcdef.svg'), false)
  assert.equal(isValidPendingImageKey('uploads/pending/../reports/a.jpg'), false)

  // Magic-byte signature checks detect valid images vs spoofed non-image payloads.
  assert.equal(hasValidImageSignature(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), 'image/jpeg'), true)
  assert.equal(
    hasValidImageSignature(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), 'image/png'),
    true,
  )
  assert.equal(
    hasValidImageSignature(
      new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50]),
      'image/webp',
    ),
    true,
  )
  assert.equal(hasValidImageSignature(Buffer.from('<html>not a jpg</html>'), 'image/jpeg'), false)
  assert.equal(hasValidImageSignature(Buffer.from('<svg></svg>'), 'image/png'), false)
  assert.equal(hasValidImageSignature(new Uint8Array([0xff, 0xd8, 0xff]), 'image/webp'), false)
  assert.equal(hasValidImageSignature(new Uint8Array([0xff, 0xd8]), 'image/jpeg'), false)
})
