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
