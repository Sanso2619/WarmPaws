// Typed client and runtime validators for WarmPaws public API routes:
//   - POST /uploads/presign
//   - direct S3 PUT upload
//   - POST /reports
//   - GET  /track/{caseId} (via x-tracking-token header only)
//   - GET  /community/items
//   - POST /community/items
//
// Pure TypeScript with injectable ApiClient & fetch so unit tests run directly
// in Node without mocking Vite environment globals.

import {
  createApiClient,
  isPlainObject,
  sanitizeBaseUrl,
  type ApiClient,
  type ApiFailure,
  type ApiResult,
} from './apiClient.ts'
import type {
  AnimalCondition,
  Coordinates,
  ReportStatus,
  Species,
  UrgencyLevel,
} from './types.ts'

export type AllowedPhotoContentType = 'image/jpeg' | 'image/png' | 'image/webp'

export const ALLOWED_PHOTO_TYPES: readonly AllowedPhotoContentType[] = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const

export const MAX_PHOTO_BYTES = 5 * 1024 * 1024 // 5 MiB — matches backend policy
export const UPLOAD_TIMEOUT_MS = 30_000
export const CASE_ID_PATTERN = /^WP-[A-HJ-NP-Z2-9]{10}$/
const PENDING_KEY_PATTERN = /^uploads\/pending\/[0-9a-f]{32}\.(jpg|png|webp)$/

const VALID_SPECIES = new Set<Species>(['dog', 'cat', 'cow', 'bird', 'wildlife', 'other'])
const VALID_URGENCY = new Set<UrgencyLevel>(['critical', 'high', 'moderate', 'low'])
const VALID_STATUS = new Set<ReportStatus>([
  'submitted',
  'under_review',
  'accepted',
  'en_route',
  'rescued',
  'closed',
  'declined',
])

export type CommunityPublicItemType =
  | 'sighting'
  | 'winter_hazard'
  | 'feeding_station'
  | 'water_station'

const VALID_COMMUNITY_TYPES = new Set<CommunityPublicItemType>([
  'sighting',
  'winter_hazard',
  'feeding_station',
  'water_station',
])

export const COMMUNITY_TYPE_LABELS: Record<CommunityPublicItemType, string> = {
  sighting: 'Sighting',
  winter_hazard: 'Winter hazard',
  feeding_station: 'Feeding station',
  water_station: 'Water station',
}

export interface PresignUploadRequest {
  contentType: AllowedPhotoContentType
  fileSizeBytes: number
}

export interface PresignUploadResponse {
  uploadUrl: string
  imageKey: string
  method: 'PUT'
  headers: {
    'Content-Type': AllowedPhotoContentType
  }
  expiresIn: number
  maxBytes: number
}

export interface CreateReportRequest {
  neighbourhood: string
  locationLabel: string
  coordinates: Coordinates
  reporterLocation?: Coordinates
  species: Species
  speciesConfirmedByHuman: boolean
  conditions: AnimalCondition[]
  notes: string
  ambientTempC?: number
  windKph?: number
  imageKey?: string
  reporterContact?: string
  reporterEmail?: string
  emailUpdatesOptIn?: boolean
}

export interface CreateReportResponse {
  caseId: string
  trackingToken: string
  status: ReportStatus
  urgencyLevel: UrgencyLevel
  species: Species
  neighbourhood: string
  createdAt: string
  message: string
}

export interface TrackReportStatusEntry {
  status: ReportStatus
  at: string
  publicNote?: string
}

export interface TrackReportResponse {
  caseId: string
  species: Species
  neighbourhood: string
  status: ReportStatus
  urgencyLevel: UrgencyLevel
  createdAt: string
  updatedAt: string
  statusHistory: TrackReportStatusEntry[]
  assignedShelterName?: string
  outcomeSummary?: string
}

export interface PublicCommunityItemView {
  itemId: string
  itemType: CommunityPublicItemType
  neighbourhood: string
  locationLabel: string
  approximateCoordinates: Coordinates
  species?: Species
  description: string
  createdAt: string
  updatedAt: string
}

export interface CommunityItemListResponse {
  items: PublicCommunityItemView[]
  nextCursor?: string
}

export interface ListCommunityItemsParams {
  type?: CommunityPublicItemType
  species?: Species
  area?: string
  limit?: number
  cursor?: string
}

