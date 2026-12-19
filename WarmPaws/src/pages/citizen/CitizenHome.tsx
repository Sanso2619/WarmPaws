import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Camera,
  Check,
  CheckCircle2,
  Copy,
  MapPin,
  Navigation,
  ShieldCheck,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react'
import { InteractiveMap, type MapFocusRequest } from '@/components/common/InteractiveMap'
import { UrgencyBadge } from '@/components/common/UrgencyBadge'
import { env } from '@/config/env'
import { useGeolocation } from '@/hooks/useGeolocation'
import { createImageRef, savePhotoBlob } from '@/lib/photoStore'
import { useWarmPawsStore } from '@/services/dataStore'
import { formatCoords, haversineKm } from '@/services/geo'
import { SAMPLE_AREA_CENTER } from '@/services/mockData'
import { calculateUrgency, suggestSpeciesLocally } from '@/services/riskEngine'
import { getReviewedSafetyGuidance } from '@/services/safetyGuidance'
import { canSpeakLocally, speakGuidanceLocally, stopLocalSpeech } from '@/services/speech'
import {
  CONDITION_LABELS,
  SPECIES_LABELS,
  type AnimalCondition,
  type Coordinates,
  type RescueReport,
  type Species,
} from '@/services/types'

const STEP_LABELS = [
  { id: 1, label: 'Photo' },
  { id: 2, label: 'Animal' },
  { id: 3, label: 'Condition' },
  { id: 4, label: 'Location' },
  { id: 5, label: 'Review' },
] as const

const PRIMARY_CONDITIONS: AnimalCondition[] = [
  'moving_normally',
  'lethargic',
  'injured',
  'wet_coat',
  'young_or_senior',
  'dehydrated',
  'under_vehicle',
  'other',
]

const URGENT_CONDITIONS: AnimalCondition[] = ['lethargic', 'injured', 'dehydrated', 'wet_coat']

