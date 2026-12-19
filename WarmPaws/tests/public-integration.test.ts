import assert from 'node:assert/strict'
import test from 'node:test'
import { createApiClient, sanitizeBaseUrl } from '../src/services/apiClient.ts'
import {
  createPublicApi,
  MAX_PHOTO_BYTES,
  validatePhotoFile,
  type CreateReportResponse,
  type PresignUploadResponse,
  type TrackReportResponse,
} from '../src/services/publicApi.ts'

const VALID_CASE_ID = 'WP-9F4K2M7Q8A'
const VALID_IMAGE_KEY = 'uploads/pending/0123456789abcdef0123456789abcdef.jpg'

function jsonRes(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function fakePhoto(type = 'image/jpeg', size = 2048): Blob {
  return new Blob([new Uint8Array(size)], { type })
}

test('sanitizeBaseUrl allows HTTPS and localhost only and strips trailing slashes', () => {
  assert.equal(sanitizeBaseUrl('https://api.example.com/'), 'https://api.example.com')
  assert.equal(sanitizeBaseUrl('http://localhost:3000///'), 'http://localhost:3000')
  assert.equal(sanitizeBaseUrl('http://127.0.0.1:4000'), 'http://127.0.0.1:4000')
  assert.equal(sanitizeBaseUrl('http://insecure.example.com'), '')
  assert.equal(sanitizeBaseUrl('https://api.example.com?x=1'), '')
  assert.equal(sanitizeBaseUrl(''), '')
  assert.equal(sanitizeBaseUrl('not-a-url'), '')
})

test('apiClient returns not_configured when baseUrl is missing and never falls back to mocks', async () => {
  let called = false
  const client = createApiClient({
    baseUrl: '',
    fetchImpl: async () => {
      called = true
      return jsonRes(200, {})
    },
  })

  assert.equal(client.isConfigured, false)
  const result = await client.request('/reports', { method: 'POST', body: {} })
  assert.equal(called, false)
  assert.equal(result.ok, false)
  if (!result.ok) {
    assert.equal(result.kind, 'not_configured')
  }
})

test('apiClient handles timeouts, HTTP validation errors, non-JSON responses, and invalid shapes', async () => {
  const timeoutClient = createApiClient({
    baseUrl: 'https://api.example.com',
    timeoutMs: 15,
    fetchImpl: async (_url, init) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('Aborted', 'AbortError'))
        })
      }),
  })
  const timeoutRes = await timeoutClient.request('/community/items')
  assert.equal(timeoutRes.ok, false)
  if (!timeoutRes.ok) assert.equal(timeoutRes.kind, 'timeout')

  const httpErrClient = createApiClient({
    baseUrl: 'https://api.example.com',
    fetchImpl: async () =>
      jsonRes(400, {
        error: 'validation_failed',
        message: 'Invalid fields',
        requestId: 'req-123',
        details: [{ field: 'neighbourhood', message: 'neighbourhood is required.' }],
      }),
  })
  const httpErr = await httpErrClient.request('/reports', { method: 'POST', body: {} })
  assert.equal(httpErr.ok, false)
  if (!httpErr.ok) {
    assert.equal(httpErr.kind, 'http_error')
    assert.equal(httpErr.status, 400)
    assert.equal(httpErr.errorCode, 'validation_failed')
    assert.equal(httpErr.requestId, 'req-123')
    assert.equal(httpErr.details?.[0]?.field, 'neighbourhood')
  }

  const nonJsonClient = createApiClient({
    baseUrl: 'https://api.example.com',
    fetchImpl: async () => new Response('<html>oops</html>', { status: 200 }),
  })
  const nonJson = await nonJsonClient.request('/health')
  assert.equal(nonJson.ok, false)
  if (!nonJson.ok) assert.equal(nonJson.kind, 'invalid_response')

  const badShapeClient = createApiClient({
    baseUrl: 'https://api.example.com',
    fetchImpl: async () => jsonRes(200, { unexpected: true }),
  })
  const badShape = await badShapeClient.request('/health', {
    validate: (raw): raw is { ok: boolean } =>
      typeof raw === 'object' && raw !== null && 'ok' in raw,
  })
  assert.equal(badShape.ok, false)
  if (!badShape.ok) assert.equal(badShape.kind, 'invalid_response')
})

