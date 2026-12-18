import { useState, type FormEvent } from 'react'
import { AlertTriangle, CheckCircle2, Eye, Shield } from 'lucide-react'
import { InteractiveMap, type MapPin } from '@/components/common/InteractiveMap'
import { useWarmPawsStore } from '@/services/dataStore'
import { timeAgo } from '@/services/geo'
import { DEMO_CITY_CENTER } from '@/services/mockData'
import {
  HAZARD_LABELS,
  SPECIES_LABELS,
  type Coordinates,
  type HazardKind,
  type HazardSeverity,
  type Species,
} from '@/services/types'

const VEHICLE_CHECKS = [
  {
    id: 'tap',
    title: 'Tap firmly on the hood three times',
    detail: 'Startles resting kittens or small animals tucked near the warm radiator without harming them.',
  },
  {
    id: 'wheels',
    title: 'Check inside front and rear wheel arches',
    detail: 'Animals frequently perch directly on top of warm tyres after overnight drives.',
  },
  {
    id: 'under',
    title: 'Glance beneath the engine bay & exhaust',
    detail: 'Use your phone torch before sunrise or inside dimly lit parking bays.',
  },
  {
    id: 'pause',
    title: 'Pause 15 seconds & honk lightly before ignition',
    detail: 'Give waking animals time to exit safely before the engine spins up.',
  },
]

const NEIGHBOURHOODS = [
  'Lodhi Colony',
  'Okhla Industrial Area',
  'Sarai Kale Khan',
  'Hauz Khas Village',
  'Rohini Sector 7',
  'Connaught Place',
]

