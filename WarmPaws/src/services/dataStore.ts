import { createContext, useContext, useEffect, useState, type ReactNode, createElement } from 'react'
import { readJson, writeJson } from '@/lib/storage'
import {
  BASE_NEIGHBOURHOODS,
  INITIAL_HAZARDS,
  INITIAL_REPORTS,
  INITIAL_SHELTER_RESOURCES,
  INITIAL_SIGHTINGS,
  INITIAL_STATIONS,
  INITIAL_VOLUNTEERS,
} from '@/services/mockData'
import { calculateNeighbourhoodRisk, calculateUrgency } from '@/services/riskEngine'
import {
  STATUS_LABELS,
  type AnimalCondition,
  type AnimalSighting,
  type CommunityHazard,
  type Coordinates,
  type FeedingStation,
  type HazardKind,
  type HazardSeverity,
  type NeighbourhoodRisk,
  type ReportStatus,
  type RescueReport,
  type ShelterResourceItem,
  type Species,
  type SpeciesSuggestion,
  type StationKind,
  type VolunteerProfile,
} from '@/services/types'

const STORAGE_KEY = 'warmpaws-state-v3'

function buildCaseId(existingRealCount: number): string {
  const numericSuffix = 2100 + existingRealCount + 1
  const tag = Math.random().toString(36).slice(2, 4).toUpperCase()
  return `WP-${numericSuffix}${tag}`
}

interface PersistedSlice {
  reports: RescueReport[]
  volunteers: VolunteerProfile[]
  shelterResources: ShelterResourceItem[]
  sightings: AnimalSighting[]
  hazards: CommunityHazard[]
  stations: FeedingStation[]
  showSampleData: boolean
}

export interface CreateReportInput {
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
  imageRef?: string
  photoFileName?: string
  reporterContact?: string
}

export interface CreateSightingInput {
  species: Species
  count: number
  locationLabel: string
  neighbourhood: string
  coordinates: Coordinates
  summary: string
  shelterNearby: boolean
}

export interface CreateHazardInput {
  kind: HazardKind
  severity: HazardSeverity
  locationLabel: string
  neighbourhood: string
  coordinates: Coordinates
  description: string
}

export interface CreateStationInput {
  name: string
  kind: StationKind
  locationLabel: string
  neighbourhood: string
  coordinates: Coordinates
  resourcesAvailable: string
  unmetNeed?: string
}

interface WarmPawsStoreValue {
  reports: RescueReport[]
  realReports: RescueReport[]
  sampleReports: RescueReport[]
  volunteers: VolunteerProfile[]
  shelterResources: ShelterResourceItem[]
  sightings: AnimalSighting[]
  realSightings: AnimalSighting[]
  sampleSightings: AnimalSighting[]
  hazards: CommunityHazard[]
  realHazards: CommunityHazard[]
  sampleHazards: CommunityHazard[]
  stations: FeedingStation[]
  realStations: FeedingStation[]
  sampleStations: FeedingStation[]
  neighbourhoodRisks: NeighbourhoodRisk[]
  showSampleData: boolean
  setShowSampleData: (show: boolean) => void
  getReportById: (id: string) => RescueReport | undefined
  createReport: (input: CreateReportInput) => RescueReport
  updateReportStatus: (
    reportId: string,
    status: ReportStatus,
    options?: {
      publicNote?: string
      shelterName?: string
      responderName?: string
      outcomeSummary?: string
    },
  ) => void
  assignResponder: (reportId: string, responderName: string) => void
  addInternalNote: (reportId: string, author: string, text: string) => void
  updateShelterResource: (id: ShelterResourceItem['id'], quantity: number) => void
  createSighting: (input: CreateSightingInput) => AnimalSighting
  createHazard: (input: CreateHazardInput) => CommunityHazard
  resolveHazard: (hazardId: string) => void
  createStation: (input: CreateStationInput) => FeedingStation
  markStationServiced: (stationId: string) => void
  resetSampleData: () => void
}