test('validatePhotoFile enforces JPG/PNG/WebP and 5 MiB limit matching backend', () => {
  assert.equal(validatePhotoFile({ type: 'image/jpeg', size: 1024 }), null)
  assert.equal(validatePhotoFile({ type: 'image/png', size: MAX_PHOTO_BYTES }), null)
  assert.equal(validatePhotoFile({ type: 'image/webp', size: 512 }), null)
  assert.ok(validatePhotoFile({ type: 'image/gif', size: 1024 }))
  assert.ok(validatePhotoFile({ type: 'image/svg+xml', size: 1024 }))
  assert.ok(validatePhotoFile({ type: 'image/jpeg', size: 0 }))
  assert.ok(validatePhotoFile({ type: 'image/jpeg', size: MAX_PHOTO_BYTES + 1 }))
})

test('presign + S3 upload forwards only required headers and handles S3 errors', async () => {
  const presignPayload: PresignUploadResponse = {
    uploadUrl: 'https://private-bucket.s3.amazonaws.com/uploads/pending/abc?X-Amz-Signature=sig',
    imageKey: VALID_IMAGE_KEY,
    method: 'PUT',
    headers: { 'Content-Type': 'image/jpeg' },
    expiresIn: 300,
    maxBytes: MAX_PHOTO_BYTES,
  }

  let capturedUploadHeaders: Record<string, string> | undefined
  let capturedUploadUrl: string | undefined

  const api = createPublicApi(
    createApiClient({
      baseUrl: 'https://api.example.com',
      fetchImpl: async (url) => {
        assert.equal(String(url), 'https://api.example.com/uploads/presign')
        return jsonRes(200, presignPayload)
      },
    }),
    {
      uploadFetchImpl: async (url, init) => {
        capturedUploadUrl = String(url)
        capturedUploadHeaders = init?.headers as Record<string, string>
        assert.equal(init?.method, 'PUT')
        return new Response('', { status: 200 })
      },
    },
  )

  const presign = await api.presignPhotoUpload({
    contentType: 'image/jpeg',
    fileSizeBytes: 2048,
  })
  assert.equal(presign.ok, true)
  if (!presign.ok) return

  const uploaded = await api.uploadPhotoToPresignedUrl(presign.data, fakePhoto())
  assert.equal(uploaded.ok, true)
  assert.equal(capturedUploadUrl, presignPayload.uploadUrl)
  assert.deepEqual(capturedUploadHeaders, { 'Content-Type': 'image/jpeg' })
  assert.equal(capturedUploadHeaders?.Authorization, undefined)

  // S3 403 expired URL handling
  const failingApi = createPublicApi(
    createApiClient({ baseUrl: 'https://api.example.com', fetchImpl: async () => jsonRes(200, presignPayload) }),
    { uploadFetchImpl: async () => new Response('', { status: 403 }) },
  )
  const failedUpload = await failingApi.uploadPhotoToPresignedUrl(presignPayload, fakePhoto())
  assert.equal(failedUpload.ok, false)
  if (!failedUpload.ok) {
    assert.equal(failedUpload.status, 403)
    assert.equal(failedUpload.errorCode, 's3_upload_failed')
  }
})

