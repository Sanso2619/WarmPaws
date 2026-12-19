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
  reporterEmail?: string
  emailUpdatesOptIn?: boolean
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
  photoStatus: 'none' | 'pending' | 'ready' | 'failed'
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
  photoStatus: 'none' | 'pending' | 'ready' | 'failed'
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

export type CommunityPublicItemType =
  | 'sighting'
  | 'winter_hazard'
  | 'feeding_station'
  | 'water_station'

export type CommunityModerationDecision = 'approve' | 'reject'

/** Public-safe community item view (approximate coords, no contact/moderation fields). */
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

export interface ModerateCommunityItemRequest {
  decision: CommunityModerationDecision
  note?: string
}

export interface ModerateCommunityItemResponse {
  itemId: string
  moderationStatus: 'approved' | 'rejected'
  moderatedAt: string
}

export type InsightsPeriodDays = 7 | 30 | 90
export type AreaRiskClassification = 'insufficient_data' | 'low' | 'moderate' | 'high' | 'critical'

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

export type ShelterVerificationDecision = 'approve' | 'reject'

export interface AdminShelterView {
  shelterId: string
  organisationCode: string
  shelterName: string
  verificationStatus: 'pending' | 'verified' | 'suspended'
  primaryRegion: string
  contactEmail: string
  contactPhone?: string
  verificationSummary?: string
  verificationNote?: string
  invitedEmail?: string
  hasAssignedUser: boolean
  createdAt: string
  updatedAt?: string
  verifiedAt?: string
  rejectedAt?: string
}

export interface AdminShelterListResponse {
  status: 'pending' | 'verified' | 'suspended'
  items: AdminShelterView[]
}

export interface CreateShelterRequest {
  shelterName: string
  organisationCode: string
  contactEmail: string
  contactPhone?: string
  primaryRegion: string
  verificationSummary: string
}

export interface InviteShelterUserRequest {
  email: string
}

export interface InviteShelterUserResponse {
  shelterId: string
  invitedEmail: string
  userAssigned: true
  addedToVerifiedGroup: boolean
  verifiedGroupSynced: boolean
  databaseVerificationStatus: 'pending' | 'verified' | 'suspended'
  verificationStatus: 'pending' | 'verified' | 'suspended'
}

export interface ShelterVerificationDecisionRequest {
  decision: ShelterVerificationDecision
  note?: string
}

export interface ShelterVerificationDecisionResponse {
  shelterId: string
  verificationStatus: 'verified' | 'suspended'
  databaseVerificationStatus: 'verified' | 'suspended'
  decidedAt: string
  verifiedGroupUpdated: boolean
  verifiedGroupSynced: boolean
  syncNote?: string
}

export interface SyncShelterAccessResponse {
  shelterId: string
  verificationStatus: 'pending' | 'verified' | 'suspended'
  databaseVerificationStatus: 'pending' | 'verified' | 'suspended'
  verifiedGroupSynced: boolean
  verifiedGroupUpdated: boolean
  action: 'ensured_present' | 'ensured_absent' | 'none'
  message: string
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
