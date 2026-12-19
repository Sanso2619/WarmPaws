// Typed client and runtime validators for protected WarmPaws Shelter Portal APIs:
//   - GET    /shelter/cases
//   - GET    /shelter/cases/{caseId}
//   - POST   /shelter/cases/{caseId}/decision
//   - PATCH  /shelter/cases/{caseId}/status
//   - GET    /shelter/resources
//   - POST   /shelter/resources
//   - PATCH  /shelter/resources/{resourceId}
//   - DELETE /shelter/resources/{resourceId}
//   - GET    /shelter/insights
//
// Security guarantees:
// - Attaches the current Cognito JWT access token via Authorization: Bearer <token>.
// - Never sends a client-supplied shelterId; backend derives tenant identity server-side.
// - Never logs tokens, headers, or private case details.
// - Never falls back to mock data when unconfigured or unauthorized.
// - Signals session expiration / forbidden verification cleanly through callbacks.

import {
  createApiClient,
  isPlainObject,
  sanitizeBaseUrl,
  type ApiClient,
  type ApiFailure,
  type ApiResult,
} from './apiClient.ts'
import type { CommunityPublicItemType } from './publicApi.ts'
import type {
  AnimalCondition,
  Coordinates,
  ReportStatus,
  Species,
  UrgencyLevel,
} from './types.ts'

export type PhotoProcessingStatus = 'none' | 'pending' | 'ready' | 'failed'
export type ShelterResourceCategory = 'warmth' | 'nutrition' | 'operations'
export type ShelterCaseScope = 'incoming' | 'mine'
export type ShelterDecision = 'accept' | 'decline'
export type InsightsPeriodDays = 7 | 30 | 90
export type AreaRiskClassification = 'insufficient_data' | 'low' | 'moderate' | 'high' | 'critical'

export const ALLOWED_STATUS_TRANSITIONS: Record<ReportStatus, readonly ReportStatus[]> = {
  submitted: [],
  under_review: [],
  accepted: ['en_route', 'rescued', 'closed'],
  en_route: ['rescued', 'closed'],
  rescued: ['closed'],
  closed: [],
  declined: [],
}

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
const VALID_PHOTO_STATUS = new Set<PhotoProcessingStatus>(['none', 'pending', 'ready', 'failed'])
const VALID_RESOURCE_CATEGORIES = new Set<ShelterResourceCategory>([
  'warmth',
  'nutrition',
  'operations',
])
const VALID_RISK_CLASSES = new Set<AreaRiskClassification>([
  'insufficient_data',
  'low',
  'moderate',
  'high',
  'critical',
])

export const RESOURCE_CATEGORY_LABELS: Record<ShelterResourceCategory, string> = {
  warmth: 'Warmth & shelter',
  nutrition: 'Food & water',
  operations: 'Operations & care',
}

export interface ShelterCaseSummary {
  caseId: string
  species: Species
  conditions: AnimalCondition[]
  neighbourhood: string
  locationLabel: string
  urgencyLevel: UrgencyLevel
  urgencyScore: number
  status: ReportStatus
  createdAt: string
  updatedAt: string
  hasPhoto: boolean
  photoStatus: PhotoProcessingStatus
  assignedShelterId?: string
  assignedShelterName?: string
  assignedResponderName?: string
}

export interface ShelterCaseListResponse {
  scope: ShelterCaseScope
  items: ShelterCaseSummary[]
  nextCursor?: string
}