test('submitReportWithPhoto uploads once, caches imageKey on transient failure, and clears on invalid key', async () => {
  let presignCalls = 0
  let s3Calls = 0
  let reportCalls = 0
  let lastReportBody: Record<string, unknown> | undefined

  const createdPayload: CreateReportResponse = {
    caseId: VALID_CASE_ID,
    trackingToken: 'secret-token-value-returned-once',
    status: 'submitted',
    urgencyLevel: 'high',
    species: 'dog',
    neighbourhood: 'Lodhi Colony',
    createdAt: '2026-12-19T12:00:00.000Z',
    message: 'Report received.',
  }

  let reportMode: 'transient_500' | 'reject_key' | 'ok' = 'transient_500'

  const api = createPublicApi(
    createApiClient({
      baseUrl: 'https://api.example.com',
      fetchImpl: async (url, init) => {
        if (String(url).endsWith('/uploads/presign')) {
          presignCalls += 1
          return jsonRes(200, {
            uploadUrl: 'https://bucket.s3.amazonaws.com/uploads/pending/key?sig=1',
            imageKey: VALID_IMAGE_KEY,
            method: 'PUT',
            headers: { 'Content-Type': 'image/jpeg' },
            expiresIn: 300,
            maxBytes: MAX_PHOTO_BYTES,
          })
        }
        reportCalls += 1
        lastReportBody = JSON.parse(String(init?.body)) as Record<string, unknown>
        if (reportMode === 'transient_500') {
          return jsonRes(500, { error: 'internal_error', message: 'Temporary failure' })
        }
        if (reportMode === 'reject_key') {
          return jsonRes(400, {
            error: 'validation_failed',
            message: 'Invalid imageKey',
            details: [{ field: 'imageKey', message: 'Photo expired' }],
          })
        }
        return jsonRes(201, createdPayload)
      },
    }),
    {
      uploadFetchImpl: async () => {
        s3Calls += 1
        return new Response('', { status: 200 })
      },
    },
  )

  const baseReport = {
    neighbourhood: 'Lodhi Colony',
    locationLabel: 'Near park gate',
    coordinates: { lat: 28.59, lng: 77.22 },
    species: 'dog' as const,
    speciesConfirmedByHuman: true,
    conditions: ['wet_coat' as const],
    notes: 'Shivering near wall',
    reporterEmail: 'helper@example.com',
    emailUpdatesOptIn: true,
  }

  // 1st attempt: photo upload succeeds, report fails 500 -> imageKey returned for reuse.
  const first = await api.submitReportWithPhoto({ report: baseReport, photo: fakePhoto() })
  assert.equal(first.ok, false)
  assert.equal(presignCalls, 1)
  assert.equal(s3Calls, 1)
  assert.equal(reportCalls, 1)
  assert.equal(lastReportBody?.imageKey, VALID_IMAGE_KEY)
  assert.equal(lastReportBody?.emailUpdatesOptIn, true)
  if (first.ok) return
  assert.equal(first.stage, 'report')
  assert.equal(first.uploadedImageKey, VALID_IMAGE_KEY)

  // 2nd attempt: reuses cached imageKey (no duplicate S3 upload) and succeeds.
  reportMode = 'ok'
  const second = await api.submitReportWithPhoto({
    report: baseReport,
    photo: fakePhoto(),
    existingImageKey: first.uploadedImageKey,
  })
  assert.equal(second.ok, true)
  assert.equal(presignCalls, 1)
  assert.equal(s3Calls, 1)
  if (second.ok) {
    assert.equal(second.data.caseId, VALID_CASE_ID)
    assert.equal(second.data.trackingToken, createdPayload.trackingToken)
  }

  // 3rd attempt: invalid imageKey clears cached uploadedImageKey so next retry re-uploads.
  reportMode = 'reject_key'
  const rejected = await api.submitReportWithPhoto({
    report: baseReport,
    photo: fakePhoto(),
    existingImageKey: VALID_IMAGE_KEY,
  })
  assert.equal(rejected.ok, false)
  if (!rejected.ok) assert.equal(rejected.uploadedImageKey, undefined)
})

