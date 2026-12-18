import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  MapPin,
  Navigation,
  ShieldCheck,
  Volume2,
  VolumeX,
} from 'lucide-react'
import { InteractiveMap, type MapPin as MapPinData } from '@/components/common/InteractiveMap'
import { StatusBadge, UrgencyBadge } from '@/components/common/UrgencyBadge'
import { useWarmPawsStore } from '@/services/dataStore'
import { DEMO_CITY_CENTER } from '@/services/mockData'
import { formatCoords, timeAgo } from '@/services/geo'
import { calculateUrgency, suggestSpeciesLocally } from '@/services/riskEngine'
import { getReviewedSafetyGuidance } from '@/services/safetyGuidance'
import { canSpeakLocally, speakGuidanceLocally, stopLocalSpeech } from '@/services/speech'
import {
  CONDITION_LABELS,
  SPECIES_LABELS,
  type AnimalCondition,
  type Coordinates,
  type Species,
} from '@/services/types'

const NEIGHBOURHOODS = [
  'Lodhi Colony',
  'Okhla Industrial Area',
  'Sarai Kale Khan',
  'Hauz Khas Village',
  'Rohini Sector 7',
  'Connaught Place',
]

const ALL_CONDITIONS: AnimalCondition[] = [
  'shivering',
  'lethargic',
  'wet_coat',
  'injured',
  'under_vehicle',
  'young_or_senior',
  'no_shelter',
  'dehydrated',
]

