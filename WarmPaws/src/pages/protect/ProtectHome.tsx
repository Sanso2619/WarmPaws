import { useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, ArrowRight, CheckCircle2, Droplets, Eye, MapPin } from 'lucide-react'
import { DemoDataBanner } from '@/components/common/DemoDataBanner'
import {
  InteractiveMap,
  type MapFocusRequest,
  type MapPin as MapPinData,
} from '@/components/common/InteractiveMap'
import { env } from '@/config/env'
import { useGeolocation } from '@/hooks/useGeolocation'
import { useWarmPawsStore } from '@/services/dataStore'
import { formatClockTime, formatCoords, getFreshnessLabel } from '@/services/geo'
import { SAMPLE_AREA_CENTER } from '@/services/mockData'
import {
  HAZARD_LABELS,
  SPECIES_LABELS,
  STATION_LABELS,
  type Coordinates,
  type HazardKind,
  type HazardSeverity,
  type Species,
  type StationKind,
} from '@/services/types'

export default function ProtectHome() {
  const {
    realSightings,
    sampleSightings,
    realHazards,
    sampleHazards,
    realStations,
    sampleStations,
    showSampleData,
    createSighting,
    createHazard,
    resolveHazard,
    createStation,
    markStationServiced,
  } = useWarmPawsStore()
  const geo = useGeolocation()
  const focusSeqRef = useRef(0)
  const [focusRequest, setFocusRequest] = useState<MapFocusRequest | null>(null)

  const [activeTab, setActiveTab] = useState<'sightings' | 'hazards' | 'stations'>('sightings')
  const [speciesFilter, setSpeciesFilter] = useState<'all' | Species>('all')
  const [formTab, setFormTab] = useState<'sighting' | 'hazard' | 'station'>('sighting')

  const [pinCoords, setPinCoords] = useState<Coordinates | null>(null)
  const [pinError, setPinError] = useState<string | null>(null)
  const [locality, setLocality] = useState('')
  const [locationLabel, setLocationLabel] = useState('')
  const [feedback, setFeedback] = useState<string | null>(null)

  // Sighting form
  const [sigSpecies, setSigSpecies] = useState<Species>('dog')
  const [sigCount, setSigCount] = useState(1)
  const [sigSummary, setSigSummary] = useState('')
  const [shelterNearby, setShelterNearby] = useState(false)

  // Hazard form
  const [hazKind, setHazKind] = useState<HazardKind>('high_speed_road')
  const [hazSeverity, setHazSeverity] = useState<HazardSeverity>('high')
  const [hazDesc, setHazDesc] = useState('')

  // Station form
  const [stationName, setStationName] = useState('')
  const [stationKind, setStationKind] = useState<StationKind>('feeding')
  const [stationResources, setStationResources] = useState('')
  const [stationNeed, setStationNeed] = useState('')

  const flyTo = (center: Coordinates, zoom: number) => {
    focusSeqRef.current += 1
    setFocusRequest({ center, zoom, seq: focusSeqRef.current })
  }

  const handleLocate = () => {
    if (geo.coords) {
      flyTo(geo.coords, 13)
      return
    }
    geo.requestLocation((coords) => flyTo(coords, 13))
  }

  const allSightings = showSampleData ? [...realSightings, ...sampleSightings] : realSightings
  const filteredSightings =
    speciesFilter === 'all'
      ? allSightings
      : allSightings.filter((s) => s.species === speciesFilter)
  const allHazards = showSampleData ? [...realHazards, ...sampleHazards] : realHazards
  const allStations = showSampleData ? [...realStations, ...sampleStations] : realStations

  const pins: MapPinData[] = [
    ...allHazards
      .filter((h) => !h.resolved)
      .map((h) => ({
        id: h.id,
        position: h.coordinates,
        title: `Hazard: ${HAZARD_LABELS[h.kind]}`,
        subtitle: `${h.locationLabel} (${h.severity})`,
        timestampLabel: getFreshnessLabel(h.createdAt).label,
        tone: 'rescue' as const,
        isSimulated: h.isSimulated,
      })),
    ...filteredSightings.map((s) => ({
      id: s.id,
      position: s.coordinates,
      title: `Sighting: ${s.count} × ${SPECIES_LABELS[s.species]}`,
      subtitle: s.locationLabel,
      timestampLabel: getFreshnessLabel(s.createdAt).label,
      tone: 'ice' as const,
      isSimulated: s.isSimulated,
    })),
    ...allStations.map((st) => ({
      id: st.id,
      position: st.coordinates,
      title: `${STATION_LABELS[st.kind]}: ${st.name}`,
      subtitle: st.resourcesAvailable,
      timestampLabel: `Serviced ${getFreshnessLabel(st.lastServicedAt).label.toLowerCase()}`,
      tone: 'forest' as const,
      isSimulated: st.isSimulated,
    })),
  ]

  const requirePin = (): Coordinates | null => {
    if (!pinCoords) {
      setPinError('Click on the map first to mark the spot.')
      return null
    }
    setPinError(null)
    return pinCoords
  }

  const handleSightingSubmit = (e: FormEvent) => {
    e.preventDefault()
    const coords = requirePin()
    if (!coords) return
    createSighting({
      species: sigSpecies,
      count: sigCount,
      neighbourhood: locality.trim() || 'Community area',
      locationLabel: locationLabel.trim() || formatCoords(coords),
      coordinates: coords,
      summary: sigSummary.trim() || 'Observed outdoors during winter.',
      shelterNearby,
    })
    setLocationLabel('')
    setSigSummary('')
    setActiveTab('sightings')
    setFeedback('Sighting added. Note: past sightings do not confirm current live presence.')
  }

  const handleHazardSubmit = (e: FormEvent) => {
    e.preventDefault()
    const coords = requirePin()
    if (!coords) return
    createHazard({
      kind: hazKind,
      severity: hazSeverity,
      neighbourhood: locality.trim() || 'Community area',
      locationLabel: locationLabel.trim() || formatCoords(coords),
      coordinates: coords,
      description: hazDesc.trim() || HAZARD_LABELS[hazKind],
    })
    setLocationLabel('')
    setHazDesc('')
    setActiveTab('hazards')
    setFeedback('Road or safety hazard logged on the community map.')
  }

  const handleStationSubmit = (e: FormEvent) => {
    e.preventDefault()
    const coords = requirePin()
    if (!coords) return
    createStation({
      name: stationName.trim() || 'Community care point',
      kind: stationKind,
      neighbourhood: locality.trim() || 'Community area',
      locationLabel: locationLabel.trim() || formatCoords(coords),
      coordinates: coords,
      resourcesAvailable: stationResources.trim() || 'Water bowls and dry mat',
      unmetNeed: stationNeed.trim() || undefined,
    })
    setStationName('')
    setLocationLabel('')
    setStationResources('')
    setStationNeed('')
    setActiveTab('stations')
    setFeedback('Feeding or water station added to the map.')
  }

  return (
    <div className="space-y-12">
      <header className="flex flex-col justify-between gap-6 border-b hairline-rule pb-8 md:flex-row md:items-end">
        <div className="max-w-2xl">
          <p className="m-0 text-xs font-semibold uppercase tracking-[0.16em] text-ice-600">
            Community Protection
          </p>
          <h1 className="font-editorial m-0 mt-2 text-[clamp(2.2rem,4.2vw,3.4rem)] font-normal leading-[1.07] text-charcoal-900">
            Explore sightings, hazards &amp; care stations
          </h1>
          <p className="mb-0 mt-3 text-base leading-relaxed text-charcoal-700">
            Track recent winter sightings, mark unsafe crossings, and check where community food,
            water, and shelter boxes need care.
          </p>
        </div>

        <Link
          to="/safety"
          className="inline-flex w-fit items-center gap-1.5 text-sm font-semibold text-forest-800 no-underline hover:text-rescue-600 hover:underline"
        >
          Morning vehicle checklist
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </header>

      {feedback && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-forest-200 bg-forest-100/80 px-5 py-3.5 text-sm text-forest-900"
        >
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-forest-700" aria-hidden="true" />
            <span>{feedback}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="cursor-pointer border-0 bg-transparent text-xs font-semibold text-forest-800 underline"
          >
            Dismiss
          </button>
        </div>
      )}

      <DemoDataBanner
        demoCount={sampleSightings.length + sampleHazards.length + sampleStations.length}
        label="community records"
        onViewSampleArea={() => flyTo(SAMPLE_AREA_CENTER, 12)}
      />

      {/* Map & Add Entry Side-by-Side */}
      <div className="grid gap-8 lg:grid-cols-12">
        <div className="space-y-3 lg:col-span-7">
          <InteractiveMap
            initialCenter={geo.coords ?? env.map.defaultCenter}
            initialZoom={geo.coords ? 12 : env.map.defaultZoom}
            focusRequest={focusRequest}
            heightClass="h-[480px]"
            pins={pins}
            userLocation={geo.coords}
            selectedPosition={pinCoords}
            selectedLabel="Location for new entry"
            onSelectPosition={(c) => {
              setPinCoords(c)
              setPinError(null)
            }}
            onRequestRecenter={handleLocate}
            recenterLoading={geo.status === 'loading'}
            onViewSampleArea={
              showSampleData ? () => flyTo(SAMPLE_AREA_CENTER, 12) : undefined
            }
            showSampleLegend={showSampleData}
            caption="Blue: sightings · Orange: hazards · Green: stations"
          />
          {geo.message && <p className="m-0 text-xs text-charcoal-600">{geo.message}</p>}
        </div>

        <section className="rounded-2xl border hairline-rule bg-ivory-50 p-6 lg:col-span-5">
          <div className="mb-5 grid grid-cols-3 gap-1 rounded-full bg-ivory-200 p-1">
            {(
              [
                ['sighting', 'Sighting', Eye],
                ['hazard', 'Hazard', AlertTriangle],
                ['station', 'Station', Droplets],
              ] as const
            ).map(([key, label, Icon]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFormTab(key)}
                className={[
                  'inline-flex min-h-9 cursor-pointer items-center justify-center gap-1 rounded-full border-0 px-2 text-xs font-semibold transition-colors',
                  formTab === key
                    ? 'bg-forest-800 text-ivory-50'
                    : 'bg-transparent text-charcoal-700',
                ].join(' ')}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                {label}
              </button>
            ))}
          </div>

          <p className="m-0 mb-4 rounded-lg bg-ivory-200/70 px-3 py-2 text-xs text-charcoal-700">
            {pinCoords ? (
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="h-3.5 w-3.5 text-rescue-600" aria-hidden="true" />
                Pin set at <strong className="font-mono">{formatCoords(pinCoords)}</strong>
              </span>
            ) : (
              'Click anywhere on the map first to place the spot.'
            )}
          </p>
          {pinError && (
            <p role="alert" className="m-0 mb-3 text-xs font-medium text-rescue-700">
              {pinError}
            </p>
          )}

          {formTab === 'sighting' && (
            <form onSubmit={handleSightingSubmit} className="space-y-3.5">
              <div className="grid grid-cols-2 gap-3">
                <label className="flex flex-col gap-1 text-xs font-medium text-charcoal-700">
                  Animal type
                  <select
                    value={sigSpecies}
                    onChange={(e) => setSigSpecies(e.target.value as Species)}
                    className="rounded-lg border hairline-rule bg-ivory-100 px-3 py-2 text-sm text-charcoal-900"
                  >
                    {(Object.keys(SPECIES_LABELS) as Species[]).map((sp) => (
                      <option key={sp} value={sp}>
                        {SPECIES_LABELS[sp]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-xs font-medium text-charcoal-700">
                  Count
                  <input
                    type="number"
                    min={1}
                    max={30}
                    value={sigCount}
                    onChange={(e) => setSigCount(Math.max(1, Number(e.target.value)))}
                    className="rounded-lg border hairline-rule bg-ivory-100 px-3 py-2 text-sm text-charcoal-900"
                  />
                </label>
              </div>
              <label className="flex flex-col gap-1 text-xs font-medium text-charcoal-700">
                Area or neighbourhood
                <input
                  type="text"
                  value={locality}
                  onChange={(e) => setLocality(e.target.value)}
                  placeholder="Area name"
                  className="rounded-lg border hairline-rule bg-ivory-100 px-3 py-2 text-sm text-charcoal-900"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs font-medium text-charcoal-700">
                Landmark
                <input
                  type="text"
                  value={locationLabel}
                  onChange={(e) => setLocationLabel(e.target.value)}
                  placeholder="Park entrance, market lane…"
                  className="rounded-lg border hairline-rule bg-ivory-100 px-3 py-2 text-sm text-charcoal-900"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs font-medium text-charcoal-700">
                Observation note
                <textarea
                  rows={2}
                  value={sigSummary}
                  onChange={(e) => setSigSummary(e.target.value)}
                  placeholder="What did you notice?"
                  className="rounded-lg border hairline-rule bg-ivory-100 px-3 py-2 text-sm text-charcoal-900"
                />
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-xs text-charcoal-700">
                <input
                  type="checkbox"
                  checked={shelterNearby}
                  onChange={(e) => setShelterNearby(e.target.checked)}
                  className="h-4 w-4 accent-forest-800"
                />
                Dry shelter is nearby
              </label>
              <button
                type="submit"
                className="min-h-11 w-full cursor-pointer rounded-full bg-forest-800 px-4 py-2.5 text-sm font-semibold text-ivory-50 hover:bg-forest-900"
              >
                Add sighting
              </button>
            </form>
          )}

          {formTab === 'hazard' && (
            <form onSubmit={handleHazardSubmit} className="space-y-3.5">
              <label className="flex flex-col gap-1 text-xs font-medium text-charcoal-700">
                Hazard type
                <select
                  value={hazKind}
                  onChange={(e) => setHazKind(e.target.value as HazardKind)}
                  className="rounded-lg border hairline-rule bg-ivory-100 px-3 py-2 text-sm text-charcoal-900"
                >
                  {(Object.keys(HAZARD_LABELS) as HazardKind[]).map((kind) => (
                    <option key={kind} value={kind}>
                      {HAZARD_LABELS[kind]}
                    </option>
                  ))}
                </select>
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="flex flex-col gap-1 text-xs font-medium text-charcoal-700">
                  Priority
                  <select
                    value={hazSeverity}
                    onChange={(e) => setHazSeverity(e.target.value as HazardSeverity)}
                    className="rounded-lg border hairline-rule bg-ivory-100 px-3 py-2 text-sm text-charcoal-900"
                  >
                    <option value="high">High</option>
                    <option value="medium">Medium</option>
                    <option value="low">Low</option>
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-xs font-medium text-charcoal-700">
                  Area name
                  <input
                    type="text"
                    value={locality}
                    onChange={(e) => setLocality(e.target.value)}
                    placeholder="Area"
                    className="rounded-lg border hairline-rule bg-ivory-100 px-3 py-2 text-sm text-charcoal-900"
                  />
                </label>
              </div>
              <label className="flex flex-col gap-1 text-xs font-medium text-charcoal-700">
                Landmark
                <input
                  type="text"
                  value={locationLabel}
                  onChange={(e) => setLocationLabel(e.target.value)}
                  placeholder="Road crossing, parking bay…"
                  className="rounded-lg border hairline-rule bg-ivory-100 px-3 py-2 text-sm text-charcoal-900"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs font-medium text-charcoal-700">
                Details
                <textarea
                  rows={2}
                  value={hazDesc}
                  onChange={(e) => setHazDesc(e.target.value)}
                  placeholder="Peak times or what to watch for…"
                  className="rounded-lg border hairline-rule bg-ivory-100 px-3 py-2 text-sm text-charcoal-900"
                />
              </label>
              <button
                type="submit"
                className="min-h-11 w-full cursor-pointer rounded-full bg-rescue-600 px-4 py-2.5 text-sm font-semibold text-ivory-50 hover:bg-rescue-700"
              >
                Report hazard
              </button>
            </form>
          )}

          {formTab === 'station' && (
            <form onSubmit={handleStationSubmit} className="space-y-3.5">
              <label className="flex flex-col gap-1 text-xs font-medium text-charcoal-700">
                Station name
                <input
                  type="text"
                  value={stationName}
                  onChange={(e) => setStationName(e.target.value)}
                  placeholder="e.g. East Park Water Point"
                  className="rounded-lg border hairline-rule bg-ivory-100 px-3 py-2 text-sm text-charcoal-900"
                />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="flex flex-col gap-1 text-xs font-medium text-charcoal-700">
                  Type
                  <select
                    value={stationKind}
                    onChange={(e) => setStationKind(e.target.value as StationKind)}
                    className="rounded-lg border hairline-rule bg-ivory-100 px-3 py-2 text-sm text-charcoal-900"
                  >
                    {(Object.keys(STATION_LABELS) as StationKind[]).map((kind) => (
                      <option key={kind} value={kind}>
                        {STATION_LABELS[kind]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-xs font-medium text-charcoal-700">
                  Area name
                  <input
                    type="text"
                    value={locality}
                    onChange={(e) => setLocality(e.target.value)}
                    placeholder="Area"
                    className="rounded-lg border hairline-rule bg-ivory-100 px-3 py-2 text-sm text-charcoal-900"
                  />
                </label>
              </div>
              <label className="flex flex-col gap-1 text-xs font-medium text-charcoal-700">
                Landmark
                <input
                  type="text"
                  value={locationLabel}
                  onChange={(e) => setLocationLabel(e.target.value)}
                  placeholder="Beside gate or shaded wall…"
                  className="rounded-lg border hairline-rule bg-ivory-100 px-3 py-2 text-sm text-charcoal-900"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs font-medium text-charcoal-700">
                Supplies currently available
                <input
                  type="text"
                  value={stationResources}
                  onChange={(e) => setStationResources(e.target.value)}
                  placeholder="e.g. Clean bowls, dry mats"
                  className="rounded-lg border hairline-rule bg-ivory-100 px-3 py-2 text-sm text-charcoal-900"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs font-medium text-charcoal-700">
                Unmet need (optional)
                <input
                  type="text"
                  value={stationNeed}
                  onChange={(e) => setStationNeed(e.target.value)}
                  placeholder="e.g. Spare wool blanket needed"
                  className="rounded-lg border hairline-rule bg-ivory-100 px-3 py-2 text-sm text-charcoal-900"
                />
              </label>
              <button
                type="submit"
                className="min-h-11 w-full cursor-pointer rounded-full bg-forest-800 px-4 py-2.5 text-sm font-semibold text-ivory-50 hover:bg-forest-900"
              >
                Add care station
              </button>
            </form>
          )}
        </section>
      </div>

      {/* Tabbed Community Lists */}
      <section className="space-y-6 border-t hairline-rule pt-10">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap gap-2">
            {(
              [
                ['sightings', `Sightings (${filteredSightings.length})`],
                ['hazards', `Road Hazards (${allHazards.length})`],
                ['stations', `Feeding & Water (${allStations.length})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setActiveTab(key)}
                className={[
                  'min-h-10 cursor-pointer rounded-full border px-4 py-2 text-sm font-medium transition-colors',
                  activeTab === key
                    ? 'border-forest-800 bg-forest-800 text-ivory-50'
                    : 'border-charcoal-900/15 bg-ivory-50 text-charcoal-700 hover:bg-ivory-200',
                ].join(' ')}
              >
                {label}
              </button>
            ))}
          </div>

          {activeTab === 'sightings' && (
            <label className="flex items-center gap-2 text-xs font-medium text-charcoal-600">
              <span>Filter by animal:</span>
              <select
                value={speciesFilter}
                onChange={(e) => setSpeciesFilter(e.target.value as 'all' | Species)}
                className="rounded-full border hairline-rule bg-ivory-50 px-3 py-1.5 text-xs text-charcoal-900"
              >
                <option value="all">All types</option>
                {(Object.keys(SPECIES_LABELS) as Species[]).map((sp) => (
                  <option key={sp} value={sp}>
                    {SPECIES_LABELS[sp]}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>

        {activeTab === 'sightings' && (
          <div className="space-y-2">
            <p className="m-0 text-xs text-charcoal-500">
              Sightings show when an animal was observed—they do not confirm live presence.
            </p>
            {filteredSightings.length === 0 ? (
              <p className="rounded-xl border hairline-rule bg-ivory-50 p-6 text-sm text-charcoal-600">
                No sightings match your filter.
              </p>
            ) : (
              <ul className="m-0 list-none divide-y divide-charcoal-900/12 p-0">
                {filteredSightings.map((sig) => (
                  <li key={sig.id} className="grid gap-2 py-5 md:grid-cols-12 md:items-baseline">
                    <div className="md:col-span-3">
                      <span className="font-editorial text-xl text-charcoal-900">
                        {sig.count} × {SPECIES_LABELS[sig.species]}
                      </span>
                      {sig.isSimulated && (
                        <span className="ml-2 rounded bg-ivory-200 px-1.5 py-0.5 text-[10px] font-medium text-charcoal-700">
                          Sample
                        </span>
                      )}
                    </div>
                    <div className="md:col-span-6">
                      <p className="m-0 text-sm font-medium text-charcoal-900">
                        {sig.neighbourhood} — {sig.locationLabel}
                      </p>
                      <p className="m-0 mt-0.5 text-sm text-charcoal-600">{sig.summary}</p>
                    </div>
                    <div className="text-xs text-charcoal-500 md:col-span-3 md:text-right">
                      <div>{getFreshnessLabel(sig.createdAt).label}</div>
                      <div className="mt-0.5">
                        {sig.shelterNearby ? 'Shelter nearby' : 'No cover noted'}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {activeTab === 'hazards' && (
          <ul className="m-0 list-none divide-y divide-charcoal-900/12 p-0">
            {allHazards.map((hazard) => (
              <li
                key={hazard.id}
                className="flex flex-col justify-between gap-4 py-5 md:flex-row md:items-center"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-editorial text-xl text-charcoal-900">
                      {HAZARD_LABELS[hazard.kind]}
                    </span>
                    <span
                      className={[
                        'rounded-full px-2.5 py-0.5 text-xs font-medium capitalize',
                        hazard.resolved
                          ? 'bg-forest-100 text-forest-800'
                          : hazard.severity === 'high'
                            ? 'bg-rescue-100 text-rescue-900'
                            : 'bg-ice-100 text-ice-900',
                      ].join(' ')}
                    >
                      {hazard.resolved ? 'Resolved' : `${hazard.severity} priority`}
                    </span>
                    {hazard.isSimulated && (
                      <span className="rounded bg-ivory-200 px-1.5 py-0.5 text-[10px] font-medium text-charcoal-700">
                        Sample
                      </span>
                    )}
                  </div>
                  <p className="m-0 text-sm text-charcoal-700">
                    {hazard.neighbourhood} — {hazard.locationLabel}
                  </p>
                  <p className="m-0 text-sm text-charcoal-600">{hazard.description}</p>
                  <p className="m-0 text-xs text-charcoal-500">
                    {getFreshnessLabel(hazard.createdAt).label} ({formatClockTime(hazard.createdAt)})
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => resolveHazard(hazard.id)}
                  className="min-h-9 w-fit shrink-0 cursor-pointer rounded-full border hairline-rule bg-ivory-50 px-4 py-1.5 text-xs font-semibold text-charcoal-800 hover:bg-ivory-200"
                >
                  {hazard.resolved ? 'Reopen' : 'Mark resolved'}
                </button>
              </li>
            ))}
          </ul>
        )}

        {activeTab === 'stations' && (
          <ul className="m-0 list-none divide-y divide-charcoal-900/12 p-0">
            {allStations.map((station) => (
              <li
                key={station.id}
                className="flex flex-col justify-between gap-4 py-5 md:flex-row md:items-center"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-editorial text-xl text-charcoal-900">
                      {station.name}
                    </span>
                    <span className="rounded-full bg-forest-100 px-2.5 py-0.5 text-xs font-medium text-forest-800">
                      {STATION_LABELS[station.kind]}
                    </span>
                    {station.isSimulated && (
                      <span className="rounded bg-ivory-200 px-1.5 py-0.5 text-[10px] font-medium text-charcoal-700">
                        Sample
                      </span>
                    )}
                  </div>
                  <p className="m-0 text-sm text-charcoal-700">
                    {station.neighbourhood} — {station.locationLabel}
                  </p>
                  <p className="m-0 text-sm text-charcoal-600">
                    Available: {station.resourcesAvailable}
                  </p>
                  {station.unmetNeed && (
                    <p className="m-0 text-sm font-medium text-rescue-700">
                      Needs attention: {station.unmetNeed}
                    </p>
                  )}
                  <p className="m-0 text-xs text-charcoal-500">
                    Last serviced {getFreshnessLabel(station.lastServicedAt).label.toLowerCase()}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    markStationServiced(station.id)
                    setFeedback(`Marked "${station.name}" as freshly serviced.`)
                  }}
                  className="min-h-9 w-fit shrink-0 cursor-pointer rounded-full border border-forest-200 bg-forest-100 px-4 py-1.5 text-xs font-semibold text-forest-900 hover:bg-forest-200"
                >
                  Mark serviced
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