export interface ShelterCaseDetailResponse {
  caseId: string
  createdAt: string
  updatedAt: string
  neighbourhood: string
  locationLabel: string
  coordinates: Coordinates
  reporterLocation?: Coordinates
  reporterContact?: string
  species: Species
  speciesConfirmedByHuman: boolean
  conditions: AnimalCondition[]
  notes: string
  ambientTempC?: number
  windKph?: number
  urgency: {
    score: number
    level: UrgencyLevel
    factors: Array<{ label: string; points: number; detail: string }>
  }
  status: ReportStatus
  statusHistory: Array<{
    status: ReportStatus
    at: string
    publicNote?: string
    actorLabel?: string
  }>
  assignedShelterId?: string
  assignedShelterName?: string
  assignedResponderName?: string
  internalNotes: Array<{
    id: string
    at: string
    authorLabel: string
    text: string
  }>
  outcomeSummary?: string
  photoStatus: PhotoProcessingStatus
  photoPresignedUrl?: string
  photoExpiresIn?: number
}

export interface ShelterDecisionRequest {
  decision: ShelterDecision
  reason?: string
}

export interface ShelterStatusUpdateRequest {
  status: ReportStatus
  expectedCurrentStatus?: ReportStatus
  publicNote?: string
  internalNote?: string
  outcomeSummary?: string
  assignedResponderName?: string
}

export interface ShelterCaseMutationResponse {
  caseId: string
  status: ReportStatus
  updatedAt: string
  assignedShelterId: string
  assignedShelterName: string
  assignedResponderName?: string
  outcomeSummary?: string
}

export interface ShelterResourceView {
  resourceId: string
  label: string
  category: ShelterResourceCategory
  quantity: number
  unit: string
  target: number
  isShortage: boolean
  shortfall: number
  version: number
  updatedAt: string
  note?: string
}

export interface ShelterResourceListResponse {
  items: ShelterResourceView[]
}

export interface CreateShelterResourceRequest {
  label: string
  category: ShelterResourceCategory
  quantity: number
  target: number
  unit: string
  note?: string
}

export interface UpdateShelterResourceRequest {
  label?: string
  category?: ShelterResourceCategory
  quantity?: number
  quantityDelta?: number
  target?: number
  unit?: string
  note?: string | null
  expectedVersion?: number
}

export interface DeleteShelterResourceResponse {
  resourceId: string
  deleted: true
}

export interface ShelterInsightsResponse {
  area: string | null
  periodDays: InsightsPeriodDays
  windowStart: string
  windowEnd: string
  generatedAt: string
  rescueDemand: {
    totalReports: number
    byUrgency: Record<UrgencyLevel, number>
    byStatus: Record<ReportStatus, number>
    openCases: number
    resolvedCases: number
  }
  communityProtection: {
    totalApprovedItems: number
    byType: Record<CommunityPublicItemType, number>
    recurringHazardAreas: Array<{
      area: string
      hazardCount: number
    }>
  }
  resourceNeeds: {
    totalItems: number
    shortageCount: number
    healthyCount: number
    lowStockCategories: Array<{
      category: ShelterResourceCategory
      shortageItems: number
      totalShortfall: number
    }>
  }
  areaRiskSummary: {
    classification: AreaRiskClassification
    score: number | null
    methodology: 'explainable_heuristic'
    disclaimer: string
    factors: Array<{
      factor: string
      detail: string
      points: number
    }>
  }
  dataCoverage: {
    reportsIndexedByDate: true
    communityModerationScope: 'approved_only'
    isPartial: boolean
    truncatedSources: Array<'reports' | 'community_items'>
    note: string
  }
}

