export type Species = 'dog' | 'cat' | 'cow' | 'bird' | 'other'

export type AnimalCondition =
  | 'shivering'
  | 'lethargic'
  | 'wet_coat'
  | 'injured'
  | 'under_vehicle'
  | 'young_or_senior'
  | 'no_shelter'
  | 'dehydrated'

export type UrgencyLevel = 'critical' | 'high' | 'moderate' | 'low'

export type ReportStatus =
  | 'pending'
  | 'accepted'
  | 'en_route'
  | 'sheltered'
  | 'closed'
  | 'declined'

export interface Coordinates {
  lat: number
  lng: number
}

export interface SpeciesSuggestion {
  species: Species
  confidence: number
  source: 'local_heuristic' | 'amazon_bedrock'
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

export interface RescueReport {
  id: string
  createdAt: string
  updatedAt: string
  neighbourhood: string
  locationLabel: string
  coordinates: Coordinates
  species: Species
  speciesConfirmedByHuman: boolean
  speciesSuggestion?: SpeciesSuggestion
  conditions: AnimalCondition[]
  notes: string
  ambientTempC: number
  windKph: number
  photoFileName?: string
  photoPreviewUrl?: string // In-memory object URL only; never persisted to localStorage
  urgency: UrgencyBreakdown
  status: ReportStatus
  assignedVolunteerId?: string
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
  cat: 'Cat',
  cow: 'Cow / Calf',
  bird: 'Bird',
  other: 'Other animal',
}

export const CONDITION_LABELS: Record<AnimalCondition, string> = {
  shivering: 'Visible shivering',
  lethargic: 'Lethargic / unresponsive',
  wet_coat: 'Wet or iced coat',
  injured: 'Visible injury or limp',
  under_vehicle: 'Sheltering under vehicle',
  young_or_senior: 'Puppy / kitten / senior',
  no_shelter: 'Exposed with no shelter',
  dehydrated: 'Seeking water / weak',
}

export const RESOURCE_LABELS: Record<ResourceItem, string> = {
  blankets: 'Wool blankets',
  insulated_boxes: 'Insulated boxes',
  warm_water: 'Warm water flasks',
  first_aid_kit: 'First-aid kits',
  carrier: 'Transport carriers',
  thermal_mat: 'Reflective thermal mats',
  dry_food: 'High-calorie dry food',
}

export const HAZARD_LABELS: Record<HazardKind, string> = {
  engine_bay_zone: 'Vehicle warm-engine zone',
  black_ice: 'Slippery / icy surface',
  open_drain: 'Exposed drain or pit',
  broken_shelter: 'Damaged night shelter',
  high_speed_road: 'Foggy high-speed crossing',
  standing_water: 'Freezing standing water',
}

export const STATUS_LABELS: Record<ReportStatus, string> = {
  pending: 'Pending match',
  accepted: 'Accepted',
  en_route: 'En route',
  sheltered: 'Sheltered',
  closed: 'Closed',
  declined: 'Declined',
}