export interface CreateCommunityItemRequest {
  itemType: CommunityPublicItemType
  neighbourhood: string
  locationLabel: string
  coordinates: Coordinates
  species?: Species
  description: string
}

export interface CreateCommunityItemResponse {
  itemId: string
  itemType: CommunityPublicItemType
  moderationStatus: 'pending'
  createdAt: string
  message: string
}

export function isAllowedPhotoContentType(value: string): value is AllowedPhotoContentType {
  return (ALLOWED_PHOTO_TYPES as readonly string[]).includes(value)
}

export function isValidCaseId(caseId: string): boolean {
  return CASE_ID_PATTERN.test(caseId.trim().toUpperCase())
}

export function validatePhotoFile(file: { type: string; size: number }): string | null {
  if (!isAllowedPhotoContentType(file.type)) {
    return 'Unsupported format. Please select a JPG, PNG, or WebP photograph.'
  }
  if (!Number.isInteger(file.size) || file.size < 1) {
    return 'The selected photograph appears to be empty.'
  }
  if (file.size > MAX_PHOTO_BYTES) {
    return 'That file is larger than 5 MB. Please choose a smaller photograph.'
  }
  return null
}

function isAllowedUploadUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl)
    if (parsed.protocol === 'https:') return true
    return (
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    )
  } catch {
    return false
  }
}

function isCoordinates(raw: unknown): raw is Coordinates {
  return (
    isPlainObject(raw) &&
    typeof raw.lat === 'number' &&
    Number.isFinite(raw.lat) &&
    raw.lat >= -90 &&
    raw.lat <= 90 &&
    typeof raw.lng === 'number' &&
    Number.isFinite(raw.lng) &&
    raw.lng >= -180 &&
    raw.lng <= 180
  )
}

export function isPresignUploadResponse(raw: unknown): raw is PresignUploadResponse {
  if (!isPlainObject(raw)) return false
  if (typeof raw.uploadUrl !== 'string' || !isAllowedUploadUrl(raw.uploadUrl)) return false
  if (typeof raw.imageKey !== 'string' || !PENDING_KEY_PATTERN.test(raw.imageKey)) return false
  if (raw.method !== 'PUT') return false
  if (!isPlainObject(raw.headers)) return false
  const contentType = raw.headers['Content-Type']
  if (typeof contentType !== 'string' || !isAllowedPhotoContentType(contentType)) return false
  if (typeof raw.expiresIn !== 'number' || !Number.isFinite(raw.expiresIn) || raw.expiresIn <= 0) {
    return false
  }
  if (typeof raw.maxBytes !== 'number' || !Number.isFinite(raw.maxBytes) || raw.maxBytes <= 0) {
    return false
  }
  return true
}

export function isCreateReportResponse(raw: unknown): raw is CreateReportResponse {
  if (!isPlainObject(raw)) return false
  return (
    typeof raw.caseId === 'string' &&
    CASE_ID_PATTERN.test(raw.caseId) &&
    typeof raw.trackingToken === 'string' &&
    raw.trackingToken.trim().length > 0 &&
    typeof raw.status === 'string' &&
    VALID_STATUS.has(raw.status as ReportStatus) &&
    typeof raw.urgencyLevel === 'string' &&
    VALID_URGENCY.has(raw.urgencyLevel as UrgencyLevel) &&
    typeof raw.species === 'string' &&
    VALID_SPECIES.has(raw.species as Species) &&
    typeof raw.neighbourhood === 'string' &&
    typeof raw.createdAt === 'string' &&
    typeof raw.message === 'string'
  )
}