export interface ListShelterCasesParams {
  scope: ShelterCaseScope
  status?: ReportStatus
  urgency?: UrgencyLevel
  limit?: number
  cursor?: string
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

function isAllowedPresignedPhotoUrl(rawUrl: string): boolean {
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

function isCaseSummary(raw: unknown): raw is ShelterCaseSummary {
  if (!isPlainObject(raw)) return false
  return (
    typeof raw.caseId === 'string' &&
    typeof raw.species === 'string' &&
    VALID_SPECIES.has(raw.species as Species) &&
    Array.isArray(raw.conditions) &&
    typeof raw.neighbourhood === 'string' &&
    typeof raw.locationLabel === 'string' &&
    typeof raw.urgencyLevel === 'string' &&
    VALID_URGENCY.has(raw.urgencyLevel as UrgencyLevel) &&
    typeof raw.urgencyScore === 'number' &&
    Number.isFinite(raw.urgencyScore) &&
    typeof raw.status === 'string' &&
    VALID_STATUS.has(raw.status as ReportStatus) &&
    typeof raw.createdAt === 'string' &&
    typeof raw.updatedAt === 'string' &&
    typeof raw.hasPhoto === 'boolean' &&
    typeof raw.photoStatus === 'string' &&
    VALID_PHOTO_STATUS.has(raw.photoStatus as PhotoProcessingStatus)
  )
}

export function isShelterCaseListResponse(raw: unknown): raw is ShelterCaseListResponse {
  if (!isPlainObject(raw)) return false
  if (raw.scope !== 'incoming' && raw.scope !== 'mine') return false
  if (!Array.isArray(raw.items) || !raw.items.every(isCaseSummary)) return false
  if (raw.nextCursor !== undefined && typeof raw.nextCursor !== 'string') return false
  return true
}

export function isShelterCaseDetailResponse(raw: unknown): raw is ShelterCaseDetailResponse {
  if (!isPlainObject(raw)) return false
  if (
    typeof raw.caseId !== 'string' ||
    typeof raw.createdAt !== 'string' ||
    typeof raw.updatedAt !== 'string' ||
    typeof raw.neighbourhood !== 'string' ||
    typeof raw.locationLabel !== 'string' ||
    !isCoordinates(raw.coordinates) ||
    typeof raw.species !== 'string' ||
    !VALID_SPECIES.has(raw.species as Species) ||
    typeof raw.speciesConfirmedByHuman !== 'boolean' ||
    !Array.isArray(raw.conditions) ||
    typeof raw.notes !== 'string' ||
    !isPlainObject(raw.urgency) ||
    typeof raw.urgency.score !== 'number' ||
    typeof raw.urgency.level !== 'string' ||
    !VALID_URGENCY.has(raw.urgency.level as UrgencyLevel) ||
    !Array.isArray(raw.urgency.factors) ||
    typeof raw.status !== 'string' ||
    !VALID_STATUS.has(raw.status as ReportStatus) ||
    !Array.isArray(raw.statusHistory) ||
    !Array.isArray(raw.internalNotes) ||
    typeof raw.photoStatus !== 'string' ||
    !VALID_PHOTO_STATUS.has(raw.photoStatus as PhotoProcessingStatus)
  ) {
    return false
  }
  if (
    raw.photoPresignedUrl !== undefined &&
    (typeof raw.photoPresignedUrl !== 'string' || !isAllowedPresignedPhotoUrl(raw.photoPresignedUrl))
  ) {
    return false
  }
  return true
}

export function isShelterCaseMutationResponse(raw: unknown): raw is ShelterCaseMutationResponse {
  if (!isPlainObject(raw)) return false
  return (
    typeof raw.caseId === 'string' &&
    typeof raw.status === 'string' &&
    VALID_STATUS.has(raw.status as ReportStatus) &&
    typeof raw.updatedAt === 'string' &&
    typeof raw.assignedShelterId === 'string' &&
    typeof raw.assignedShelterName === 'string'
  )
}

export function isShelterResourceView(raw: unknown): raw is ShelterResourceView {
  if (!isPlainObject(raw)) return false
  return (
    typeof raw.resourceId === 'string' &&
    typeof raw.label === 'string' &&
    typeof raw.category === 'string' &&
    VALID_RESOURCE_CATEGORIES.has(raw.category as ShelterResourceCategory) &&
    typeof raw.quantity === 'number' &&
    Number.isFinite(raw.quantity) &&
    typeof raw.unit === 'string' &&
    typeof raw.target === 'number' &&
    Number.isFinite(raw.target) &&
    typeof raw.isShortage === 'boolean' &&
    typeof raw.shortfall === 'number' &&
    Number.isFinite(raw.shortfall) &&
    typeof raw.version === 'number' &&
    Number.isFinite(raw.version) &&
    typeof raw.updatedAt === 'string'
  )
}

export function isShelterResourceListResponse(raw: unknown): raw is ShelterResourceListResponse {
  return isPlainObject(raw) && Array.isArray(raw.items) && raw.items.every(isShelterResourceView)
}

export function isDeleteShelterResourceResponse(raw: unknown): raw is DeleteShelterResourceResponse {
  return isPlainObject(raw) && typeof raw.resourceId === 'string' && raw.deleted === true
}

export function isShelterInsightsResponse(raw: unknown): raw is ShelterInsightsResponse {
  if (!isPlainObject(raw)) return false
  return (
    (raw.area === null || typeof raw.area === 'string') &&
    (raw.periodDays === 7 || raw.periodDays === 30 || raw.periodDays === 90) &&
    typeof raw.windowStart === 'string' &&
    typeof raw.windowEnd === 'string' &&
    typeof raw.generatedAt === 'string' &&
    isPlainObject(raw.rescueDemand) &&
    typeof raw.rescueDemand.totalReports === 'number' &&
    isPlainObject(raw.communityProtection) &&
    typeof raw.communityProtection.totalApprovedItems === 'number' &&
    isPlainObject(raw.resourceNeeds) &&
    typeof raw.resourceNeeds.totalItems === 'number' &&
    isPlainObject(raw.areaRiskSummary) &&
    typeof raw.areaRiskSummary.classification === 'string' &&
    VALID_RISK_CLASSES.has(raw.areaRiskSummary.classification as AreaRiskClassification) &&
    Array.isArray(raw.areaRiskSummary.factors) &&
    isPlainObject(raw.dataCoverage) &&
    typeof raw.dataCoverage.isPartial === 'boolean'
  )
}

export function formatShelterApiError(failure: ApiFailure): string {
  if (failure.details && failure.details.length > 0) {
    return failure.details.map((d) => d.message).join(' ')
  }
  return failure.message
}

export interface SelfRegisterShelterRequest {
  shelterName: string
  contactEmail?: string
  contactPhone: string
  primaryRegion?: string
}

export interface ShelterProfileResponse {
  shelterId: string
  organisationCode: string
  shelterName: string
  contactEmail: string
  contactPhone?: string
  primaryRegion: string
  verificationStatus: 'pending' | 'verified' | 'suspended'
  createdAt: string
  updatedAt?: string
}

export function isShelterProfileResponse(raw: unknown): raw is ShelterProfileResponse {
  if (!isPlainObject(raw)) return false
  return (
    typeof raw.shelterId === 'string' &&
    typeof raw.organisationCode === 'string' &&
    typeof raw.shelterName === 'string' &&
    typeof raw.contactEmail === 'string' &&
    typeof raw.primaryRegion === 'string' &&
    (raw.verificationStatus === 'pending' ||
      raw.verificationStatus === 'verified' ||
      raw.verificationStatus === 'suspended') &&
    typeof raw.createdAt === 'string'
  )
}

export interface ShelterApiDeps {
  getAccessToken: () => Promise<string | null>
  getIdToken?: () => Promise<string | null>
  onUnauthorized?: () => void
  onForbidden?: (message: string) => void
}

export interface ShelterApi {
  readonly isConfigured: boolean
  getProfile(signal?: AbortSignal): Promise<ApiResult<ShelterProfileResponse>>
  registerProfile(
    input: SelfRegisterShelterRequest,
  ): Promise<ApiResult<ShelterProfileResponse>>
  listCases(
    params: ListShelterCasesParams,
    signal?: AbortSignal,
  ): Promise<ApiResult<ShelterCaseListResponse>>
  getCaseDetail(
    caseId: string,
    signal?: AbortSignal,
  ): Promise<ApiResult<ShelterCaseDetailResponse>>
  decideCase(
    caseId: string,
    input: ShelterDecisionRequest,
  ): Promise<ApiResult<ShelterCaseMutationResponse>>
  updateCaseStatus(
    caseId: string,
    input: ShelterStatusUpdateRequest,
  ): Promise<ApiResult<ShelterCaseMutationResponse>>
  listResources(signal?: AbortSignal): Promise<ApiResult<ShelterResourceListResponse>>
  createResource(
    input: CreateShelterResourceRequest,
  ): Promise<ApiResult<ShelterResourceView>>
  updateResource(
    resourceId: string,
    input: UpdateShelterResourceRequest,
  ): Promise<ApiResult<ShelterResourceView>>
  deleteResource(
    resourceId: string,
    expectedVersion?: number,
  ): Promise<ApiResult<DeleteShelterResourceResponse>>
  getInsights(
    params: { area?: string; period?: InsightsPeriodDays },
    signal?: AbortSignal,
  ): Promise<ApiResult<ShelterInsightsResponse>>
}

export function createShelterApi(client: ApiClient, deps: ShelterApiDeps): ShelterApi {
  async function authedRequest<T>(
    path: string,
    options: {
      method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
      body?: unknown
      signal?: AbortSignal
      validate: (raw: unknown) => raw is T
    },
  ): Promise<ApiResult<T>> {
    if (!client.isConfigured) {
      return {
        ok: false,
        kind: 'not_configured',
        message:
          'The WarmPaws API is not configured yet. Set VITE_API_BASE_URL to connect the Shelter Portal.',
      }
    }

    // API Gateway HTTP API JWT authorizer validates `aud` against ShelterUserPoolClient.
    // Cognito ID tokens contain `aud`, `sub`, `email`, `email_verified`, and `cognito:groups`
    // (whereas Cognito access tokens omit `aud` and use `client_id`).
    const token = deps.getIdToken ? await deps.getIdToken() : await deps.getAccessToken()
    if (!token || /\s/.test(token)) {
      deps.onUnauthorized?.()
      return {
        ok: false,
        kind: 'http_error',
        status: 401,
        errorCode: 'session_expired',
        message: 'Your session has expired. Please sign in again.',
      }
    }

    const result = await client.request<T>(path, {
      method: options.method,
      body: options.body,
      signal: options.signal,
      headers: {
        Authorization: `Bearer ${token}`,
      },
      validate: options.validate,
    })

    if (!result.ok) {
      if (result.status === 401) {
        deps.onUnauthorized?.()
      } else if (result.status === 403) {
        deps.onForbidden?.(result.message)
      }
    }

    return result
  }

  async function profileRequest<T>(
    path: string,
    options: {
      method?: 'GET' | 'POST'
      body?: unknown
      signal?: AbortSignal
      validate: (raw: unknown) => raw is T
    },
  ): Promise<ApiResult<T>> {
    if (!client.isConfigured) {
      return {
        ok: false,
        kind: 'not_configured',
        message:
          'The WarmPaws API is not configured yet. Set VITE_API_BASE_URL to connect the Shelter Portal.',
      }
    }

    // Profile/register endpoints require email + email_verified claims from the ID token.
    const token = deps.getIdToken ? await deps.getIdToken() : await deps.getAccessToken()
    if (!token || /\s/.test(token)) {
      return {
        ok: false,
        kind: 'http_error',
        status: 401,
        errorCode: 'session_expired',
        message: 'Please sign in again to continue.',
      }
    }

    return client.request<T>(path, {
      method: options.method,
      body: options.body,
      signal: options.signal,
      headers: {
        Authorization: `Bearer ${token}`,
      },
      validate: options.validate,
    })
  }

  return {
    isConfigured: client.isConfigured,

    getProfile(signal) {
      return profileRequest<ShelterProfileResponse>('/shelter/profile', {
        method: 'GET',
        signal,
        validate: isShelterProfileResponse,
      })
    },

    registerProfile(input) {
      return profileRequest<ShelterProfileResponse>('/shelter/register', {
        method: 'POST',
        body: input,
        validate: isShelterProfileResponse,
      })
    },

    listCases(params, signal) {
      const search = new URLSearchParams()
      search.set('scope', params.scope)
      if (params.status) search.set('status', params.status)
      if (params.urgency) search.set('urgency', params.urgency)
      if (typeof params.limit === 'number') search.set('limit', String(params.limit))
      if (params.cursor?.trim()) search.set('cursor', params.cursor.trim())
      return authedRequest<ShelterCaseListResponse>(`/shelter/cases?${search.toString()}`, {
        method: 'GET',
        signal,
        validate: isShelterCaseListResponse,
      })
    },

    getCaseDetail(caseId, signal) {
      const normalized = caseId.trim().toUpperCase()
      return authedRequest<ShelterCaseDetailResponse>(
        `/shelter/cases/${encodeURIComponent(normalized)}`,
        {
          method: 'GET',
          signal,
          validate: isShelterCaseDetailResponse,
        },
      )
    },

    decideCase(caseId, input) {
      const normalized = caseId.trim().toUpperCase()
      return authedRequest<ShelterCaseMutationResponse>(
        `/shelter/cases/${encodeURIComponent(normalized)}/decision`,
        {
          method: 'POST',
          body: input,
          validate: isShelterCaseMutationResponse,
        },
      )
    },

    updateCaseStatus(caseId, input) {
      const normalized = caseId.trim().toUpperCase()
      return authedRequest<ShelterCaseMutationResponse>(
        `/shelter/cases/${encodeURIComponent(normalized)}/status`,
        {
          method: 'PATCH',
          body: input,
          validate: isShelterCaseMutationResponse,
        },
      )
    },

    listResources(signal) {
      return authedRequest<ShelterResourceListResponse>('/shelter/resources', {
        method: 'GET',
        signal,
        validate: isShelterResourceListResponse,
      })
    },

    createResource(input) {
      return authedRequest<ShelterResourceView>('/shelter/resources', {
        method: 'POST',
        body: input,
        validate: isShelterResourceView,
      })
    },

    updateResource(resourceId, input) {
      const normalized = resourceId.trim().toLowerCase()
      return authedRequest<ShelterResourceView>(
        `/shelter/resources/${encodeURIComponent(normalized)}`,
        {
          method: 'PATCH',
          body: input,
          validate: isShelterResourceView,
        },
      )
    },

    deleteResource(resourceId, expectedVersion) {
      const normalized = resourceId.trim().toLowerCase()
      const query =
        typeof expectedVersion === 'number'
          ? `?expectedVersion=${encodeURIComponent(String(expectedVersion))}`
          : ''
      return authedRequest<DeleteShelterResourceResponse>(
        `/shelter/resources/${encodeURIComponent(normalized)}${query}`,
        {
          method: 'DELETE',
          validate: isDeleteShelterResourceResponse,
        },
      )
    },

    getInsights(params, signal) {
      const search = new URLSearchParams()
      if (params.area?.trim()) search.set('area', params.area.trim())
      if (params.period) search.set('period', String(params.period))
      const query = search.toString()
      return authedRequest<ShelterInsightsResponse>(
        `/shelter/insights${query ? `?${query}` : ''}`,
        {
          method: 'GET',
          signal,
          validate: isShelterInsightsResponse,
        },
      )
    },
  }
}

export function createConfiguredShelterApi(
  baseUrl: string,
  deps: ShelterApiDeps,
  timeoutMs?: number,
): ShelterApi {
  return createShelterApi(
    createApiClient({
      baseUrl: sanitizeBaseUrl(baseUrl),
      timeoutMs,
    }),
    deps,
  )
}