test('trackReport sends token via x-tracking-token header only and never in the URL', async () => {
  const token = 'very-secret-token-abc123'
  const trackPayload: TrackReportResponse = {
    caseId: VALID_CASE_ID,
    species: 'cat',
    neighbourhood: 'Indiranagar',
    status: 'accepted',
    urgencyLevel: 'moderate',
    createdAt: '2026-12-19T08:00:00.000Z',
    updatedAt: '2026-12-19T09:00:00.000Z',
    statusHistory: [{ status: 'accepted', at: '2026-12-19T09:00:00.000Z', publicNote: 'Accepted' }],
    assignedShelterName: 'WarmPaws Shelter',
  }

  let capturedUrl = ''
  let capturedHeaders: Record<string, string> = {}

  const api = createPublicApi(
    createApiClient({
      baseUrl: 'https://api.example.com',
      fetchImpl: async (url, init) => {
        capturedUrl = String(url)
        capturedHeaders = init?.headers as Record<string, string>
        return jsonRes(200, trackPayload)
      },
    }),
  )

  const okRes = await api.trackReport(` ${VALID_CASE_ID.toLowerCase()} `, token)
  assert.equal(okRes.ok, true)
  assert.equal(capturedUrl, `https://api.example.com/track/${VALID_CASE_ID}`)
  assert.equal(capturedUrl.includes(token), false)
  assert.equal(capturedHeaders['x-tracking-token'], token)

  // Client-side format checks avoid unnecessary requests
  const badId = await api.trackReport('WP-123', token)
  assert.equal(badId.ok, false)
  if (!badId.ok) assert.equal(badId.errorCode, 'invalid_case_id')

  const missingToken = await api.trackReport(VALID_CASE_ID, '   ')
  assert.equal(missingToken.ok, false)
  if (!missingToken.ok) assert.equal(missingToken.errorCode, 'missing_token')

  // 401 unauthorized handling
  const unauthApi = createPublicApi(
    createApiClient({
      baseUrl: 'https://api.example.com',
      fetchImpl: async () => jsonRes(401, { error: 'unauthorized', message: 'Invalid credentials' }),
    }),
  )
  const unauth = await unauthApi.trackReport(VALID_CASE_ID, 'wrong-token')
  assert.equal(unauth.ok, false)
  if (!unauth.ok) assert.equal(unauth.status, 401)
})

test('community API queries approved items with filters and submits entries as pending', async () => {
  let capturedListUrl = ''
  const api = createPublicApi(
    createApiClient({
      baseUrl: 'https://api.example.com',
      fetchImpl: async (url, init) => {
        if (init?.method === 'POST') {
          return jsonRes(201, {
            itemId: 'com-0123456789abcdef',
            itemType: 'winter_hazard',
            moderationStatus: 'pending',
            createdAt: '2026-12-19T12:00:00.000Z',
            message: 'Submission received and queued for review.',
          })
        }
        capturedListUrl = String(url)
        return jsonRes(200, {
          items: [
            {
              itemId: 'com-aaaaaaaaaaaaaaaa',
              itemType: 'sighting',
              neighbourhood: 'Lodhi Colony',
              locationLabel: 'East gate',
              approximateCoordinates: { lat: 28.59, lng: 77.22 },
              species: 'dog',
              description: 'Resting quietly near dry shed.',
              createdAt: '2026-12-19T10:00:00.000Z',
              updatedAt: '2026-12-19T10:00:00.000Z',
            },
          ],
          nextCursor: 'cursor-2',
        })
      },
    }),
  )

  const listRes = await api.listCommunityItems({
    type: 'sighting',
    species: 'dog',
    area: 'Lodhi Colony',
    limit: 50,
    cursor: 'cursor-1',
  })
  assert.equal(listRes.ok, true)
  assert.equal(
    capturedListUrl,
    'https://api.example.com/community/items?type=sighting&species=dog&area=Lodhi+Colony&limit=50&cursor=cursor-1',
  )
  if (listRes.ok) {
    assert.equal(listRes.data.items.length, 1)
    assert.equal(listRes.data.nextCursor, 'cursor-2')
  }

  const submitRes = await api.submitCommunityItem({
    itemType: 'winter_hazard',
    neighbourhood: 'Lodhi Colony',
    locationLabel: 'Ring Road slip lane',
    coordinates: { lat: 28.5912, lng: 77.2234 },
    description: 'Dense fog crossing near bus bay.',
  })
  assert.equal(submitRes.ok, true)
  if (submitRes.ok) {
    assert.equal(submitRes.data.moderationStatus, 'pending')
  }
})