export default function CitizenHome() {
  const { reports, createReport, neighbourhoodRisks } = useWarmPawsStore()
  const fileInputRef = useRef<HTMLInputElement>(null)

  const [neighbourhood, setNeighbourhood] = useState(NEIGHBOURHOODS[0])
  const [locationLabel, setLocationLabel] = useState('')
  const [coords, setCoords] = useState<Coordinates>({
    lat: DEMO_CITY_CENTER.lat,
    lng: DEMO_CITY_CENTER.lng,
  })
  const [geoMessage, setGeoMessage] = useState<string | null>(null)

  const [photoFileName, setPhotoFileName] = useState<string | undefined>()
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | undefined>()
  const [photoError, setPhotoError] = useState<string | null>(null)

  const [notes, setNotes] = useState('')
  const [conditions, setConditions] = useState<AnimalCondition[]>(['shivering', 'no_shelter'])
  const [ambientTempC, setAmbientTempC] = useState(5)
  const [windKph, setWindKph] = useState(14)
  const [species, setSpecies] = useState<Species>('dog')
  const [confirmedSpecies, setConfirmedSpecies] = useState(false)
  const [reporterContact, setReporterContact] = useState('')
  const [submittedId, setSubmittedId] = useState<string | null>(null)
  const [isSpeaking, setIsSpeaking] = useState(false)

  useEffect(() => {
    return () => {
      if (photoPreviewUrl) URL.revokeObjectURL(photoPreviewUrl)
      stopLocalSpeech()
    }
  }, [photoPreviewUrl])

  const suggestion = useMemo(
    () => suggestSpeciesLocally(photoFileName ?? '', notes),
    [photoFileName, notes],
  )

  const liveUrgency = useMemo(
    () =>
      calculateUrgency({
        conditions,
        ambientTempC,
        windKph,
        species,
      }),
    [conditions, ambientTempC, windKph, species],
  )

  const guidance = useMemo(
    () => getReviewedSafetyGuidance(species, conditions),
    [species, conditions],
  )

  const toggleCondition = (cond: AnimalCondition) => {
    setConditions((prev) =>
      prev.includes(cond) ? prev.filter((c) => c !== cond) : [...prev, cond],
    )
  }

  const handlePhotoChange = (e: ChangeEvent<HTMLInputElement>) => {
    setPhotoError(null)
    const file = e.target.files?.[0]
    if (!file) return
    if (!file.type.startsWith('image/')) {
      setPhotoError('Please choose a JPEG, PNG, or WebP photograph.')
      return
    }
    if (file.size > 6 * 1024 * 1024) {
      setPhotoError('Image must be under 6 MB for safe preview.')
      return
    }
    if (photoPreviewUrl) URL.revokeObjectURL(photoPreviewUrl)
    const nextUrl = URL.createObjectURL(file)
    setPhotoPreviewUrl(nextUrl)
    setPhotoFileName(file.name)
    // Pre-select suggested species gently while still requiring human confirmation
    const nextSuggestion = suggestSpeciesLocally(file.name, notes)
    if (nextSuggestion.confidence >= 0.7) {
      setSpecies(nextSuggestion.species)
    }
    setConfirmedSpecies(false)
  }

  const handleUseLocation = () => {
    setGeoMessage(null)
    if (!navigator.geolocation) {
      setGeoMessage('Geolocation is unavailable in this browser. Click the map to set a pin.')
      return
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoords({
          lat: Number(pos.coords.latitude.toFixed(5)),
          lng: Number(pos.coords.longitude.toFixed(5)),
        })
        setGeoMessage('Browser location applied. Adjust the pin on the map if needed.')
      },
      () => {
        setGeoMessage('Location permission declined. Click anywhere on the map to place the pin.')
      },
      { timeout: 6000 },
    )
  }

  const handleSpeakToggle = () => {
    if (isSpeaking) {
      stopLocalSpeech()
      setIsSpeaking(false)
      return
    }
    const ok = speakGuidanceLocally(guidance.spokenScript, () => setIsSpeaking(false))
    setIsSpeaking(ok)
  }

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (!confirmedSpecies) return

    const created = createReport({
      neighbourhood,
      locationLabel: locationLabel.trim() || `${neighbourhood} (map pin)`,
      coordinates: coords,
      species,
      speciesConfirmedByHuman: true,
      speciesSuggestion: suggestion,
      conditions,
      notes: notes.trim() || 'Observed in cold outdoor conditions.',
      ambientTempC,
      windKph,
      photoFileName,
      photoPreviewUrl,
      reporterContact: reporterContact.trim() || undefined,
    })

    setSubmittedId(created.id)
    setLocationLabel('')
    setNotes('')
    setConfirmedSpecies(false)
    setPhotoFileName(undefined)
    setPhotoPreviewUrl(undefined)
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  const existingPins: MapPinData[] = reports.map((r) => ({
    id: r.id,
    position: r.coordinates,
    title: `${r.id} · ${SPECIES_LABELS[r.species]} (${r.urgency.level})`,
    subtitle: r.locationLabel,
    tone: r.urgency.level === 'critical' || r.urgency.level === 'high' ? 'rescue' : 'ice',
  }))

  const areaSummary = neighbourhoodRisks.find((n) => n.name === neighbourhood)

  return (
    <div className="space-y-12">
      {/* Editorial page header */}
      <header className="border-b hairline-rule pb-8">
        <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-rescue-700">
          01 · Rescue
        </p>
        <div className="mt-3 flex flex-col justify-between gap-4 md:flex-row md:items-end">
          <h1 className="font-editorial m-0 text-[clamp(2rem,4vw,3.1rem)] font-normal leading-[1.08] text-charcoal-900">
            Report an animal in the cold
          </h1>
          <p className="m-0 max-w-sm text-xs leading-relaxed text-charcoal-500">
            Photos preview strictly in browser memory and are never saved to localStorage.
            Amazon S3 upload &amp; Bedrock vision are pending backend deployment.
          </p>
        </div>
      </header>

      {submittedId && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-forest-200 bg-forest-100/70 px-5 py-4 text-sm text-forest-900"
        >
          <div className="flex items-center gap-3">
            <CheckCircle2 className="h-5 w-5 shrink-0 text-forest-700" aria-hidden="true" />
            <span>
              Case <strong className="font-mono">{submittedId}</strong> logged in demo session.
              Switch to <strong>Shelter</strong> to accept and track this report as a volunteer.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setSubmittedId(null)}
            className="cursor-pointer border-0 bg-transparent text-xs font-semibold text-forest-800 underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main two-column report & guidance layout */}
      <div className="grid gap-10 lg:grid-cols-12">
        {/* Form Column */}
        <form onSubmit={handleSubmit} className="space-y-8 lg:col-span-7">
          {/* Step 1: Photo */}
          <section className="space-y-3 border-b hairline-rule pb-8">
            <div className="flex items-baseline justify-between">
              <h2 className="font-editorial m-0 text-xl font-normal text-charcoal-900">
                1. Photograph (optional for demo)
              </h2>
              <span className="text-[11px] text-charcoal-500">Memory preview only</span>
            </div>

            <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
              <label className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-charcoal-900/25 bg-ivory-50 px-5 py-4 text-sm font-medium text-charcoal-800 transition-colors hover:border-forest-700 hover:bg-forest-100/40">
                <Camera className="h-4 w-4 text-forest-700" aria-hidden="true" />
                <span>{photoFileName ? 'Change photograph' : 'Select photograph'}</span>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handlePhotoChange}
                  className="sr-only"
                />
              </label>

              {photoPreviewUrl && (
                <div className="flex items-center gap-3">
                  <img
                    src={photoPreviewUrl}
                    alt="Selected animal preview"
                    className="h-16 w-20 rounded-md border hairline-rule object-cover"
                  />
                  <div className="text-xs text-charcoal-700">
                    <div className="max-w-[180px] truncate font-medium">{photoFileName}</div>
                    <div className="text-charcoal-500">Not uploaded to S3 in demo mode</div>
                  </div>
                </div>
              )}
            </div>
            {photoError && <p className="m-0 text-xs font-medium text-rescue-700">{photoError}</p>}
          </section>

          {/* Step 2: Location */}
          <section className="space-y-4 border-b hairline-rule pb-8">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-editorial m-0 text-xl font-normal text-charcoal-900">
                2. Location &amp; exposure
              </h2>
              <button
                type="button"
                onClick={handleUseLocation}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border hairline-rule bg-ivory-50 px-3 py-1.5 text-xs font-medium text-charcoal-800 transition-colors hover:bg-ivory-200"
              >
                <Navigation className="h-3.5 w-3.5 text-forest-700" aria-hidden="true" />
                Use my location
              </button>
            </div>

            <InteractiveMap
              center={coords}
              zoom={12}
              heightClass="h-64"
              pins={existingPins}
              selectedPosition={coords}
              onSelectPosition={(next) => {
                setCoords(next)
                setGeoMessage('Pin moved to selected map location.')
              }}
              caption={`Selected pin: ${formatCoords(coords)} · Click map to reposition`}
            />
            {geoMessage && <p className="m-0 text-xs text-forest-800">{geoMessage}</p>}

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="flex flex-col gap-1.5 text-xs font-medium text-charcoal-700">
                Neighbourhood
                <select
                  value={neighbourhood}
                  onChange={(e) => setNeighbourhood(e.target.value)}
                  className="rounded-md border hairline-rule bg-ivory-50 px-3 py-2 text-sm text-charcoal-900"
                >
                  {NEIGHBOURHOODS.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1.5 text-xs font-medium text-charcoal-700">
                Landmark / exact spot
                <input
                  type="text"
                  value={locationLabel}
                  onChange={(e) => setLocationLabel(e.target.value)}
                  placeholder="e.g. Stairwell beside metro gate 2"
                  className="rounded-md border hairline-rule bg-ivory-50 px-3 py-2 text-sm text-charcoal-900 placeholder:text-charcoal-400"
                />
              </label>
            </div>

            {areaSummary && (
              <p className="m-0 flex items-center gap-2 text-xs text-charcoal-700">
                <MapPin className="h-3.5 w-3.5 text-rescue-600" aria-hidden="true" />
                <span>
                  Demo area risk index for <strong>{areaSummary.name}</strong>:{' '}
                  <strong>{areaSummary.overallScore}/100</strong> ({areaSummary.level})
                </span>
              </p>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="flex flex-col gap-1 text-xs font-medium text-charcoal-700">
                <span>Ambient temperature: <strong>{ambientTempC}°C</strong></span>
                <input
                  type="range"
                  min={-2}
                  max={18}
                  value={ambientTempC}
                  onChange={(e) => setAmbientTempC(Number(e.target.value))}
                  className="accent-forest-800"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs font-medium text-charcoal-700">
                <span>Wind speed: <strong>{windKph} km/h</strong></span>
                <input
                  type="range"
                  min={0}
                  max={35}
                  value={windKph}
                  onChange={(e) => setWindKph(Number(e.target.value))}
                  className="accent-ice-600"
                />
              </label>
            </div>
          </section>

          {/* Step 3: Condition & notes */}
          <section className="space-y-4 border-b hairline-rule pb-8">
            <h2 className="font-editorial m-0 text-xl font-normal text-charcoal-900">
              3. Observed condition
            </h2>

            <div className="flex flex-wrap gap-2">
              {ALL_CONDITIONS.map((cond) => {
                const active = conditions.includes(cond)
                return (
                  <button
                    key={cond}
                    type="button"
                    onClick={() => toggleCondition(cond)}
                    aria-pressed={active}
                    className={[
                      'cursor-pointer rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors',
                      active
                        ? 'border-forest-800 bg-forest-800 text-ivory-50'
                        : 'border-charcoal-900/15 bg-ivory-50 text-charcoal-700 hover:bg-ivory-200',
                    ].join(' ')}
                  >
                    {CONDITION_LABELS[cond]}
                  </button>
                )
              })}
            </div>

            <label className="flex flex-col gap-1.5 text-xs font-medium text-charcoal-700">
              Notes for responder
              <textarea
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Describe posture, coat condition, visibility, or nearby hazards (e.g. 'cat hiding under parked van')..."
                className="rounded-md border hairline-rule bg-ivory-50 px-3 py-2 text-sm text-charcoal-900 placeholder:text-charcoal-400"
              />
            </label>
          </section>

          {/* Step 4: Species suggestion + mandatory human confirmation */}
          <section className="space-y-4">
            <h2 className="font-editorial m-0 text-xl font-normal text-charcoal-900">
              4. Species confirmation (human-in-the-loop)
            </h2>

            <div className="rounded-lg border border-ice-200 bg-ice-50/80 p-4 text-xs text-ice-900">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold">
                  Suggested: {SPECIES_LABELS[suggestion.species]} ({Math.round(suggestion.confidence * 100)}% confidence)
                </span>
                <span className="rounded-full bg-ivory-50 px-2 py-0.5 text-[10px] font-medium uppercase tracking-[0.1em] text-ice-600 ring-1 ring-ice-200">
                  Local heuristic · Bedrock pending
                </span>
              </div>
              <p className="m-0 mt-1.5 text-ice-900/80">{suggestion.rationale}</p>
            </div>

            <div className="flex flex-wrap gap-2">
              {(Object.keys(SPECIES_LABELS) as Species[]).map((sp) => (
                <button
                  key={sp}
                  type="button"
                  onClick={() => setSpecies(sp)}
                  className={[
                    'cursor-pointer rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors',
                    species === sp
                      ? 'border-rescue-600 bg-rescue-600 text-ivory-50'
                      : 'border-charcoal-900/15 bg-ivory-50 text-charcoal-700 hover:bg-ivory-200',
                  ].join(' ')}
                >
                  {SPECIES_LABELS[sp]}
                </button>
              ))}
            </div>

            <label className="flex cursor-pointer items-start gap-2.5 text-xs text-charcoal-800">
              <input
                type="checkbox"
                checked={confirmedSpecies}
                onChange={(e) => setConfirmedSpecies(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-forest-800"
              />
              <span>
                I have visually confirmed the species as <strong>{SPECIES_LABELS[species]}</strong>{' '}
                (required before submitting a rescue alert).
              </span>
            </label>

            <label className="flex flex-col gap-1.5 text-xs font-medium text-charcoal-700 sm:max-w-xs">
              Optional contact note (demo only)
              <input
                type="text"
                value={reporterContact}
                onChange={(e) => setReporterContact(e.target.value)}
                placeholder="Name or callback note"
                className="rounded-md border hairline-rule bg-ivory-50 px-3 py-2 text-sm text-charcoal-900 placeholder:text-charcoal-400"
              />
            </label>

            <button
              type="submit"
              disabled={!confirmedSpecies}
              className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-rescue-600 px-6 py-3 text-sm font-semibold text-ivory-50 transition-colors hover:bg-rescue-700 disabled:cursor-not-allowed disabled:opacity-45"
            >
              Submit rescue report
            </button>
          </section>
        </form>

        {/* Sticky Live Triage & Safety Guidance Sidebar */}
        <aside className="space-y-6 lg:col-span-5">
          {/* Explainable Urgency Card */}
          <div className="rounded-lg border hairline-rule bg-ivory-50 p-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="m-0 text-[11px] font-semibold uppercase tracking-[0.16em] text-charcoal-500">
                  Explainable Urgency Score
                </p>
                <div className="mt-2 flex items-baseline gap-2">
                  <span className="font-editorial text-5xl font-normal tabular-nums text-charcoal-900">
                    {liveUrgency.score}
                  </span>
                  <span className="text-sm text-charcoal-500">/ 100</span>
                </div>
              </div>
              <UrgencyBadge level={liveUrgency.level} />
            </div>

            <div className="mt-5 h-2 overflow-hidden rounded-full bg-ivory-200">
              <div
                className={[
                  'h-full rounded-full transition-all duration-300',
                  liveUrgency.level === 'critical'
                    ? 'bg-rescue-600'
                    : liveUrgency.level === 'high'
                      ? 'bg-rescue-500'
                      : liveUrgency.level === 'moderate'
                        ? 'bg-ice-600'
                        : 'bg-forest-700',
                ].join(' ')}
                style={{ width: `${liveUrgency.score}%` }}
              />
            </div>

            <ul className="m-0 mt-5 list-none space-y-2.5 p-0 text-xs">
              {liveUrgency.factors.map((factor, i) => (
                <li key={i} className="flex items-start justify-between gap-3 border-t hairline-rule pt-2.5">
                  <div>
                    <div className="font-medium text-charcoal-900">{factor.label}</div>
                    <div className="text-charcoal-500">{factor.detail}</div>
                  </div>
                  <span className="shrink-0 font-mono font-semibold text-forest-800">
                    +{factor.points}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          {/* Immediate Reviewed Safety Guidance */}
          <div className="rounded-lg border hairline-rule bg-forest-900 p-6 text-ivory-100">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-rescue-200" aria-hidden="true" />
                <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-ivory-100/80">
                  Reviewed Safety Guidance
                </span>
              </div>

              {canSpeakLocally() && (
                <button
                  type="button"
                  onClick={handleSpeakToggle}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-ivory-100/25 bg-ivory-50/10 px-3 py-1 text-[11px] font-medium text-ivory-50 transition-colors hover:bg-ivory-50/20"
                >
                  {isSpeaking ? (
                    <>
                      <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
                      Stop
                    </>
                  ) : (
                    <>
                      <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Listen
                    </>
                  )}
                </button>
              )}
            </div>

            <p className="mt-1 text-[10px] uppercase tracking-[0.1em] text-ice-200/80">
              Audio uses browser speech preview · Amazon Polly pending
            </p>

            {guidance.conditionAlerts.length > 0 && (
              <div className="mt-4 space-y-2">
                {guidance.conditionAlerts.map((alert, i) => (
                  <p
                    key={i}
                    className="m-0 flex items-start gap-2 rounded-md border border-rescue-200/30 bg-rescue-900/40 px-3 py-2 text-xs leading-relaxed text-rescue-100"
                  >
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{alert}</span>
                  </p>
                ))}
              </div>
            )}

            <h3 className="font-editorial m-0 mt-5 text-lg font-normal text-ivory-50">
              {guidance.speciesGuide.title}
            </h3>
            <ol className="m-0 mt-2.5 list-decimal space-y-1.5 pl-4 text-xs leading-relaxed text-ivory-100/85">
              {guidance.speciesGuide.steps.map((step, i) => (
                <li key={i}>{step}</li>
              ))}
            </ol>

            <h3 className="font-editorial m-0 mt-5 text-lg font-normal text-ivory-50">
              {guidance.general.title}
            </h3>
            <ol className="m-0 mt-2.5 list-decimal space-y-1.5 pl-4 text-xs leading-relaxed text-ivory-100/85">
              {guidance.general.steps.map((step, i) => (
                <li key={i}>{step}</li>
              ))}
            </ol>

            <p className="m-0 mt-4 border-t border-ivory-100/15 pt-3 text-[11px] leading-relaxed text-ice-200">
              {guidance.speciesGuide.caution}
            </p>
          </div>
        </aside>
      </div>

      {/* Live Demo Case Tracking Table */}
      <section className="border-t hairline-rule pt-10">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-editorial m-0 text-2xl font-normal text-charcoal-900">
            Active &amp; recent demo reports
          </h2>
          <span className="text-xs text-charcoal-500">
            Updates live across Rescue, Shelter, and Predict views
          </span>
        </div>

        <div className="mt-5 overflow-x-auto">
          <table className="w-full min-w-[640px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b hairline-rule text-[11px] uppercase tracking-[0.14em] text-charcoal-500">
                <th className="py-3 pr-4 font-medium">Case</th>
                <th className="py-3 pr-4 font-medium">Animal</th>
                <th className="py-3 pr-4 font-medium">Location</th>
                <th className="py-3 pr-4 font-medium">Urgency</th>
                <th className="py-3 pr-4 font-medium">Status</th>
                <th className="py-3 font-medium">Logged</th>
              </tr>
            </thead>
            <tbody>
              {reports.map((report) => (
                <tr key={report.id} className="border-b hairline-rule text-xs">
                  <td className="py-3.5 pr-4 font-mono font-medium text-charcoal-900">{report.id}</td>
                  <td className="py-3.5 pr-4 text-charcoal-800">
                    {SPECIES_LABELS[report.species]}
                    {report.speciesConfirmedByHuman && (
                      <span className="ml-1.5 text-[10px] text-forest-700">✓ confirmed</span>
                    )}
                  </td>
                  <td className="py-3.5 pr-4">
                    <div className="font-medium text-charcoal-900">{report.neighbourhood}</div>
                    <div className="text-charcoal-500">{report.locationLabel}</div>
                  </td>
                  <td className="py-3.5 pr-4">
                    <UrgencyBadge level={report.urgency.level} score={report.urgency.score} />
                  </td>
                  <td className="py-3.5 pr-4">
                    <StatusBadge status={report.status} />
                  </td>
                  <td className="py-3.5 text-charcoal-500">{timeAgo(report.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}
