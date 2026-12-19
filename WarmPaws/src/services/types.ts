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

export interface Coordinates {
  lat: number
  lng: number
}

export interface SpeciesSuggestion {
  species: Species
  confidence: number
  source: 'local_heuristic' | 'remote_model'
  rationale: string
}

export interface UrgencyFactor {
  label: string
  points: number
  detail: string
}

export interface UrgencyBreakdown {
  score: number // 0 - 100
  level: UrgencyLevel
  factors: UrgencyFactor[]
}

export interface StatusHistoryEntry {
  status: ReportStatus
  at: string
  publicNote?: string
  actorLabel?: string
}

export interface ShelterNote {
  id: string
  at: string
  author: string
  text: string
}

export interface RescueReport {
  id: string
  createdAt: string
  updatedAt: string
  neighbourhood: string
  locationLabel: string
  coordinates: Coordinates
  reporterLocation?: Coordinates
  species: Species
  speciesConfirmedByHuman: boolean
  speciesSuggestion?: SpeciesSuggestion
  conditions: AnimalCondition[]
  notes: string
  ambientTempC: number
  windKph: number
  imageRef?: string // IndexedDB key locally; object key when connected to remote storage
  photoFileName?: string
  photoPreviewUrl?: string // Ephemeral in-memory URL only; never persisted to localStorage
  urgency: UrgencyBreakdown
  status: ReportStatus
  statusHistory: StatusHistoryEntry[]
  assignedVolunteerId?: string
  assignedShelterName?: string
  assignedResponderName?: string
  internalNotes?: ShelterNote[]
  outcomeSummary?: string
  reporterContact?: string
  syncState: 'demo_local' | 'queued_offline' | 'synced_aws'
  isSimulated: boolean
}

export type ResourceItem =
  | 'blankets'
  | 'insulated_boxes'
  | 'warm_water'
  | 'first_aid_kit'
  | 'carrier'
  | 'thermal_mat'
  | 'dry_food'

export interface ShelterResourceItem {
  id: ResourceItem | 'temporary_shelters' | 'transport' | 'medical_support'
  label: string
  quantity: number
  target: number
  unit: string
  category: 'warmth' | 'nutrition' | 'operations'
  note?: string
}

export interface VolunteerProfile {
  id: string
  name: string
  neighbourhood: string
  coordinates: Coordinates
  availability: 'available' | 'busy' | 'offline'
  radiusKm: number
  resources: Partial<Record<ResourceItem, number>>
  hasVehicle: boolean
  activeCases: number
  isSimulated: boolean
}

export interface AnimalSighting {
  id: string
  createdAt: string
  species: Species
  count: number
  locationLabel: string
  neighbourhood: string
  coordinates: Coordinates
  summary: string
  shelterNearby: boolean
  isSimulated: boolean
}

export type HazardKind =
  | 'engine_bay_zone'
  | 'black_ice'
  | 'open_drain'
  | 'broken_shelter'
  | 'high_speed_road'
  | 'standing_water'

export type HazardSeverity = 'high' | 'medium' | 'low'

export interface CommunityHazard {
  id: string
  createdAt: string
  kind: HazardKind
  severity: HazardSeverity
  locationLabel: string
  neighbourhood: string
  coordinates: Coordinates
  description: string
  verifiedReports: number
  resolved: boolean
  isSimulated: boolean
}

export type StationKind = 'feeding' | 'water' | 'shelter_box'

export interface FeedingStation {
  id: string
  name: string
  kind: StationKind
  neighbourhood: string
  locationLabel: string
  coordinates: Coordinates
  lastServicedAt: string
  resourcesAvailable: string
  unmetNeed?: string
  isSimulated: boolean
}

export interface NeighbourhoodRiskFactor {
  name: string
  weight: number // 0 - 1
  rawScore: number // 0 - 100
  weightedPoints: number
  explanation: string
}

export interface NeighbourhoodRisk {
  id: string
  name: string
  coordinates: Coordinates
  radiusM: number
  tempC: number
  windKph: number
  openReports: number
  shelterCapacity: number
  activeVolunteers: number
  recentSightings: number
  overallScore: number // 0 - 100
  level: UrgencyLevel
  factors: NeighbourhoodRiskFactor[]
  unmetNeeds: Array<{
    item: ResourceItem
    deficit: number
    priority: UrgencyLevel
  }>
  isSimulated: boolean
}

export interface AwsServiceStatus {
  id: string
  service: string
  purpose: string
  mode: 'not_connected' | 'adapter_ready' | 'configured_unverified'
  detail: string
  envHint?: string
}

export const SPECIES_LABELS: Record<Species, string> = {
  dog: 'Dog',
  cat: 'Cat / kitten',
  cow: 'Cattle / livestock',
  bird: 'Bird',
  wildlife: 'Wildlife',
  other: 'Other / unsure',
}

export const CONDITION_LABELS: Record<AnimalCondition, string> = {
  moving_normally: 'Moving normally',
  lethargic: 'Weak or unable to stand',
  injured: 'Injured',
  wet_coat: 'Wet or exposed to cold',
  young_or_senior: 'Very young / alone',
  shivering: 'Visible shivering',
  under_vehicle: 'Sheltering under vehicle',
  no_shelter: 'Exposed with no shelter',
  dehydrated: 'Unresponsive / dehydrated',
  other: 'Other / unsure',
}

export const RESOURCE_LABELS: Record<ResourceItem, string> = {
  blankets: 'Wool blankets',
  insulated_boxes: 'Insulated boxes',
  warm_water: 'Warm water flasks',
  first_aid_kit: 'First-aid kits',
  carrier: 'Transport carriers',
  thermal_mat: 'Thermal mats',
  dry_food: 'Dry food',
}

export const HAZARD_LABELS: Record<HazardKind, string> = {
  engine_bay_zone: 'Vehicle warm-engine zone',
  black_ice: 'Slippery or icy surface',
  open_drain: 'Exposed drain or pit',
  broken_shelter: 'Damaged night shelter',
  high_speed_road: 'Foggy animal road-crossing',
  standing_water: 'Freezing standing water',
}

export const STATION_LABELS: Record<StationKind, string> = {
  feeding: 'Feeding station',
  water: 'Fresh water point',
  shelter_box: 'Insulated shelter box',
}

export const STATUS_LABELS: Record<ReportStatus, string> = {
  submitted: 'Submitted',
  under_review: 'Under review',
  accepted: 'Accepted by shelter',
  en_route: 'Rescue in progress',
  rescued: 'Rescued',
  closed: 'Closed',
  declined: 'Declined',
}

export const PUBLIC_LIFECYCLE: ReportStatus[] = [
  'submitted',
  'under_review',
  'accepted',
  'en_route',
  'rescued',
  'closed',
]