function normalizeStatus(status: string): ReportStatus {
  if (status === 'pending') return 'submitted'
  if (status === 'sheltered') return 'rescued'
  if (
    status === 'submitted' ||
    status === 'under_review' ||
    status === 'accepted' ||
    status === 'en_route' ||
    status === 'rescued' ||
    status === 'closed' ||
    status === 'declined'
  ) {
    return status
  }
  return 'submitted'
}

function normalizeReport(raw: RescueReport): RescueReport {
  const status = normalizeStatus(raw.status)
  const history = Array.isArray(raw.statusHistory) && raw.statusHistory.length > 0
    ? raw.statusHistory.map((h) => ({ ...h, status: normalizeStatus(h.status) }))
    : [{ status, at: raw.createdAt, publicNote: STATUS_LABELS[status] }]
  return {
    ...raw,
    status,
    statusHistory: history,
    photoPreviewUrl: undefined,
  }
}

function loadInitial(): PersistedSlice {
  const saved = readJson<Partial<PersistedSlice> | null>(STORAGE_KEY, null)
  if (!saved || !Array.isArray(saved.reports)) {
    return {
      reports: INITIAL_REPORTS,
      volunteers: INITIAL_VOLUNTEERS,
      shelterResources: INITIAL_SHELTER_RESOURCES,
      sightings: INITIAL_SIGHTINGS,
      hazards: INITIAL_HAZARDS,
      stations: INITIAL_STATIONS,
      showSampleData: true,
    }
  }
  return {
    reports: saved.reports.map(normalizeReport),
    volunteers: Array.isArray(saved.volunteers) ? saved.volunteers : INITIAL_VOLUNTEERS,
    shelterResources: Array.isArray(saved.shelterResources)
      ? saved.shelterResources
      : INITIAL_SHELTER_RESOURCES,
    sightings: Array.isArray(saved.sightings) ? saved.sightings : INITIAL_SIGHTINGS,
    hazards: Array.isArray(saved.hazards) ? saved.hazards : INITIAL_HAZARDS,
    stations: Array.isArray(saved.stations) ? saved.stations : INITIAL_STATIONS,
    showSampleData: typeof saved.showSampleData === 'boolean' ? saved.showSampleData : true,
  }
}

const WarmPawsStoreContext = createContext<WarmPawsStoreValue | null>(null)

