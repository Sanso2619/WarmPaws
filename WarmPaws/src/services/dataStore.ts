import { createContext, useContext, useEffect, useState, type ReactNode, createElement } from 'react'
import { readJson, writeJson } from '@/lib/storage'
import {
  BASE_NEIGHBOURHOODS,
  INITIAL_HAZARDS,
  INITIAL_REPORTS,
  INITIAL_SIGHTINGS,
  INITIAL_VOLUNTEERS,
} from '@/services/mockData'
import { calculateNeighbourhoodRisk, calculateUrgency } from '@/services/riskEngine'
import type {
  AnimalCondition,
  AnimalSighting,
  CommunityHazard,
  Coordinates,
  HazardKind,
  HazardSeverity,
  NeighbourhoodRisk,
  ReportStatus,
  RescueReport,
  ResourceItem,
  Species,
  SpeciesSuggestion,
  VolunteerProfile,
} from '@/services/types'

const STORAGE_KEY = 'demo-store-v1'

interface PersistedSlice {
  reports: RescueReport[]
  volunteers: VolunteerProfile[]
  sightings: AnimalSighting[]
  hazards: CommunityHazard[]
  activeVolunteerId: string
}

export interface CreateReportInput {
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
  photoPreviewUrl?: string // Memory-only; stripped before localStorage write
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

interface WarmPawsStoreValue {
  reports: RescueReport[]
  volunteers: VolunteerProfile[]
  activeVolunteer: VolunteerProfile
  sightings: AnimalSighting[]
  hazards: CommunityHazard[]
  neighbourhoodRisks: NeighbourhoodRisk[]
  setActiveVolunteerId: (id: string) => void
  createReport: (input: CreateReportInput) => RescueReport
  updateReportStatus: (reportId: string, status: ReportStatus, volunteerId?: string) => void
  toggleVolunteerAvailability: (volunteerId: string, availability: VolunteerProfile['availability']) => void
  updateVolunteerResource: (volunteerId: string, item: ResourceItem, qty: number) => void
  createSighting: (input: CreateSightingInput) => AnimalSighting
  createHazard: (input: CreateHazardInput) => CommunityHazard
  resolveHazard: (hazardId: string) => void
  resetDemoData: () => void
}

function loadInitial(): PersistedSlice {
  const saved = readJson<Partial<PersistedSlice> | null>(STORAGE_KEY, null)
  if (!saved || !Array.isArray(saved.reports) || !Array.isArray(saved.volunteers)) {
    return {
      reports: INITIAL_REPORTS,
      volunteers: INITIAL_VOLUNTEERS,
      sightings: INITIAL_SIGHTINGS,
      hazards: INITIAL_HAZARDS,
      activeVolunteerId: INITIAL_VOLUNTEERS[0].id,
    }
  }
  return {
    reports: saved.reports,
    volunteers: saved.volunteers.length > 0 ? saved.volunteers : INITIAL_VOLUNTEERS,
    sightings: Array.isArray(saved.sightings) ? saved.sightings : INITIAL_SIGHTINGS,
    hazards: Array.isArray(saved.hazards) ? saved.hazards : INITIAL_HAZARDS,
    activeVolunteerId: saved.activeVolunteerId ?? INITIAL_VOLUNTEERS[0].id,
  }
}

const WarmPawsStoreContext = createContext<WarmPawsStoreValue | null>(null)

export function WarmPawsStoreProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<PersistedSlice>(loadInitial)

  // Persist SMALL metadata only — strictly strip in-memory photoPreviewUrl so
  // photos are never serialized into localStorage.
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

  const activeVolunteer =
    state.volunteers.find((v) => v.id === state.activeVolunteerId) ?? state.volunteers[0]

