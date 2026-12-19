// Shared backend domain types aligned with the frontend models in
// WarmPaws/src/services/types.ts. Kept independent of the frontend bundle.
//
// Security notes enforced by these contracts:
// - Passwords and auth secrets are NEVER modelled or stored in DynamoDB.
// - Public tracking responses strictly omit internalNotes, reporterContact,
//   and private shelter metadata (see PublicReportView vs ShelterCaseDetailView).
// - Tenant isolation keys (`shelterId` / `assignedShelterId`) are explicit.

export type Species = 'dog' | 'cat' | 'cow' | 'bird' | 'wildlife' | 'other'

export type AnimalCondition =
  | 'moving_normally'
  | 'shivering'
  | 'lethargic'
  | 'wet_coat'
  | 'injured'
  | 'under_vehicle'
  | 'young_or_senior'
  | 'no_shelter'
  | 'dehydrated'
  | 'other'

export type UrgencyLevel = 'critical' | 'high' | 'moderate' | 'low'

export type ReportStatus =
  | 'submitted'
  | 'under_review'
  | 'accepted'
  | 'en_route'
  | 'rescued'
  | 'closed'
  | 'declined'

export type ShelterVerificationStatus = 'pending' | 'verified' | 'suspended'

export type CommunityItemType =
  | 'sighting'
  | 'winter_hazard'
  | 'feeding_station'
  | 'water_station'

export type CommunityModerationStatus = 'pending' | 'approved' | 'rejected'

export interface Coordinates {
  lat: number
  lng: number
}

export interface UrgencyFactor {
  label: string
  points: number
  detail: string
}

export interface UrgencyBreakdown {
  score: number // Always computed server-side (0 - 100), never trusted from client
  level: UrgencyLevel
  factors: UrgencyFactor[]
}

export interface StatusHistoryEntry {
  status: ReportStatus
  at: string
  publicNote?: string
  actorLabel?: string
}

export interface ShelterInternalNote {
  id: string
  at: string
  authorUserId: string
  authorLabel: string
  text: string
}

/** Stored item shape for the `ReportsTable` DynamoDB table. */
export type ImageProcessingStatus = 'pending' | 'ready' | 'failed'

export type ImageProcessingErrorCode =
  | 'invalid_image'
  | 'unsupported_format'
  | 'too_large'
  | 'excessive_dimensions'
  | 'source_not_found'
  | 'processing_error'

export interface RescueReportRecord {
  caseId: string
  /** SHA-256 hash of the unguessable tracking token issued at submission. */
  trackingTokenHash: string
  createdAt: string
  updatedAt: string
  /** Constant GSI partition key enabling scan-free date-range insights queries. */
  reportPartition?: 'REPORT'
  /** Normalized neighbourhood key enabling scan-free area insights queries. */
  neighbourhoodKey?: string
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
  /** Untrusted pending S3 object key (`uploads/pending/...`). Never served to shelters. */
  imageKey?: string
  /** Sanitised, metadata-stripped S3 object key (`uploads/processed/...`). */
  processedImageKey?: string
  imageProcessingStatus?: ImageProcessingStatus
  imageProcessedAt?: string
  imageProcessingError?: ImageProcessingErrorCode
  /** Server-derived urgency breakdown. */
  urgency: UrgencyBreakdown
  /** Denormalised sort key for `StatusUrgencyIndex` (`<paddedScore>#<createdAt>`). */
  urgencyKey: string
  status: ReportStatus
  statusHistory: StatusHistoryEntry[]
  assignedShelterId?: string
  assignedShelterName?: string
  assignedResponderName?: string
  internalNotes: ShelterInternalNote[]
  outcomeSummary?: string
  reporterContact?: string
  /** Optional reporter email (stored privately; NEVER used without explicit emailUpdatesOptIn === true). */
  reporterEmail?: string
  /** Explicit consent flag required before sending reporter status-update emails. */
  emailUpdatesOptIn?: boolean
}

/** Safe public projection returned by future `GET /track/{caseId}`. */
export interface PublicReportView {
  caseId: string
  createdAt: string
  updatedAt: string
  neighbourhood: string
  locationLabel: string
  coordinates: Coordinates
  species: Species
  conditions: AnimalCondition[]
  urgencyLevel: UrgencyLevel
  status: ReportStatus
  statusHistory: StatusHistoryEntry[]
  assignedShelterName?: string
  outcomeSummary?: string
  photoPresignedUrl?: string
}

/** Full shelter projection returned to verified, authorised shelter members only. */
export interface ShelterCaseDetailView extends PublicReportView {
  notes: string
  reporterLocation?: Coordinates
  reporterContact?: string
  urgency: UrgencyBreakdown
  assignedShelterId?: string
  assignedResponderName?: string
  internalNotes: ShelterInternalNote[]
}

/** Stored item shape for the `SheltersTable` DynamoDB table. */
export interface ShelterNotificationPreferences {
  emailNewReports: boolean
}

export interface ShelterRecord {
  shelterId: string
  /** Trusted Cognito user `sub` mapped via `OwnerUserIdIndex` (never client-supplied). */
  ownerUserId?: string
  invitedEmail?: string
  organisationCode: string
  shelterName: string
  verificationStatus: ShelterVerificationStatus
  primaryRegion: string
  /** Normalized region key enabling reliable shelter notification matching. */
  primaryRegionKey?: string
  contactEmail: string
  contactPhone?: string
  /** Trusted server-controlled notification preferences (opt-in defaults to false). */
  notificationPreferences?: ShelterNotificationPreferences
  /** Internal onboarding/verification summary — NEVER returned publicly. */
  verificationSummary?: string
  verificationNote?: string
  createdAt: string
  updatedAt?: string
  createdByUserId?: string
  verifiedAt?: string
  verifiedByUserId?: string
  rejectedAt?: string
}

/** Stored item shape for the `ShelterResourcesTable` DynamoDB table. */
export interface ShelterResourceRecord {
  shelterId: string
  resourceId: string
  label: string
  quantity: number
  target: number
  unit: string
  category: 'warmth' | 'nutrition' | 'operations'
  updatedAt: string
  version: number
  note?: string
}

/** Stored item shape for the `CommunityItemsTable` DynamoDB table. */
export interface CommunityItemRecord {
  itemType: CommunityItemType
  /** Composite sort key: `<createdAt>#<itemId>`. */
  itemKey: string
  itemId: string
  /** Normalized key for `NeighbourhoodIndex`. */
  neighbourhoodKey: string
  neighbourhood: string
  locationLabel: string
  /** Approximate (rounded) coordinates only — never exact private reporter locations. */
  coordinates: Coordinates
  species?: Species
  description: string
  moderationStatus: CommunityModerationStatus
  createdAt: string
  updatedAt: string
  moderatedAt?: string
  moderatedByUserId?: string
  /** Internal moderation note — NEVER returned publicly. */
  moderationNote?: string
  /** Optional epoch seconds for DynamoDB TTL auto-cleanup. */
  expiresAt?: number
  payload: Record<string, unknown>
}