export function WarmPawsStoreProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<PersistedSlice>(loadInitial)

  // Save only compact metadata in localStorage. Photos live in IndexedDB (`imageRef`).
  useEffect(() => {
    const metadataOnly: PersistedSlice = {
      ...state,
      reports: state.reports.map(({ photoPreviewUrl: _omit, ...rest }) => {
        void _omit
        return rest
      }),
    }
    writeJson(STORAGE_KEY, metadataOnly)
  }, [state])

  const realReports = state.reports.filter((r) => !r.isSimulated)
  const sampleReports = state.reports.filter((r) => r.isSimulated)
  const realSightings = state.sightings.filter((s) => !s.isSimulated)
  const sampleSightings = state.sightings.filter((s) => s.isSimulated)
  const realHazards = state.hazards.filter((h) => !h.isSimulated)
  const sampleHazards = state.hazards.filter((h) => h.isSimulated)
  const realStations = state.stations.filter((st) => !st.isSimulated)
  const sampleStations = state.stations.filter((st) => st.isSimulated)

  const neighbourhoodRisks: NeighbourhoodRisk[] = BASE_NEIGHBOURHOODS.map((base) => {
    const openReportsForArea = state.reports.filter(
      (r) =>
        r.neighbourhood === base.name &&
        r.status !== 'rescued' &&
        r.status !== 'closed',
    ).length
    const sightingsForArea = state.sightings.filter(
      (s) => s.neighbourhood === base.name,
    ).length
    const activeVolsForArea = state.volunteers.filter(
      (v) => v.neighbourhood === base.name && v.availability === 'available',
    ).length

    return calculateNeighbourhoodRisk({
      id: base.id,
      name: base.name,
      coordinates: base.coordinates,
      radiusM: base.radiusM,
      tempC: base.tempC,
      windKph: base.windKph,
      openReports: Math.max(base.openReports - 1, 0) + openReportsForArea,
      shelterCapacity: base.shelterCapacity,
      activeVolunteers: Math.max(activeVolsForArea, 1),
      recentSightings: Math.max(base.recentSightings - 1, 0) + sightingsForArea,
      unmetNeeds: base.unmetNeeds,
    })
  }).sort((a, b) => b.overallScore - a.overallScore)

  const getReportById = (id: string): RescueReport | undefined => {
    const target = id.trim().toUpperCase()
    return state.reports.find((r) => r.id.toUpperCase() === target)
  }

  const createReport = (input: CreateReportInput): RescueReport => {
    const now = new Date().toISOString()
    const urgency = calculateUrgency({
      conditions: input.conditions,
      ambientTempC: input.ambientTempC,
      windKph: input.windKph,
      species: input.species,
    })

    const id = buildCaseId(realReports.length)

    const report: RescueReport = {
      id,
      createdAt: now,
      updatedAt: now,
      neighbourhood: input.neighbourhood,
      locationLabel: input.locationLabel,
      coordinates: input.coordinates,
      reporterLocation: input.reporterLocation,
      species: input.species,
      speciesConfirmedByHuman: input.speciesConfirmedByHuman,
      speciesSuggestion: input.speciesSuggestion,
      conditions: input.conditions,
      notes: input.notes,
      ambientTempC: input.ambientTempC,
      windKph: input.windKph,
      imageRef: input.imageRef,
      photoFileName: input.photoFileName,
      urgency,
      status: 'submitted',
      statusHistory: [
        {
          status: 'submitted',
          at: now,
          publicNote: 'Report submitted and waiting for shelter review.',
        },
      ],
      internalNotes: [],
      reporterContact: input.reporterContact,
      syncState:
        typeof navigator !== 'undefined' && !navigator.onLine ? 'queued_offline' : 'demo_local',
      isSimulated: false,
    }

    setState((prev) => ({
      ...prev,
      reports: [report, ...prev.reports],
    }))
    return report
  }

  const updateReportStatus = (
    reportId: string,
    status: ReportStatus,
    options?: {
      publicNote?: string
      shelterName?: string
      responderName?: string
      outcomeSummary?: string
    },
  ) => {
    const now = new Date().toISOString()
    setState((prev) => ({
      ...prev,
      reports: prev.reports.map((report) => {
        if (report.id !== reportId) return report
        const defaultNote: Record<ReportStatus, string> = {
          submitted: 'Waiting for shelter review.',
          under_review: 'Being reviewed by the shelter team.',
          accepted: 'Accepted by shelter team.',
          en_route: 'Rescue team is on the way.',
          rescued: 'Animal has been brought safely into shelter care.',
          closed: 'Case closed.',
          declined: 'Unable to take this case; available for another shelter.',
        }
        return {
          ...report,
          status,
          updatedAt: now,
          assignedShelterName:
            status === 'declined' || status === 'submitted'
              ? undefined
              : (options?.shelterName ?? report.assignedShelterName),
          assignedResponderName:
            status === 'declined' || status === 'submitted'
              ? undefined
              : (options?.responderName ?? report.assignedResponderName),
          outcomeSummary: options?.outcomeSummary ?? report.outcomeSummary,
          statusHistory: [
            ...report.statusHistory,
            {
              status,
              at: now,
              publicNote: options?.publicNote?.trim() || defaultNote[status],
              actorLabel: options?.shelterName,
            },
          ],
        }
      }),
    }))
  }

  const assignResponder = (reportId: string, responderName: string) => {
    const trimmed = responderName.trim()
    setState((prev) => ({
      ...prev,
      reports: prev.reports.map((report) =>
        report.id === reportId
          ? {
              ...report,
              assignedResponderName: trimmed || undefined,
              updatedAt: new Date().toISOString(),
            }
          : report,
      ),
    }))
  }

  const addInternalNote = (reportId: string, author: string, text: string) => {
    const trimmed = text.trim()
    if (!trimmed) return
    const now = new Date().toISOString()
    setState((prev) => ({
      ...prev,
      reports: prev.reports.map((report) =>
        report.id === reportId
          ? {
              ...report,
              internalNotes: [
                ...(report.internalNotes ?? []),
                {
                  id: `note-${Date.now()}`,
                  at: now,
                  author,
                  text: trimmed,
                },
              ],
            }
          : report,
      ),
    }))
  }

  const updateShelterResource = (id: ShelterResourceItem['id'], quantity: number) => {
    setState((prev) => ({
      ...prev,
      shelterResources: prev.shelterResources.map((item) =>
        item.id === id ? { ...item, quantity: Math.max(0, Math.min(999, quantity)) } : item,
      ),
    }))
  }

  const createSighting = (input: CreateSightingInput): AnimalSighting => {
    const sighting: AnimalSighting = {
      id: `SIG-${400 + realSightings.length + 1}`,
      createdAt: new Date().toISOString(),
      ...input,
      isSimulated: false,
    }
    setState((prev) => ({
      ...prev,
      sightings: [sighting, ...prev.sightings],
    }))
    return sighting
  }

  const createHazard = (input: CreateHazardInput): CommunityHazard => {
    const hazard: CommunityHazard = {
      id: `HAZ-${500 + realHazards.length + 1}`,
      createdAt: new Date().toISOString(),
      ...input,
      verifiedReports: 1,
      resolved: false,
      isSimulated: false,
    }
    setState((prev) => ({
      ...prev,
      hazards: [hazard, ...prev.hazards],
    }))
    return hazard
  }

  const resolveHazard = (hazardId: string) => {
    setState((prev) => ({
      ...prev,
      hazards: prev.hazards.map((h) =>
        h.id === hazardId ? { ...h, resolved: !h.resolved } : h,
      ),
    }))
  }

  const createStation = (input: CreateStationInput): FeedingStation => {
    const station: FeedingStation = {
      id: `STN-${600 + realStations.length + 1}`,
      lastServicedAt: new Date().toISOString(),
      ...input,
      isSimulated: false,
    }
    setState((prev) => ({
      ...prev,
      stations: [station, ...prev.stations],
    }))
    return station
  }

  const markStationServiced = (stationId: string) => {
    const now = new Date().toISOString()
    setState((prev) => ({
      ...prev,
      stations: prev.stations.map((s) =>
        s.id === stationId ? { ...s, lastServicedAt: now, unmetNeed: undefined } : s,
      ),
    }))
  }

  const setShowSampleData = (show: boolean) => {
    setState((prev) => ({ ...prev, showSampleData: show }))
  }

  const resetSampleData = () => {
    setState({
      reports: INITIAL_REPORTS,
      volunteers: INITIAL_VOLUNTEERS,
      shelterResources: INITIAL_SHELTER_RESOURCES,
      sightings: INITIAL_SIGHTINGS,
      hazards: INITIAL_HAZARDS,
      stations: INITIAL_STATIONS,
      showSampleData: true,
    })
  }

  const value: WarmPawsStoreValue = {
    reports: state.reports,
    realReports,
    sampleReports,
    volunteers: state.volunteers,
    shelterResources: state.shelterResources,
    sightings: state.sightings,
    realSightings,
    sampleSightings,
    hazards: state.hazards,
    realHazards,
    sampleHazards,
    stations: state.stations,
    realStations,
    sampleStations,
    neighbourhoodRisks,
    showSampleData: state.showSampleData,
    setShowSampleData,
    getReportById,
    createReport,
    updateReportStatus,
    assignResponder,
    addInternalNote,
    updateShelterResource,
    createSighting,
    createHazard,
    resolveHazard,
    createStation,
    markStationServiced,
    resetSampleData,
  }

  return createElement(WarmPawsStoreContext.Provider, { value }, children)
}

export function useWarmPawsStore(): WarmPawsStoreValue {
  const ctx = useContext(WarmPawsStoreContext)
  if (!ctx) {
    throw new Error('useWarmPawsStore must be used inside WarmPawsStoreProvider')
  }
  return ctx
}
