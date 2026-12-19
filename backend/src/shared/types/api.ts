// Minimal API Gateway HTTP API (payload format v2.0) types.
// Self-contained so backend compilation and tests do not require installing
// external AWS Lambda type packages during Phase 2.1.

export interface HttpApiRequestContext {
  accountId: string
  apiId: string
  domainName: string
  domainPrefix: string
  http: {
    method: string
    path: string
    protocol: string
    sourceIp: string
    userAgent: string
  }
  requestId: string
  routeKey: string
  stage: string
  time: string
  timeEpoch: number
  authorizer?: {
    jwt?: {
      claims: Record<string, string | number | boolean | string[]>
      scopes?: string[]
    }
  }
}

export interface HttpApiEvent {
  version: '2.0'
  routeKey: string
  rawPath: string
  rawQueryString: string
  headers: Record<string, string | undefined>
  queryStringParameters?: Record<string, string | undefined>
  pathParameters?: Record<string, string | undefined>
  requestContext: HttpApiRequestContext
  body?: string
  isBase64Encoded: boolean
}

export interface HttpApiResponse {
  statusCode: number
  headers: Record<string, string>
  body: string
}

import type { AnimalCondition, Coordinates, ReportStatus, Species, UrgencyLevel } from './domain.ts'

export interface HealthResponse {
  status: 'ok'
  service: 'warmpaws-api'
  environment: string
  version: string
  timestamp: string
}

export interface ValidationIssue {
  field: string
  message: string
}

export interface ApiErrorResponse {
  error: string
  message: string
  requestId?: string
  details?: ValidationIssue[]
}

/** Validated, allow-listed input accepted by `POST /reports`. */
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
}

/**
 * Safe public confirmation returned by `POST /reports`.
 * Deliberately excludes reporterContact, exact coordinates, reporterLocation,
 * locationLabel, notes, internalNotes, and trackingTokenHash.
 */
export interface CreateReportResponse {
  caseId: string
  /** High-entropy secret returned once at submission; only its SHA-256 hash is stored. */
  trackingToken: string
  status: ReportStatus
  urgencyLevel: UrgencyLevel
  species: Species
  neighbourhood: string
  createdAt: string
  message: string
}

/**
 * Safe public status view returned by `GET /track/{caseId}`.
 * Deliberately excludes reporterContact, exact coordinates, reporterLocation,
 * locationLabel, notes, internalNotes, assignedResponderName, assignedShelterId,
 * imageKey, urgency scores/factors, and trackingTokenHash.
 */
export interface TrackReportResponse {
  caseId: string
  species: Species
  neighbourhood: string
  status: ReportStatus
  urgencyLevel: UrgencyLevel
  createdAt: string
  updatedAt: string
  statusHistory: Array<{
    status: ReportStatus
    at: string
    publicNote?: string
  }>
  assignedShelterName?: string
  outcomeSummary?: string
}

export interface PresignUploadRequest {
  contentType: 'image/jpeg' | 'image/png' | 'image/webp'
  fileSizeBytes: number
}

/**
 * Short-lived presigned S3 upload instructions returned by `POST /uploads/presign`.
 * Never includes permanent public URLs, bucket names, or AWS credentials.
 */
export interface PresignUploadResponse {
  uploadUrl: string
  imageKey: string
  method: 'PUT'
  headers: {
    'Content-Type': 'image/jpeg' | 'image/png' | 'image/webp'
  }
  expiresIn: number
  maxBytes: number
}

export type ShelterDecision = 'accept' | 'decline'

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
  assignedShelterId?: string
  assignedShelterName?: string
  assignedResponderName?: string
}

export interface ShelterCaseListResponse {
  scope: 'incoming' | 'mine'
  items: ShelterCaseSummary[]
  nextCursor?: string
}

/**
 * Authorised shelter detail view. Deliberately excludes `trackingTokenHash`,
 * raw bucket names, and permanent public S3 URLs.
 */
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

export type ShelterResourceCategory = 'warmth' | 'nutrition' | 'operations'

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