export default function CitizenHome() {
  const { createReport, showSampleData, realReports, sampleReports } = useWarmPawsStore()
  const geo = useGeolocation()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const focusSeqRef = useRef(0)

  const [step, setStep] = useState<number>(1)
  const [focusRequest, setFocusRequest] = useState<MapFocusRequest | null>(null)

  // Photo state (File held in memory until submit, then saved into IndexedDB)
  const [photoFile, setPhotoFile] = useState<File | null>(null)
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null)
  const [photoError, setPhotoError] = useState<string | null>(null)

  // Animal & condition state
  const [species, setSpecies] = useState<Species>('dog')
  const [confirmedSpecies, setConfirmedSpecies] = useState(false)
  const [conditions, setConditions] = useState<AnimalCondition[]>(['wet_coat'])
  const [notes, setNotes] = useState('')
  const [ambientTempC, setAmbientTempC] = useState(5)
  const [windKph, setWindKph] = useState(12)

  // Location state (strictly separate from reporter location)
  const [animalPin, setAnimalPin] = useState<Coordinates | null>(null)
  const [pinSource, setPinSource] = useState<'none' | 'manual' | 'from_browser'>('none')
  const [locality, setLocality] = useState('')
  const [locationLabel, setLocationLabel] = useState('')
  const [locationError, setLocationError] = useState<string | null>(null)
  const [reporterContact, setReporterContact] = useState('')

  // Submission & speech state
  const [submitting, setSubmitting] = useState(false)
  const [submittedReport, setSubmittedReport] = useState<RescueReport | null>(null)
  const [copiedId, setCopiedId] = useState(false)
  const [isSpeaking, setIsSpeaking] = useState(false)

  useEffect(() => {
    return () => {
      if (photoPreviewUrl) URL.revokeObjectURL(photoPreviewUrl)
      stopLocalSpeech()
    }
  }, [photoPreviewUrl])

  const flyTo = (center: Coordinates, zoom: number) => {
    focusSeqRef.current += 1
    setFocusRequest({ center, zoom, seq: focusSeqRef.current })
  }

  const suggestion = useMemo(
    () => suggestSpeciesLocally(photoFile?.name ?? '', notes),
    [photoFile, notes],
  )

  const urgency = useMemo(
    () => calculateUrgency({ conditions, ambientTempC, windKph, species }),
    [conditions, ambientTempC, windKph, species],
  )

  const guidance = useMemo(
    () => getReviewedSafetyGuidance(species, conditions),
    [species, conditions],
  )

  const hasUrgentCondition = conditions.some((c) => URGENT_CONDITIONS.includes(c))

  const handlePhotoChange = (e: ChangeEvent<HTMLInputElement>) => {
    setPhotoError(null)
    const file = e.target.files?.[0]
    if (!file) return
    if (!file.type.startsWith('image/')) {
      setPhotoError('Unsupported format. Please select a JPG, PNG, or WebP photograph.')
      return
    }
    if (file.size > 6 * 1024 * 1024) {
      setPhotoError('That file is larger than 6 MB. Please choose a smaller photograph.')
      return
    }
    if (photoPreviewUrl) URL.revokeObjectURL(photoPreviewUrl)
    setPhotoFile(file)
    setPhotoPreviewUrl(URL.createObjectURL(file))
    const nextSuggestion = suggestSpeciesLocally(file.name, notes)
    if (nextSuggestion.confidence >= 0.7 && nextSuggestion.species !== 'other') {
      setSpecies(nextSuggestion.species)
    }
  }

  const handleRemovePhoto = () => {
    if (photoPreviewUrl) URL.revokeObjectURL(photoPreviewUrl)
    setPhotoFile(null)
    setPhotoPreviewUrl(null)
    setPhotoError(null)
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  const toggleCondition = (cond: AnimalCondition) => {
    setConditions((prev) =>
      prev.includes(cond) ? prev.filter((c) => c !== cond) : [...prev, cond],
    )
  }

  const handleRequestLocation = () => {
    setLocationError(null)
    if (geo.coords) {
      flyTo(geo.coords, 14)
      return
    }
    geo.requestLocation((coords) => flyTo(coords, 14))
  }

  const handleSetAnimalAtMyLocation = () => {
    if (geo.coords) {
      setAnimalPin(geo.coords)
      setPinSource('from_browser')
      setLocationError(null)
      flyTo(geo.coords, 15)
      return
    }
    geo.requestLocation((coords) => {
      setAnimalPin(coords)
      setPinSource('from_browser')
      setLocationError(null)
      flyTo(coords, 15)
    })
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

  const handleNextStep = () => {
    if (step === 4 && !animalPin) {
      setLocationError('Please place a pin on the map showing where the animal was found.')
      return
    }
    setStep((prev) => Math.min(5, prev + 1))
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const handleSubmit = async () => {
    if (!animalPin) {
      setLocationError('Please place a pin where the animal was found.')
      setStep(4)
      return
    }
    setSubmitting(true)
    let savedImageRef: string | undefined
    if (photoFile) {
      const ref = createImageRef()
      const saved = await savePhotoBlob(ref, photoFile)
      if (saved) savedImageRef = ref
    }

    const created = createReport({
      neighbourhood: locality.trim() || 'Reported area',
      locationLabel: locationLabel.trim() || formatCoords(animalPin),
      coordinates: animalPin,
      reporterLocation: geo.coords ?? undefined,
      species,
      speciesConfirmedByHuman: true,
      speciesSuggestion: suggestion,
      conditions: conditions.length > 0 ? conditions : ['other'],
      notes: notes.trim() || 'Observed needing cold-weather assistance.',
      ambientTempC,
      windKph,
      imageRef: savedImageRef,
      photoFileName: photoFile?.name,
      reporterContact: reporterContact.trim() || undefined,
    })

    setSubmitting(false)
    setSubmittedReport(created)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const handleCopyId = async (id: string) => {
    try {
      await navigator.clipboard.writeText(id)
      setCopiedId(true)
      setTimeout(() => setCopiedId(false), 2500)
    } catch {
      setCopiedId(false)
    }
  }

  const handleStartAnother = () => {
    handleRemovePhoto()
    setSubmittedReport(null)
    setStep(1)
    setSpecies('dog')
    setConfirmedSpecies(false)
    setConditions(['wet_coat'])
    setNotes('')
    setAnimalPin(null)
    setPinSource('none')
    setLocality('')
    setLocationLabel('')
    setReporterContact('')
  }

  // Dedicated Confirmation Screen
  if (submittedReport) {
    return (
      <div className="mx-auto max-w-2xl space-y-8 py-4">
        <div className="flex items-center gap-3 text-forest-800">
          <CheckCircle2 className="h-8 w-8" aria-hidden="true" />
          <span className="text-xs font-semibold uppercase tracking-[0.16em]">
            Report received
          </span>
        </div>

        <div>
          <h1 className="font-editorial m-0 text-[clamp(2.2rem,4.5vw,3.5rem)] font-normal leading-[1.06] text-charcoal-900">
            Thank you for looking out for this animal.
          </h1>
          <p className="mb-0 mt-3 text-base leading-relaxed text-charcoal-700">
            Your rescue report has been recorded and is ready for shelter review. Keep the tracking
            ID below to follow progress at any time.
          </p>
        </div>

        <div className="rounded-2xl border hairline-rule bg-ivory-50 p-6 md:p-8">
          <p className="m-0 text-xs font-medium text-charcoal-500">Your tracking ID</p>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-4">
            <span className="font-mono text-3xl font-semibold tracking-tight text-forest-900">
              {submittedReport.id}
            </span>
            <button
              type="button"
              onClick={() => handleCopyId(submittedReport.id)}
              className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-full border hairline-rule bg-ivory-100 px-4 py-2 text-xs font-semibold text-charcoal-900 hover:bg-ivory-200"
            >
              {copiedId ? (
                <>
                  <Check className="h-3.5 w-3.5 text-forest-700" aria-hidden="true" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  Copy ID
                </>
              )}
            </button>
          </div>

          <div className="mt-6 grid gap-4 border-t hairline-rule pt-5 text-sm sm:grid-cols-2">
            <div>
              <div className="text-xs text-charcoal-500">Animal</div>
              <div className="mt-0.5 font-medium text-charcoal-900">
                {SPECIES_LABELS[submittedReport.species]}
              </div>
            </div>
            <div>
              <div className="text-xs text-charcoal-500">Priority</div>
              <div className="mt-1">
                <UrgencyBadge
                  level={submittedReport.urgency.level}
                  score={submittedReport.urgency.score}
                />
              </div>
            </div>
            <div className="sm:col-span-2">
              <div className="text-xs text-charcoal-500">Location</div>
              <div className="mt-0.5 font-medium text-charcoal-900">
                {submittedReport.neighbourhood} — {submittedReport.locationLabel}
              </div>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap gap-3">
          <Link
            to={`/track/${submittedReport.id}`}
            className="inline-flex min-h-12 items-center gap-2 rounded-full bg-forest-800 px-6 py-3 text-sm font-semibold text-ivory-50 no-underline hover:bg-forest-900"
          >
            Track this report
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
          <button
            type="button"
            onClick={handleStartAnother}
            className="inline-flex min-h-12 cursor-pointer items-center rounded-full border hairline-rule bg-ivory-50 px-5 py-3 text-sm font-medium text-charcoal-800 hover:bg-ivory-200"
          >
            Report another animal
          </button>
        </div>
      </div>
    )
  }

  const mapPins = [
    ...realReports.map((r) => ({
      id: r.id,
      position: r.coordinates,
      title: `${r.id} · ${SPECIES_LABELS[r.species]}`,
      subtitle: r.locationLabel,
      tone: 'rescue' as const,
      isSimulated: false,
    })),
    ...(showSampleData
      ? sampleReports.map((r) => ({
          id: r.id,
          position: r.coordinates,
          title: `${r.id} · ${SPECIES_LABELS[r.species]}`,
          subtitle: r.locationLabel,
          tone: 'rescue' as const,
          isSimulated: true,
        }))
      : []),
  ]

  const pinDistKm = geo.coords && animalPin ? haversineKm(geo.coords, animalPin) : null

  return (
    <div className="space-y-10">
      <header className="max-w-2xl border-b hairline-rule pb-8">
        <p className="m-0 text-xs font-semibold uppercase tracking-[0.16em] text-rescue-700">
          Report an Animal
        </p>
        <h1 className="font-editorial m-0 mt-2 text-[clamp(2.1rem,4.2vw,3.3rem)] font-normal leading-[1.07] text-charcoal-900">
          Get help started quickly
        </h1>
        <p className="mb-0 mt-3 text-base leading-relaxed text-charcoal-700">
          No account needed. Five short steps help shelter responders bring the right care to the
          right place.
        </p>
      </header>

      {/* Step Progress Bar */}
      <nav aria-label="Report progress" className="flex flex-wrap gap-2">
        {STEP_LABELS.map((item) => {
          const active = step === item.id
          const done = step > item.id
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setStep(item.id)}
              className={[
                'inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-full border px-4 py-1.5 text-xs font-semibold transition-colors',
                active
                  ? 'border-forest-800 bg-forest-800 text-ivory-50'
                  : done
                    ? 'border-forest-200 bg-forest-100 text-forest-900'
                    : 'border-charcoal-900/12 bg-ivory-50 text-charcoal-600 hover:bg-ivory-200',
              ].join(' ')}
            >
              <span className="font-mono">{item.id}</span>
              <span>{item.label}</span>
            </button>
          )
        })}
      </nav>

      <div className="grid gap-10 lg:grid-cols-12">
        {/* Main Step Area */}
        <div className="space-y-8 lg:col-span-7">
          {step === 1 && (
            <section className="space-y-5">
              <div>
                <h2 className="font-editorial m-0 text-3xl font-normal text-charcoal-900">
                  Add a photograph
                </h2>
                <p className="mb-0 mt-2 text-sm leading-relaxed text-charcoal-600">
                  A clear photo helps responders recognise the animal and prepare the right
                  equipment. Take one from a calm distance without frightening it.
                </p>
              </div>

              {photoPreviewUrl ? (
                <div className="space-y-4">
                  <div className="overflow-hidden rounded-2xl border hairline-rule bg-ivory-50">
                    <img
                      src={photoPreviewUrl}
                      alt="Uploaded animal preview"
                      className="max-h-80 w-full object-cover"
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <span className="truncate text-xs text-charcoal-600">{photoFile?.name}</span>
                    <div className="flex gap-2">
                      <label className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-full border hairline-rule bg-ivory-50 px-4 py-2 text-xs font-semibold text-charcoal-800 hover:bg-ivory-200">
                        <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                        Replace
                        <input
                          ref={fileInputRef}
                          type="file"
                          accept="image/*"
                          onChange={handlePhotoChange}
                          className="sr-only"
                        />
                      </label>
                      <button
                        type="button"
                        onClick={handleRemovePhoto}
                        className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-full border border-rescue-200 bg-rescue-50 px-4 py-2 text-xs font-semibold text-rescue-800 hover:bg-rescue-100"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Remove
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <label className="flex min-h-52 cursor-pointer flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-charcoal-900/20 bg-ivory-50 px-6 py-10 text-center transition-colors hover:border-forest-700 hover:bg-forest-100/35">
                  <Camera className="h-8 w-8 text-forest-800" aria-hidden="true" />
                  <span className="text-base font-semibold text-charcoal-900">
                    Choose or take a photograph
                  </span>
                  <span className="text-xs text-charcoal-500">
                    JPG, PNG, or WebP · up to 6 MB · optional if it is unsafe to pause
                  </span>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handlePhotoChange}
                    className="sr-only"
                  />
                </label>
              )}

              {photoError && (
                <p role="alert" className="m-0 text-sm font-medium text-rescue-700">
                  {photoError}
                </p>
              )}

              <p className="m-0 text-xs leading-relaxed text-charcoal-500">
                Privacy note: photographs are shared only with the shelter team reviewing this
                report and are never published to public search feeds.
              </p>
            </section>
          )}

          {step === 2 && (
            <section className="space-y-6">
              <div>
                <h2 className="font-editorial m-0 text-3xl font-normal text-charcoal-900">
                  What kind of animal is it?
                </h2>
                <p className="mb-0 mt-2 text-sm text-charcoal-600">
                  Pick the closest match so responders bring the right carriers and blankets.
                </p>
              </div>

              {suggestion.confidence >= 0.7 && suggestion.species !== 'other' && (
                <div className="rounded-xl border border-ice-200 bg-ice-50 px-4 py-3 text-sm text-ice-900">
                  Suggested from your notes: <strong>{SPECIES_LABELS[suggestion.species]}</strong>.
                  Please confirm or change it below.
                </div>
              )}

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {(Object.keys(SPECIES_LABELS) as Species[]).map((sp) => (
                  <button
                    key={sp}
                    type="button"
                    onClick={() => {
                      setSpecies(sp)
                      setConfirmedSpecies(true)
                    }}
                    className={[
                      'min-h-14 cursor-pointer rounded-xl border px-4 py-3 text-left text-sm font-semibold transition-colors',
                      species === sp
                        ? 'border-forest-800 bg-forest-800 text-ivory-50'
                        : 'border-charcoal-900/15 bg-ivory-50 text-charcoal-800 hover:bg-ivory-200',
                    ].join(' ')}
                  >
                    {SPECIES_LABELS[sp]}
                  </button>
                ))}
              </div>

              <label className="flex cursor-pointer items-center gap-3 rounded-xl border hairline-rule bg-ivory-50 p-4 text-sm text-charcoal-800">
                <input
                  type="checkbox"
                  checked={confirmedSpecies}
                  onChange={(e) => setConfirmedSpecies(e.target.checked)}
                  className="h-4 w-4 accent-forest-800"
                />
                <span>
                  I confirm this looks like: <strong>{SPECIES_LABELS[species]}</strong>
                </span>
              </label>
            </section>
          )}

          {step === 3 && (
            <section className="space-y-6">
              <div>
                <h2 className="font-editorial m-0 text-3xl font-normal text-charcoal-900">
                  What condition do you notice?
                </h2>
                <p className="mb-0 mt-2 text-sm text-charcoal-600">
                  Select all signs that apply. This helps prioritise urgent cases.
                </p>
              </div>

              <div className="flex flex-wrap gap-2.5">
                {PRIMARY_CONDITIONS.map((cond) => {
                  const active = conditions.includes(cond)
                  return (
                    <button
                      key={cond}
                      type="button"
                      onClick={() => toggleCondition(cond)}
                      aria-pressed={active}
                      className={[
                        'min-h-11 cursor-pointer rounded-full border px-4 py-2 text-sm font-medium transition-colors',
                        active
                          ? 'border-forest-800 bg-forest-800 text-ivory-50'
                          : 'border-charcoal-900/15 bg-ivory-50 text-charcoal-800 hover:bg-ivory-200',
                      ].join(' ')}
                    >
                      {CONDITION_LABELS[cond]}
                    </button>
                  )
                })}
              </div>

              <div className="grid gap-5 sm:grid-cols-2">
                <label className="flex flex-col gap-1.5 text-sm font-medium text-charcoal-800">
                  <span>
                    Approximate temperature: <strong className="font-mono">{ambientTempC}°C</strong>
                  </span>
                  <input
                    type="range"
                    min={-2}
                    max={18}
                    value={ambientTempC}
                    onChange={(e) => setAmbientTempC(Number(e.target.value))}
                    className="accent-forest-800"
                  />
                </label>
                <label className="flex flex-col gap-1.5 text-sm font-medium text-charcoal-800">
                  <span>
                    Wind: <strong className="font-mono">{windKph} km/h</strong>
                  </span>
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

              <label className="flex flex-col gap-1.5 text-sm font-medium text-charcoal-800">
                Optional description
                <textarea
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Share anything helpful—colour, collar, nearby landmarks, or whether traffic is close."
                  className="rounded-xl border hairline-rule bg-ivory-50 px-4 py-3 text-sm font-normal text-charcoal-900 placeholder:text-charcoal-400"
                />
              </label>

              {hasUrgentCondition && (
                <div className="flex items-start gap-3 rounded-xl border border-rescue-200 bg-rescue-50 p-4 text-sm text-rescue-900">
                  <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
                  <p className="m-0 leading-relaxed">
                    <strong>Urgent guidance:</strong> Keep the animal calm and off damp ground if
                    safe to do so. Do not force water or apply direct heat. See the reviewed safety
                    steps beside this form.
                  </p>
                </div>
              )}
            </section>
          )}

          {step === 4 && (
            <section className="space-y-5">
              <div>
                <h2 className="font-editorial m-0 text-3xl font-normal text-charcoal-900">
                  Where is the animal?
                </h2>
                <p className="mb-0 mt-2 text-sm text-charcoal-600">
                  Click the map or drag the orange pin to mark the exact spot where the animal is
                  located. This can be different from where you are standing right now.
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleRequestLocation}
                  disabled={geo.status === 'loading'}
                  className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-full bg-forest-800 px-4 py-2 text-xs font-semibold text-ivory-50 hover:bg-forest-900 disabled:opacity-60"
                >
                  <Navigation className="h-3.5 w-3.5" aria-hidden="true" />
                  {geo.status === 'loading' ? 'Locating…' : 'Centre map on my area'}
                </button>
                <button
                  type="button"
                  onClick={handleSetAnimalAtMyLocation}
                  disabled={geo.status === 'loading'}
                  className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-full border hairline-rule bg-ivory-50 px-4 py-2 text-xs font-semibold text-charcoal-900 hover:bg-ivory-200"
                >
                  <MapPin className="h-3.5 w-3.5 text-rescue-600" aria-hidden="true" />
                  Use my location for animal pin
                </button>
              </div>

              {geo.message && (
                <p role="status" className="m-0 text-xs text-charcoal-600">
                  {geo.message}
                </p>
              )}

              <InteractiveMap
                initialCenter={animalPin ?? geo.coords ?? env.map.defaultCenter}
                initialZoom={animalPin || geo.coords ? 13 : env.map.defaultZoom}
                focusRequest={focusRequest}
                heightClass="h-72"
                pins={mapPins}
                userLocation={geo.coords}
                selectedPosition={animalPin}
                selectedLabel="Animal location — drag to adjust"
                onSelectPosition={(coords) => {
                  setAnimalPin(coords)
                  setPinSource('manual')
                  setLocationError(null)
                }}
                onRequestRecenter={handleRequestLocation}
                recenterLoading={geo.status === 'loading'}
                onViewSampleArea={
                  showSampleData ? () => flyTo(SAMPLE_AREA_CENTER, 12) : undefined
                }
                showSampleLegend={showSampleData}
                caption="Click map or drag orange pin"
              />

              <div
                className={[
                  'rounded-lg border px-4 py-3 text-xs',
                  animalPin
                    ? 'border-forest-200 bg-forest-100/70 text-forest-900'
                    : 'border-charcoal-900/12 bg-ivory-50 text-charcoal-600',
                ].join(' ')}
              >
                {animalPin ? (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span>
                      <strong>Animal pin:</strong>{' '}
                      <span className="font-mono">{formatCoords(animalPin)}</span> (
                      {pinSource === 'from_browser' ? 'set from your location' : 'placed manually'})
                    </span>
                    {pinDistKm !== null && pinDistKm > 0.05 && (
                      <span>{pinDistKm.toFixed(1)} km from you</span>
                    )}
                  </div>
                ) : (
                  'No animal pin placed yet.'
                )}
              </div>

              {locationError && (
                <p role="alert" className="m-0 text-sm font-medium text-rescue-700">
                  {locationError}
                </p>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <label className="flex flex-col gap-1.5 text-sm font-medium text-charcoal-800">
                  Area / neighbourhood
                  <input
                    type="text"
                    value={locality}
                    onChange={(e) => setLocality(e.target.value)}
                    placeholder="e.g. Indiranagar, Lodhi Colony"
                    className="rounded-lg border hairline-rule bg-ivory-50 px-3.5 py-2.5 text-sm font-normal text-charcoal-900"
                  />
                </label>
                <label className="flex flex-col gap-1.5 text-sm font-medium text-charcoal-800">
                  Helpful landmark
                  <input
                    type="text"
                    value={locationLabel}
                    onChange={(e) => setLocationLabel(e.target.value)}
                    placeholder="e.g. Near pharmacy steps"
                    className="rounded-lg border hairline-rule bg-ivory-50 px-3.5 py-2.5 text-sm font-normal text-charcoal-900"
                  />
                </label>
              </div>
            </section>
          )}

          {step === 5 && (
            <section className="space-y-6">
              <div>
                <h2 className="font-editorial m-0 text-3xl font-normal text-charcoal-900">
                  Review your report
                </h2>
                <p className="mb-0 mt-2 text-sm text-charcoal-600">
                  Check the details below before sending this case for shelter review.
                </p>
              </div>

              <div className="divide-y divide-charcoal-900/12 rounded-2xl border hairline-rule bg-ivory-50 px-6">
                {photoPreviewUrl && (
                  <div className="flex items-center gap-4 py-4">
                    <img
                      src={photoPreviewUrl}
                      alt="Selected animal"
                      className="h-20 w-24 rounded-lg border hairline-rule object-cover"
                    />
                    <div className="text-sm text-charcoal-700">
                      <div className="font-medium text-charcoal-900">Photograph attached</div>
                      <div className="text-xs text-charcoal-500">
                        Visible to the shelter team reviewing this case
                      </div>
                    </div>
                  </div>
                )}
                <div className="grid grid-cols-3 gap-4 py-4 text-sm">
                  <span className="text-charcoal-500">Animal</span>
                  <span className="col-span-2 font-medium text-charcoal-900">
                    {SPECIES_LABELS[species]}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-4 py-4 text-sm">
                  <span className="text-charcoal-500">Conditions</span>
                  <span className="col-span-2 text-charcoal-900">
                    {conditions.map((c) => CONDITION_LABELS[c]).join(', ') || 'None selected'}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-4 py-4 text-sm">
                  <span className="text-charcoal-500">Location</span>
                  <span className="col-span-2 text-charcoal-900">
                    <div className="font-medium">
                      {locality || 'Reported area'} — {locationLabel || 'Map pin'}
                    </div>
                    {animalPin && (
                      <div className="font-mono text-xs text-charcoal-500">
                        {formatCoords(animalPin)}
                      </div>
                    )}
                  </span>
                </div>
                {notes.trim() && (
                  <div className="grid grid-cols-3 gap-4 py-4 text-sm">
                    <span className="text-charcoal-500">Notes</span>
                    <span className="col-span-2 text-charcoal-800">{notes}</span>
                  </div>
                )}
              </div>

              <label className="flex flex-col gap-1.5 text-sm font-medium text-charcoal-800 sm:max-w-sm">
                Optional callback note (private to shelter)
                <input
                  type="text"
                  value={reporterContact}
                  onChange={(e) => setReporterContact(e.target.value)}
                  placeholder="First name or phone (never shown publicly)"
                  className="rounded-lg border hairline-rule bg-ivory-50 px-3.5 py-2.5 text-sm font-normal text-charcoal-900"
                />
              </label>
            </section>
          )}

          {/* Step Navigation Controls */}
          <div className="flex flex-wrap items-center justify-between gap-4 border-t hairline-rule pt-6">
            {step > 1 ? (
              <button
                type="button"
                onClick={() => setStep((prev) => prev - 1)}
                className="inline-flex min-h-12 cursor-pointer items-center gap-2 rounded-full border hairline-rule bg-ivory-50 px-5 py-3 text-sm font-medium text-charcoal-800 hover:bg-ivory-200"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                Back
              </button>
            ) : (
              <Link
                to="/track"
                className="text-sm font-medium text-charcoal-600 no-underline hover:text-forest-800 hover:underline"
              >
                Already have a tracking ID?
              </Link>
            )}

            {step < 5 ? (
              <button
                type="button"
                onClick={handleNextStep}
                className="inline-flex min-h-12 cursor-pointer items-center gap-2 rounded-full bg-forest-800 px-6 py-3 text-sm font-semibold text-ivory-50 hover:bg-forest-900"
              >
                Continue
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            ) : (
              <button
                type="button"
                onClick={handleSubmit}
                disabled={submitting}
                className="inline-flex min-h-12 cursor-pointer items-center gap-2 rounded-full bg-rescue-600 px-7 py-3 text-sm font-semibold text-ivory-50 hover:bg-rescue-700 disabled:opacity-60"
              >
                {submitting ? 'Submitting…' : 'Submit Rescue Report'}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        {/* Calm Sticky Safety & Priority Companion */}
        <aside className="space-y-6 lg:col-span-5">
          <div className="rounded-2xl border hairline-rule bg-ivory-50 p-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="m-0 text-xs font-medium text-charcoal-500">Estimated priority</p>
                <div className="mt-1 flex items-baseline gap-2">
                  <span className="font-editorial text-4xl font-normal tabular-nums text-charcoal-900">
                    {urgency.score}
                  </span>
                  <span className="text-sm text-charcoal-500">/ 100</span>
                </div>
              </div>
              <UrgencyBadge level={urgency.level} />
            </div>

            <ul className="m-0 mt-4 list-none space-y-2 p-0 text-xs">
              {urgency.factors.slice(0, 4).map((factor, i) => (
                <li
                  key={i}
                  className="flex items-center justify-between gap-2 border-t hairline-rule pt-2 text-charcoal-700"
                >
                  <span>{factor.label}</span>
                  <span className="font-mono font-semibold text-forest-800">+{factor.points}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="rounded-2xl bg-forest-900 p-6 text-ivory-100">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.12em] text-rescue-200">
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                Safety guidance
              </div>
              {canSpeakLocally() && (
                <button
                  type="button"
                  onClick={handleSpeakToggle}
                  className="inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-full border border-ivory-100/25 bg-ivory-50/10 px-3 py-1 text-xs font-medium text-ivory-50 hover:bg-ivory-50/20"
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

            <h3 className="font-editorial m-0 mt-4 text-xl font-normal text-ivory-50">
              {guidance.speciesGuide.title}
            </h3>
            <ul className="m-0 mt-2 list-disc space-y-1.5 pl-4 text-sm leading-relaxed text-ivory-100/88">
              {guidance.speciesGuide.steps.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ul>
            <p className="mb-0 mt-4 border-t border-ivory-100/18 pt-3 text-xs leading-relaxed text-ice-200">
              {guidance.speciesGuide.caution}
            </p>
          </div>
        </aside>
      </div>
    </div>
  )
}