export function isTrackReportResponse(raw: unknown): raw is TrackReportResponse {
  if (!isPlainObject(raw)) return false
  if (
    typeof raw.caseId !== 'string' ||
    typeof raw.species !== 'string' ||
    !VALID_SPECIES.has(raw.species as Species) ||
    typeof raw.neighbourhood !== 'string' ||
    typeof raw.status !== 'string' ||
    !VALID_STATUS.has(raw.status as ReportStatus) ||
    typeof raw.urgencyLevel !== 'string' ||
    !VALID_URGENCY.has(raw.urgencyLevel as UrgencyLevel) ||
    typeof raw.createdAt !== 'string' ||
    typeof raw.updatedAt !== 'string' ||
    !Array.isArray(raw.statusHistory)
  ) {
    return false
  }
  for (const entry of raw.statusHistory) {
    if (
      !isPlainObject(entry) ||
      typeof entry.status !== 'string' ||
      !VALID_STATUS.has(entry.status as ReportStatus) ||
      typeof entry.at !== 'string'
    ) {
      return false
    }
    if (entry.publicNote !== undefined && typeof entry.publicNote !== 'string') {
      return false
    }
  }
  if (raw.assignedShelterName !== undefined && typeof raw.assignedShelterName !== 'string') {
    return false
  }
  if (raw.outcomeSummary !== undefined && typeof raw.outcomeSummary !== 'string') {
    return false
  }
  return true
}

function isPublicCommunityItem(raw: unknown): raw is PublicCommunityItemView {
  if (!isPlainObject(raw)) return false
  if (
    typeof raw.itemId !== 'string' ||
    typeof raw.itemType !== 'string' ||
    !VALID_COMMUNITY_TYPES.has(raw.itemType as CommunityPublicItemType) ||
    typeof raw.neighbourhood !== 'string' ||
    typeof raw.locationLabel !== 'string' ||
    !isCoordinates(raw.approximateCoordinates) ||
    typeof raw.description !== 'string' ||
    typeof raw.createdAt !== 'string' ||
    typeof raw.updatedAt !== 'string'
  ) {
    return false
  }
  if (
    raw.species !== undefined &&
    (typeof raw.species !== 'string' || !VALID_SPECIES.has(raw.species as Species))
  ) {
    return false
  }
  return true
}

export function isCommunityItemListResponse(raw: unknown): raw is CommunityItemListResponse {
  if (!isPlainObject(raw) || !Array.isArray(raw.items)) return false
  if (!raw.items.every(isPublicCommunityItem)) return false
  if (raw.nextCursor !== undefined && typeof raw.nextCursor !== 'string') return false
  return true
}

export function isCreateCommunityItemResponse(raw: unknown): raw is CreateCommunityItemResponse {
  if (!isPlainObject(raw)) return false
  return (
    typeof raw.itemId === 'string' &&
    typeof raw.itemType === 'string' &&
    VALID_COMMUNITY_TYPES.has(raw.itemType as CommunityPublicItemType) &&
    raw.moderationStatus === 'pending' &&
    typeof raw.createdAt === 'string' &&
    typeof raw.message === 'string'
  )
}

export function formatPublicApiError(failure: ApiFailure): string {
  if (failure.details && failure.details.length > 0) {
    return failure.details.map((d) => d.message).join(' ')
  }
  return failure.message
}

export interface UploadablePhoto {
  readonly type: string
  readonly size: number
}

export interface PublicApi {
  readonly isConfigured: boolean
  presignPhotoUpload(input: PresignUploadRequest): Promise<ApiResult<PresignUploadResponse>>
  uploadPhotoToPresignedUrl(
    presign: PresignUploadResponse,
    file: BodyInit & UploadablePhoto,
  ): Promise<ApiResult<{ imageKey: string }>>
  submitReport(input: CreateReportRequest): Promise<ApiResult<CreateReportResponse>>
  submitReportWithPhoto(input: {
    report: Omit<CreateReportRequest, 'imageKey'>
    photo?: (BodyInit & UploadablePhoto) | null
    existingImageKey?: string | null
    onStage?: (stage: 'uploading_photo' | 'submitting_report') => void
  }): Promise<
    | { ok: true; data: CreateReportResponse; imageKey?: string }
    | { ok: false; failure: ApiFailure; uploadedImageKey?: string; stage: 'photo' | 'report' }
  >
  trackReport(
    caseId: string,
    trackingToken: string,
    signal?: AbortSignal,
  ): Promise<ApiResult<TrackReportResponse>>
  listCommunityItems(
    params?: ListCommunityItemsParams,
    signal?: AbortSignal,
  ): Promise<ApiResult<CommunityItemListResponse>>
  submitCommunityItem(
    input: CreateCommunityItemRequest,
  ): Promise<ApiResult<CreateCommunityItemResponse>>
}