export default function ProtectHome() {
  const { sightings, hazards, createSighting, createHazard, resolveHazard } = useWarmPawsStore()
  const [checkedIds, setCheckedIds] = useState<string[]>([])
  const [formTab, setFormTab] = useState<'sighting' | 'hazard'>('sighting')
  const [pinCoords, setPinCoords] = useState<Coordinates>({
    lat: DEMO_CITY_CENTER.lat + 0.006,
    lng: DEMO_CITY_CENTER.lng - 0.004,
  })
  const [neighbourhood, setNeighbourhood] = useState(NEIGHBOURHOODS[0])
  const [locationLabel, setLocationLabel] = useState('')
  const [feedback, setFeedback] = useState<string | null>(null)

  // Sighting state
  const [sigSpecies, setSigSpecies] = useState<Species>('dog')
  const [sigCount, setSigCount] = useState(1)
  const [sigSummary, setSigSummary] = useState('')
  const [shelterNearby, setShelterNearby] = useState(false)

  // Hazard state
  const [hazKind, setHazKind] = useState<HazardKind>('engine_bay_zone')
  const [hazSeverity, setHazSeverity] = useState<HazardSeverity>('high')
  const [hazDesc, setHazDesc] = useState('')

  const toggleCheck = (id: string) => {
    setCheckedIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]))
  }

  const allChecked = checkedIds.length === VEHICLE_CHECKS.length

  const handleSightingSubmit = (e: FormEvent) => {
    e.preventDefault()
    createSighting({
      species: sigSpecies,
      count: sigCount,
      neighbourhood,
      locationLabel: locationLabel.trim() || `${neighbourhood} (map pin)`,
      coordinates: pinCoords,
      summary: sigSummary.trim() || 'Observed outdoors during winter conditions.',
      shelterNearby,
    })
    setLocationLabel('')
    setSigSummary('')
    setFeedback('Community sighting logged in demo mode. It now contributes to neighbourhood risk counts.')
  }

  const handleHazardSubmit = (e: FormEvent) => {
    e.preventDefault()
    createHazard({
      kind: hazKind,
      severity: hazSeverity,
      neighbourhood,
      locationLabel: locationLabel.trim() || `${neighbourhood} (map pin)`,
      coordinates: pinCoords,
      description: hazDesc.trim() || HAZARD_LABELS[hazKind],
    })
    setLocationLabel('')
    setHazDesc('')
    setFeedback('Community hazard recorded in demo mode and shown on the protection map.')
  }

  const pins: MapPin[] = [
    ...hazards
      .filter((h) => !h.resolved)
      .map((h) => ({
        id: h.id,
        position: h.coordinates,
        title: `Hazard: ${HAZARD_LABELS[h.kind]}`,
        subtitle: `${h.locationLabel} (${h.severity})`,
        tone: 'rescue' as const,
      })),
    ...sightings.map((s) => ({
      id: s.id,
      position: s.coordinates,
      title: `Sighting: ${s.count} ${SPECIES_LABELS[s.species]}`,
      subtitle: s.locationLabel,
      tone: 'ice' as const,
    })),
  ]

  return (
    <div className="space-y-12">
      <header className="border-b hairline-rule pb-8">
        <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-ice-600">
          03 · Protect
        </p>
        <div className="mt-3 flex flex-col justify-between gap-4 md:flex-row md:items-end">
          <h1 className="font-editorial m-0 text-[clamp(2rem,4vw,3.1rem)] font-normal leading-[1.08] text-charcoal-900">
            Prevention, sightings &amp; winter hazards
          </h1>
          <p className="m-0 max-w-sm text-xs leading-relaxed text-charcoal-500">
            Small morning habits prevent the most common winter injuries before a rescue call is
            ever needed.
          </p>
        </div>
      </header>

      {/* Cold-Morning Vehicle Safety Reminder Band */}
      <section className="rounded-lg border hairline-rule bg-forest-900 p-6 text-ivory-100 md:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-xl">
            <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-rescue-200">
              <Shield className="h-4 w-4" aria-hidden="true" />
              Vehicle Safety Reminder
            </div>
            <h2 className="font-editorial m-0 mt-2 text-2xl font-normal text-ivory-50 md:text-3xl">
              Before starting your engine on mornings below 10°C
            </h2>
          </div>
          <span
            className={[
              'rounded-full px-3 py-1 text-xs font-medium',
              allChecked
                ? 'bg-ivory-50 text-forest-900'
                : 'border border-ivory-100/25 text-ivory-100/80',
            ].join(' ')}
          >
            {allChecked
              ? 'All 4 checks complete'
              : `${checkedIds.length} of ${VEHICLE_CHECKS.length} checked`}
          </span>
        </div>

        <div className="mt-6 grid gap-3 sm:grid-cols-2">
          {VEHICLE_CHECKS.map((step) => {
            const done = checkedIds.includes(step.id)
            return (
              <button
                key={step.id}
                type="button"
                onClick={() => toggleCheck(step.id)}
                aria-pressed={done}
                className={[
                  'flex cursor-pointer items-start gap-3 rounded-lg border p-4 text-left transition-colors',
                  done
                    ? 'border-ivory-100/45 bg-forest-700/80'
                    : 'border-ivory-100/15 bg-forest-950/35 hover:bg-forest-800/70',
                ].join(' ')}
              >
                <CheckCircle2
                  className={[
                    'mt-0.5 h-4 w-4 shrink-0',
                    done ? 'text-rescue-200' : 'text-ivory-100/40',
                  ].join(' ')}
                  aria-hidden="true"
                />
                <span>
                  <span className="block text-sm font-medium text-ivory-50">{step.title}</span>
                  <span className="mt-1 block text-xs leading-relaxed text-ivory-100/70">
                    {step.detail}
                  </span>
                </span>
              </button>
            )
          })}
        </div>
      </section>

      {feedback && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-lg border border-forest-200 bg-forest-100/70 px-4 py-3 text-xs text-forest-900"
        >
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="cursor-pointer border-0 bg-transparent font-semibold text-forest-800 underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Map + Sighting/Hazard Logger */}
      <div className="grid gap-8 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <InteractiveMap
            center={DEMO_CITY_CENTER}
            zoom={11}
            heightClass="h-[440px]"
            pins={pins}
            selectedPosition={pinCoords}
            onSelectPosition={setPinCoords}
            caption="Orange pins: active hazards · Blue pins: sightings · Click map to place new entry"
          />
        </div>

        <section className="rounded-lg border hairline-rule bg-ivory-50 p-6 lg:col-span-5">
          <div className="mb-5 flex gap-1.5 rounded-full bg-ivory-200 p-1">
            <button
              type="button"
              onClick={() => setFormTab('sighting')}
              className={[
                'flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-full border-0 py-2 text-xs font-semibold transition-colors',
                formTab === 'sighting'
                  ? 'bg-forest-800 text-ivory-50'
                  : 'bg-transparent text-charcoal-700',
              ].join(' ')}
            >
              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
              Log sighting
            </button>
            <button
              type="button"
              onClick={() => setFormTab('hazard')}
              className={[
                'flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-full border-0 py-2 text-xs font-semibold transition-colors',
                formTab === 'hazard'
                  ? 'bg-rescue-600 text-ivory-50'
                  : 'bg-transparent text-charcoal-700',
              ].join(' ')}
            >
              <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
              Flag hazard
            </button>
          </div>

          {formTab === 'sighting' ? (
            <form onSubmit={handleSightingSubmit} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <label className="flex flex-col gap-1 text-xs font-medium text-charcoal-700">
                  Species
                  <select
                    value={sigSpecies}
                    onChange={(e) => setSigSpecies(e.target.value as Species)}
                    className="rounded-md border hairline-rule bg-ivory-100 px-3 py-2 text-sm text-charcoal-900"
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
                    max={25}
                    value={sigCount}
                    onChange={(e) => setSigCount(Math.max(1, Number(e.target.value)))}
                    className="rounded-md border hairline-rule bg-ivory-100 px-3 py-2 text-sm text-charcoal-900"
                  />
                </label>
              </div>

              <label className="flex flex-col gap-1 text-xs font-medium text-charcoal-700">
                Neighbourhood
                <select
                  value={neighbourhood}
                  onChange={(e) => setNeighbourhood(e.target.value)}
                  className="rounded-md border hairline-rule bg-ivory-100 px-3 py-2 text-sm text-charcoal-900"
                >
                  {NEIGHBOURHOODS.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1 text-xs font-medium text-charcoal-700">
                Landmark
                <input
                  type="text"
                  value={locationLabel}
                  onChange={(e) => setLocationLabel(e.target.value)}
                  placeholder="Park gate, market arcade, bus stand..."
                  className="rounded-md border hairline-rule bg-ivory-100 px-3 py-2 text-sm text-charcoal-900"
                />
              </label>

              <label className="flex flex-col gap-1 text-xs font-medium text-charcoal-700">
                Notes
                <textarea
                  rows={2}
                  value={sigSummary}
                  onChange={(e) => setSigSummary(e.target.value)}
                  placeholder="Where they sleep, whether dry cover is nearby..."
                  className="rounded-md border hairline-rule bg-ivory-100 px-3 py-2 text-sm text-charcoal-900"
                />
              </label>

              <label className="flex items-center gap-2 text-xs text-charcoal-700">
                <input
                  type="checkbox"
                  checked={shelterNearby}
                  onChange={(e) => setShelterNearby(e.target.checked)}
                  className="accent-forest-800"
                />
                Dry shelter already exists nearby
              </label>

              <button
                type="submit"
                className="w-full cursor-pointer rounded-full bg-forest-800 px-4 py-2.5 text-xs font-semibold text-ivory-50 hover:bg-forest-900"
              >
                Save community sighting
              </button>
            </form>
          ) : (
            <form onSubmit={handleHazardSubmit} className="space-y-4">
              <label className="flex flex-col gap-1 text-xs font-medium text-charcoal-700">
                Hazard type
                <select
                  value={hazKind}
                  onChange={(e) => setHazKind(e.target.value as HazardKind)}
                  className="rounded-md border hairline-rule bg-ivory-100 px-3 py-2 text-sm text-charcoal-900"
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
                  Severity
                  <select
                    value={hazSeverity}
                    onChange={(e) => setHazSeverity(e.target.value as HazardSeverity)}
                    className="rounded-md border hairline-rule bg-ivory-100 px-3 py-2 text-sm text-charcoal-900"
                  >
                    <option value="high">High</option>
                    <option value="medium">Medium</option>
                    <option value="low">Low</option>
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-xs font-medium text-charcoal-700">
                  Neighbourhood
                  <select
                    value={neighbourhood}
                    onChange={(e) => setNeighbourhood(e.target.value)}
                    className="rounded-md border hairline-rule bg-ivory-100 px-3 py-2 text-sm text-charcoal-900"
                  >
                    {NEIGHBOURHOODS.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="flex flex-col gap-1 text-xs font-medium text-charcoal-700">
                Landmark
                <input
                  type="text"
                  value={locationLabel}
                  onChange={(e) => setLocationLabel(e.target.value)}
                  placeholder="Parking bay, underpass, drain corner..."
                  className="rounded-md border hairline-rule bg-ivory-100 px-3 py-2 text-sm text-charcoal-900"
                />
              </label>

              <label className="flex flex-col gap-1 text-xs font-medium text-charcoal-700">
                Hazard description
                <textarea
                  rows={2}
                  value={hazDesc}
                  onChange={(e) => setHazDesc(e.target.value)}
                  placeholder="Peak risk hours, visibility notes, action needed..."
                  className="rounded-md border hairline-rule bg-ivory-100 px-3 py-2 text-sm text-charcoal-900"
                />
              </label>

              <button
                type="submit"
                className="w-full cursor-pointer rounded-full bg-rescue-600 px-4 py-2.5 text-xs font-semibold text-ivory-50 hover:bg-rescue-700"
              >
                Flag community hazard
              </button>
            </form>
          )}
        </section>
      </div>

      {/* Hazards & Sightings Feeds */}
      <div className="grid gap-10 border-t hairline-rule pt-10 lg:grid-cols-2">
        <section>
          <h2 className="font-editorial m-0 text-2xl font-normal text-charcoal-900">
            Community hazards
          </h2>
          <ul className="m-0 mt-4 list-none divide-y divide-charcoal-900/12 p-0">
            {hazards.map((hazard) => (
              <li key={hazard.id} className="flex items-start justify-between gap-4 py-4">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-charcoal-900">
                      {HAZARD_LABELS[hazard.kind]}
                    </span>
                    <span
                      className={[
                        'rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em]',
                        hazard.resolved
                          ? 'bg-forest-100 text-forest-800'
                          : hazard.severity === 'high'
                            ? 'bg-rescue-100 text-rescue-900'
                            : 'bg-ice-100 text-ice-900',
                      ].join(' ')}
                    >
                      {hazard.resolved ? 'Resolved' : hazard.severity}
                    </span>
                  </div>
                  <p className="m-0 text-xs text-charcoal-700">
                    {hazard.neighbourhood} — {hazard.locationLabel}
                  </p>
                  <p className="m-0 text-xs text-charcoal-500">{hazard.description}</p>
                  <p className="m-0 text-[11px] text-charcoal-400">
                    {hazard.verifiedReports} demo report(s) · {timeAgo(hazard.createdAt)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => resolveHazard(hazard.id)}
                  className="shrink-0 cursor-pointer rounded-full border hairline-rule bg-ivory-50 px-3 py-1 text-[11px] font-medium text-charcoal-700 hover:bg-ivory-200"
                >
                  {hazard.resolved ? 'Reopen' : 'Mark resolved'}
                </button>
              </li>
            ))}
          </ul>
        </section>

        <section>
          <h2 className="font-editorial m-0 text-2xl font-normal text-charcoal-900">
            Recent animal sightings
          </h2>
          <ul className="m-0 mt-4 list-none divide-y divide-charcoal-900/12 p-0">
            {sightings.map((sig) => (
              <li key={sig.id} className="space-y-1 py-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-charcoal-900">
                    {sig.count} × {SPECIES_LABELS[sig.species]}
                  </span>
                  <span
                    className={[
                      'rounded-full px-2 py-0.5 text-[10px] font-medium',
                      sig.shelterNearby
                        ? 'bg-forest-100 text-forest-800'
                        : 'bg-ivory-200 text-charcoal-700',
                    ].join(' ')}
                  >
                    {sig.shelterNearby ? 'Shelter nearby' : 'Needs cover check'}
                  </span>
                </div>
                <p className="m-0 text-xs text-charcoal-700">
                  {sig.neighbourhood} — {sig.locationLabel}
                </p>
                <p className="m-0 text-xs text-charcoal-500">{sig.summary}</p>
                <p className="m-0 text-[11px] text-charcoal-400">{timeAgo(sig.createdAt)}</p>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  )
}