  // Recompute neighbourhood risk dynamically from current live demo state
  const neighbourhoodRisks: NeighbourhoodRisk[] = BASE_NEIGHBOURHOODS.map((base) => {
    const openReportsForArea = state.reports.filter(
      (r) =>
        r.neighbourhood === base.name &&
        r.status !== 'sheltered' &&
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

  const createReport = (input: CreateReportInput): RescueReport => {
    const now = new Date().toISOString()
    const urgency = calculateUrgency({
      conditions: input.conditions,
      ambientTempC: input.ambientTempC,
      windKph: input.windKph,
      species: input.species,
    })

    const nextNumber = 2042 + state.reports.length
    const report: RescueReport = {
      id: `WP-${nextNumber}`,
      createdAt: now,
      updatedAt: now,
      neighbourhood: input.neighbourhood,
      locationLabel: input.locationLabel,
      coordinates: input.coordinates,
      species: input.species,
      speciesConfirmedByHuman: input.speciesConfirmedByHuman,
      speciesSuggestion: input.speciesSuggestion,
      conditions: input.conditions,
      notes: input.notes,
      ambientTempC: input.ambientTempC,
      windKph: input.windKph,
      photoFileName: input.photoFileName,
      photoPreviewUrl: input.photoPreviewUrl,
      urgency,
      status: 'pending',
      reporterContact: input.reporterContact,
      syncState: typeof navigator !== 'undefined' && !navigator.onLine ? 'queued_offline' : 'demo_local',
      isSimulated: true,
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
    volunteerId?: string,
  ) => {
    const now = new Date().toISOString()
    setState((prev) => ({
      ...prev,
      reports: prev.reports.map((report) => {
        if (report.id !== reportId) return report
        return {
          ...report,
          status,
          assignedVolunteerId:
            status === 'declined' ? undefined : (volunteerId ?? report.assignedVolunteerId),
          updatedAt: now,
        }
      }),
    }))
  }

  const toggleVolunteerAvailability = (
    volunteerId: string,
    availability: VolunteerProfile['availability'],
  ) => {
    setState((prev) => ({
      ...prev,
      volunteers: prev.volunteers.map((v) =>
        v.id === volunteerId ? { ...v, availability } : v,
      ),
    }))
  }

  const updateVolunteerResource = (
    volunteerId: string,
    item: ResourceItem,
    qty: number,
  ) => {
    setState((prev) => ({
      ...prev,
      volunteers: prev.volunteers.map((v) =>
        v.id === volunteerId
          ? {
              ...v,
              resources: {
                ...v.resources,
                [item]: Math.max(0, Math.min(99, qty)),
              },
            }
          : v,
      ),
    }))
  }

  const createSighting = (input: CreateSightingInput): AnimalSighting => {
    const sighting: AnimalSighting = {
      id: `SIG-${304 + state.sightings.length}`,
      createdAt: new Date().toISOString(),
      ...input,
      isSimulated: true,
    }
    setState((prev) => ({
      ...prev,
      sightings: [sighting, ...prev.sightings],
    }))
    return sighting
  }

  const createHazard = (input: CreateHazardInput): CommunityHazard => {
    const hazard: CommunityHazard = {
      id: `HAZ-${405 + state.hazards.length}`,
      createdAt: new Date().toISOString(),
      ...input,
      verifiedReports: 1,
      resolved: false,
      isSimulated: true,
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

  const setActiveVolunteerId = (id: string) => {
    setState((prev) => ({ ...prev, activeVolunteerId: id }))
  }

  const resetDemoData = () => {
    setState({
      reports: INITIAL_REPORTS,
      volunteers: INITIAL_VOLUNTEERS,
      sightings: INITIAL_SIGHTINGS,
      hazards: INITIAL_HAZARDS,
      activeVolunteerId: INITIAL_VOLUNTEERS[0].id,
    })
  }

  const value: WarmPawsStoreValue = {
    reports: state.reports,
    volunteers: state.volunteers,
    activeVolunteer,
    sightings: state.sightings,
    hazards: state.hazards,
    neighbourhoodRisks,
    setActiveVolunteerId,
    createReport,
    updateReportStatus,
    toggleVolunteerAvailability,
    updateVolunteerResource,
    createSighting,
    createHazard,
    resolveHazard,
    resetDemoData,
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