export function createPublicApi(
  client: ApiClient,
  options?: { uploadFetchImpl?: typeof fetch; uploadTimeoutMs?: number },
): PublicApi {
  const uploadFetch = options?.uploadFetchImpl ?? ((input, init) => fetch(input, init))
  const uploadTimeoutMs = options?.uploadTimeoutMs ?? UPLOAD_TIMEOUT_MS

  async function presignPhotoUpload(
    input: PresignUploadRequest,
  ): Promise<ApiResult<PresignUploadResponse>> {
    const fileError = validatePhotoFile({
      type: input.contentType,
      size: input.fileSizeBytes,
    })
    if (fileError) {
      return {
        ok: false,
        kind: 'http_error',
        status: 400,
        errorCode: 'invalid_photo',
        message: fileError,
      }
    }

    return client.request<PresignUploadResponse>('/uploads/presign', {
      method: 'POST',
      body: {
        contentType: input.contentType,
        fileSizeBytes: input.fileSizeBytes,
      },
      validate: isPresignUploadResponse,
    })
  }

  async function uploadPhotoToPresignedUrl(
    presign: PresignUploadResponse,
    file: BodyInit & UploadablePhoto,
  ): Promise<ApiResult<{ imageKey: string }>> {
    if (!isPresignUploadResponse(presign)) {
      return {
        ok: false,
        kind: 'invalid_response',
        message: 'Upload instructions from the server were invalid. Please try again.',
      }
    }

    const fileError = validatePhotoFile({ type: file.type, size: file.size })
    if (fileError) {
      return {
        ok: false,
        kind: 'http_error',
        status: 400,
        errorCode: 'invalid_photo',
        message: fileError,
      }
    }

    if (file.size > presign.maxBytes) {
      return {
        ok: false,
        kind: 'http_error',
        status: 400,
        errorCode: 'photo_too_large',
        message: 'That file exceeds the server upload limit. Please choose a smaller photograph.',
      }
    }

    const controller = new AbortController()
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      controller.abort()
    }, uploadTimeoutMs)

    try {
      // Forward ONLY the exact required headers returned by the presign API.
      const response = await uploadFetch(presign.uploadUrl, {
        method: presign.method,
        headers: { ...presign.headers },
        body: file,
        signal: controller.signal,
      })

      if (!response.ok) {
        return {
          ok: false,
          kind: 'http_error',
          status: response.status,
          errorCode: 's3_upload_failed',
          message:
            response.status === 403
              ? 'The temporary upload link expired or was rejected. Please try submitting again.'
              : `Photo upload failed (HTTP ${response.status}). Please try again.`,
        }
      }

      return {
        ok: true,
        status: response.status,
        data: { imageKey: presign.imageKey },
      }
    } catch {
      if (timedOut) {
        return {
          ok: false,
          kind: 'timeout',
          errorCode: 'upload_timeout',
          message: 'The photo upload timed out. Please check your connection and try again.',
        }
      }
      return {
        ok: false,
        kind: 'network_error',
        errorCode: 'upload_network_error',
        message:
          'Unable to upload the photograph right now. Your entered report details are still saved—please try again.',
      }
    } finally {
      clearTimeout(timer)
    }
  }

  async function submitReport(
    input: CreateReportRequest,
  ): Promise<ApiResult<CreateReportResponse>> {
    return client.request<CreateReportResponse>('/reports', {
      method: 'POST',
      body: input,
      validate: isCreateReportResponse,
    })
  }

  async function submitReportWithPhoto(input: {
    report: Omit<CreateReportRequest, 'imageKey'>
    photo?: (BodyInit & UploadablePhoto) | null
    existingImageKey?: string | null
    onStage?: (stage: 'uploading_photo' | 'submitting_report') => void
  }): Promise<
    | { ok: true; data: CreateReportResponse; imageKey?: string }
    | { ok: false; failure: ApiFailure; uploadedImageKey?: string; stage: 'photo' | 'report' }
  > {
    if (!client.isConfigured) {
      return {
        ok: false,
        stage: 'report',
        failure: {
          ok: false,
          kind: 'not_configured',
          message:
            'The WarmPaws API is not configured yet. Set VITE_API_BASE_URL to submit reports.',
        },
      }
    }

    let imageKey: string | undefined =
      input.existingImageKey && PENDING_KEY_PATTERN.test(input.existingImageKey)
        ? input.existingImageKey
        : undefined

    if (input.photo && !imageKey) {
      input.onStage?.('uploading_photo')
      const fileError = validatePhotoFile({ type: input.photo.type, size: input.photo.size })
      if (fileError) {
        return {
          ok: false,
          stage: 'photo',
          failure: {
            ok: false,
            kind: 'http_error',
            status: 400,
            errorCode: 'invalid_photo',
            message: fileError,
          },
        }
      }

      const presign = await presignPhotoUpload({
        contentType: input.photo.type as AllowedPhotoContentType,
        fileSizeBytes: input.photo.size,
      })
      if (!presign.ok) {
        return { ok: false, stage: 'photo', failure: presign }
      }

      const uploaded = await uploadPhotoToPresignedUrl(presign.data, input.photo)
      if (!uploaded.ok) {
        return { ok: false, stage: 'photo', failure: uploaded }
      }
      imageKey = uploaded.data.imageKey
    }

    input.onStage?.('submitting_report')
    const submitted = await submitReport({
      ...input.report,
      ...(imageKey ? { imageKey } : {}),
    })

    if (!submitted.ok) {
      const imageKeyRejected =
        Boolean(submitted.details?.some((d) => d.field === 'imageKey')) ||
        submitted.errorCode === 'invalid_image'
      return {
        ok: false,
        stage: 'report',
        failure: submitted,
        uploadedImageKey: imageKeyRejected ? undefined : imageKey,
      }
    }

    return { ok: true, data: submitted.data, imageKey }
  }

  async function trackReport(
    caseId: string,
    trackingToken: string,
    signal?: AbortSignal,
  ): Promise<ApiResult<TrackReportResponse>> {
    const normalizedId = caseId.trim().toUpperCase()
    if (!isValidCaseId(normalizedId)) {
      return {
        ok: false,
        kind: 'http_error',
        status: 400,
        errorCode: 'invalid_case_id',
        message: 'Case ID must start with WP- followed by 10 letters or numbers.',
      }
    }

    const token = trackingToken.trim()
    if (!token || /\s/.test(token)) {
      return {
        ok: false,
        kind: 'http_error',
        status: 401,
        errorCode: 'missing_token',
        message: 'Enter the tracking token provided when your report was submitted.',
      }
    }

    // Tracking token travels strictly in the x-tracking-token header, never in the URL.
    return client.request<TrackReportResponse>(`/track/${encodeURIComponent(normalizedId)}`, {
      method: 'GET',
      headers: {
        'x-tracking-token': token,
      },
      signal,
      validate: isTrackReportResponse,
    })
  }

  async function listCommunityItems(
    params?: ListCommunityItemsParams,
    signal?: AbortSignal,
  ): Promise<ApiResult<CommunityItemListResponse>> {
    const search = new URLSearchParams()
    if (params?.type) search.set('type', params.type)
    if (params?.species) search.set('species', params.species)
    if (params?.area?.trim()) search.set('area', params.area.trim())
    if (typeof params?.limit === 'number') search.set('limit', String(params.limit))
    if (params?.cursor?.trim()) search.set('cursor', params.cursor.trim())

    const query = search.toString()
    return client.request<CommunityItemListResponse>(
      `/community/items${query ? `?${query}` : ''}`,
      {
        method: 'GET',
        signal,
        validate: isCommunityItemListResponse,
      },
    )
  }

  async function submitCommunityItem(
    input: CreateCommunityItemRequest,
  ): Promise<ApiResult<CreateCommunityItemResponse>> {
    return client.request<CreateCommunityItemResponse>('/community/items', {
      method: 'POST',
      body: input,
      validate: isCreateCommunityItemResponse,
    })
  }

  return {
    isConfigured: client.isConfigured,
    presignPhotoUpload,
    uploadPhotoToPresignedUrl,
    submitReport,
    submitReportWithPhoto,
    trackReport,
    listCommunityItems,
    submitCommunityItem,
  }
}

export function createConfiguredPublicApi(baseUrl: string, timeoutMs?: number): PublicApi {
  return createPublicApi(
    createApiClient({
      baseUrl: sanitizeBaseUrl(baseUrl),
      timeoutMs,
    }),
  )
}
