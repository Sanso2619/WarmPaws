import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Camera,
  Check,
  CheckCircle2,
  Copy,
  KeyRound,
  MapPin,
  Navigation,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react'
import { InteractiveMap, type MapFocusRequest } from '@/components/common/InteractiveMap'
import { StatusBadge, UrgencyBadge } from '@/components/common/UrgencyBadge'
import { env } from '@/config/env'
import { useGeolocation } from '@/hooks/useGeolocation'
import { formatClockTime, formatCoords, haversineKm } from '@/services/geo'
import {
  formatPublicApiError,
  validatePhotoFile,
  type CreateReportResponse,
} from '@/services/publicApi'
import { publicApi } from '@/services/publicApiInstance'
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
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

export default function CitizenHome() {
  const navigate = useNavigate()
  const geo = useGeolocation()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const focusSeqRef = useRef(0)

  const [step, setStep] = useState<number>(1)
  const [focusRequest, setFocusRequest] = useState<MapFocusRequest | null>(null)

  // Photo state (File held in memory until uploaded directly to private S3 via presigned PUT)
  const [photoFile, setPhotoFile] = useState<File | null>(null)
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null)
  const [uploadedImageKey, setUploadedImageKey] = useState<string | null>(null)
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

  // Optional private contact & explicit email update consent
  const [reporterContact, setReporterContact] = useState('')
  const [reporterEmail, setReporterEmail] = useState('')
  const [emailUpdatesOptIn, setEmailUpdatesOptIn] = useState(false)

  // Submission & speech state
  const [submitStage, setSubmitStage] = useState<'idle' | 'uploading_photo' | 'submitting_report'>('idle')
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [submittedReport, setSubmittedReport] = useState<CreateReportResponse | null>(null)
  const [copiedId, setCopiedId] = useState(false)
  const [copiedToken, setCopiedToken] = useState(false)
  const [isSpeaking, setIsSpeaking] = useState(false)

  const submitting = submitStage !== 'idle'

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
    setSubmitError(null)
    const file = e.target.files?.[0]
    if (!file) return

    const validationError = validatePhotoFile(file)
    if (validationError) {
      setPhotoError(validationError)
      if (fileInputRef.current) fileInputRef.current.value = ''
      return
    }

    if (photoPreviewUrl) URL.revokeObjectURL(photoPreviewUrl)
    setPhotoFile(file)
    setUploadedImageKey(null)
    setPhotoPreviewUrl(URL.createObjectURL(file))
    const nextSuggestion = suggestSpeciesLocally(file.name, notes)
    if (nextSuggestion.confidence >= 0.7 && nextSuggestion.species !== 'other') {
      setSpecies(nextSuggestion.species)
    }
  }

  const handleRemovePhoto = () => {
    if (photoPreviewUrl) URL.revokeObjectURL(photoPreviewUrl)
    setPhotoFile(null)
    setUploadedImageKey(null)
    setPhotoPreviewUrl(null)
    setPhotoError(null)
    setSubmitError(null)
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

  const validateLocationStep = (): string | null => {
    if (!animalPin) {
      return 'Please place a pin on the map showing where the animal was found.'
    }
    if (locality.trim().length < 2) {
      return 'Please enter the area or neighbourhood name so the nearest shelter can respond.'
    }
    return null
  }

  const handleNextStep = () => {
    if (step === 4) {
      const err = validateLocationStep()
      if (err) {
        setLocationError(err)
        return
      }
      setLocationError(null)
    }
    setStep((prev) => Math.min(5, prev + 1))
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const handleSubmit = async () => {
    setSubmitError(null)

    const locErr = validateLocationStep()
    if (locErr || !animalPin) {
      setLocationError(locErr ?? 'Please place a pin where the animal was found.')
      setStep(4)
      return
    }

    const trimmedEmail = reporterEmail.trim().toLowerCase()
    if (emailUpdatesOptIn && (!trimmedEmail || !EMAIL_PATTERN.test(trimmedEmail))) {
      setSubmitError('Please enter a valid email address or uncheck email status updates.')
      return
    }
    if (trimmedEmail && !EMAIL_PATTERN.test(trimmedEmail)) {
      setSubmitError('Please enter a valid email address, or leave the email field empty.')
      return
    }

    if (!publicApi.isConfigured) {
      setSubmitError(
        env.hasInvalidApiBaseUrl
          ? 'The configured API address is invalid. Please contact the WarmPaws administrator.'
          : 'Online reporting is not connected yet. Set VITE_API_BASE_URL to submit reports to the backend.',
      )
      return
    }

    const result = await publicApi.submitReportWithPhoto({
      photo: photoFile,
      existingImageKey: uploadedImageKey,
      onStage: (stage) => setSubmitStage(stage),
      report: {
        neighbourhood: locality.trim(),
        locationLabel: locationLabel.trim() || formatCoords(animalPin),
        coordinates: animalPin,
        ...(geo.coords ? { reporterLocation: geo.coords } : {}),
        species,
        speciesConfirmedByHuman: confirmedSpecies,
        conditions: conditions.length > 0 ? conditions : ['other'],
        notes: notes.trim(),
        ambientTempC,
        windKph,
        ...(reporterContact.trim() ? { reporterContact: reporterContact.trim() } : {}),
        ...(trimmedEmail ? { reporterEmail: trimmedEmail } : {}),
        emailUpdatesOptIn,
      },
    })

    setSubmitStage('idle')

    if (!result.ok) {
      // Preserve every entered field & photo; cache uploaded imageKey only if still valid.
      setUploadedImageKey(result.uploadedImageKey ?? null)
      const prefix =
        result.stage === 'photo'
          ? 'Photo upload did not complete: '
          : 'Your report could not be submitted: '
      setSubmitError(`${prefix}${formatPublicApiError(result.failure)}`)
      return
    }

    setUploadedImageKey(null)
    setSubmittedReport(result.data)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const handleCopyValue = async (value: string, target: 'id' | 'token') => {
    try {
      await navigator.clipboard.writeText(value)
      if (target === 'id') {
        setCopiedId(true)
        setTimeout(() => setCopiedId(false), 2500)
      } else {
        setCopiedToken(true)
        setTimeout(() => setCopiedToken(false), 2500)
      }
    } catch {
      if (target === 'id') setCopiedId(false)
      else setCopiedToken(false)
    }
  }

  const handleTrackSubmitted = () => {
    if (!submittedReport) return
    // Pass tracking token solely through transient navigation state — never in the URL.
    navigate(`/track/${encodeURIComponent(submittedReport.caseId)}`, {
      state: { trackingToken: submittedReport.trackingToken },
    })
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
    setLocationError(null)
    setReporterContact('')
    setReporterEmail('')
    setEmailUpdatesOptIn(false)
    setSubmitError(null)
    setCopiedId(false)
    setCopiedToken(false)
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
            {submittedReport.message}
          </p>
        </div>

        {/* Save-once tracking token warning */}
        <div
          role="alert"
          className="flex items-start gap-3 rounded-xl border border-rescue-200 bg-rescue-50 p-4 text-sm text-rescue-900"
        >
          <KeyRound className="mt-0.5 h-5 w-5 shrink-0 text-rescue-700" aria-hidden="true" />
          <p className="m-0 leading-relaxed">
            <strong>Save your Case ID and tracking token now.</strong> For your privacy, the
            tracking token is shown only once and cannot be recovered if lost. You will need both
            values to check updates later.
          </p>
        </div>

        <div className="space-y-5 rounded-2xl border hairline-rule bg-ivory-50 p-6 md:p-8">
          <div>
            <p className="m-0 text-xs font-medium text-charcoal-500">Case ID</p>
            <div className="mt-1.5 flex flex-wrap items-center justify-between gap-3">
              <span className="font-mono text-2xl font-semibold tracking-tight text-forest-900 sm:text-3xl">
                {submittedReport.caseId}
              </span>
              <button
                type="button"
                onClick={() => handleCopyValue(submittedReport.caseId, 'id')}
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
          </div>

          <div className="border-t hairline-rule pt-5">
            <p className="m-0 text-xs font-medium text-charcoal-500">
              Private tracking token (keep safe — never shared in the URL)
            </p>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
              <code className="break-all rounded-lg border hairline-rule bg-ivory-100 px-3 py-2 font-mono text-xs font-semibold text-charcoal-900 sm:text-sm">
                {submittedReport.trackingToken}
              </code>
              <button
                type="button"
                onClick={() => handleCopyValue(submittedReport.trackingToken, 'token')}
                className="inline-flex min-h-10 shrink-0 cursor-pointer items-center gap-2 rounded-full border hairline-rule bg-ivory-100 px-4 py-2 text-xs font-semibold text-charcoal-900 hover:bg-ivory-200"
              >
                {copiedToken ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-forest-700" aria-hidden="true" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    Copy token
                  </>
                )}
              </button>
            </div>
          </div>

          <div className="grid gap-4 border-t hairline-rule pt-5 text-sm sm:grid-cols-2">
            <div>
              <div className="text-xs text-charcoal-500">Animal</div>
              <div className="mt-0.5 font-medium text-charcoal-900">
                {SPECIES_LABELS[submittedReport.species]}
              </div>
            </div>
            <div>
              <div className="text-xs text-charcoal-500">Status &amp; priority</div>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <StatusBadge status={submittedReport.status} />
                <UrgencyBadge level={submittedReport.urgencyLevel} />
              </div>
            </div>
            <div>
              <div className="text-xs text-charcoal-500">Area</div>
              <div className="mt-0.5 font-medium text-charcoal-900">
                {submittedReport.neighbourhood}
              </div>
            </div>
            <div>
              <div className="text-xs text-charcoal-500">Submitted</div>
              <div className="mt-0.5 font-medium text-charcoal-900">
                {formatClockTime(submittedReport.createdAt)}
              </div>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={handleTrackSubmitted}
            className="inline-flex min-h-12 cursor-pointer items-center gap-2 rounded-full bg-forest-800 px-6 py-3 text-sm font-semibold text-ivory-50 hover:bg-forest-900"
          >
            Track this report
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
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

      {!publicApi.isConfigured && (
        <div
          role="status"
          className="rounded-xl border border-ice-200 bg-ice-50 px-5 py-3.5 text-sm text-ice-900"
        >
          {env.hasInvalidApiBaseUrl
            ? 'The configured API URL is invalid. Use an HTTPS URL (or localhost for local development) in VITE_API_BASE_URL.'
            : 'Online reporting is not connected yet. Set VITE_API_BASE_URL to submit reports directly to the WarmPaws backend.'}
        </div>
      )}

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
              disabled={submitting}
              className={[
                'inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-full border px-4 py-1.5 text-xs font-semibold transition-colors disabled:opacity-60',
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
                    <span className="truncate text-xs text-charcoal-600">
                      {photoFile?.name}
                      {uploadedImageKey ? ' · uploaded and ready to attach' : ''}
                    </span>
                    <div className="flex gap-2">
                      <label className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-full border hairline-rule bg-ivory-50 px-4 py-2 text-xs font-semibold text-charcoal-800 hover:bg-ivory-200">
                        <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                        Replace
                        <input
                          ref={fileInputRef}
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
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
                    JPG, PNG, or WebP · up to 5 MB · optional if it is unsafe to pause
                  </span>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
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
                Privacy note: photographs are uploaded directly to private storage, stripped of
                camera/GPS metadata, and shown only to the verified shelter team reviewing this
                report.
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
                  Suggested from your notes or filename:{' '}
                  <strong>{SPECIES_LABELS[suggestion.species]}</strong> (local suggestion—not a
                  veterinary diagnosis). Please confirm or change it below.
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
                  Select all signs that apply. Final priority is calculated by the server when your
                  report is submitted.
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
                  maxLength={1000}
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
                pins={[]}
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

              <div className="grid gap-4 sm:grid-cols-2">
                <label className="flex flex-col gap-1.5 text-sm font-medium text-charcoal-800">
                  <span>
                    Area / neighbourhood <span className="text-rescue-700">*</span>
                  </span>
                  <input
                    type="text"
                    maxLength={120}
                    value={locality}
                    onChange={(e) => {
                      setLocality(e.target.value)
                      if (locationError) setLocationError(null)
                    }}
                    placeholder="e.g. Indiranagar, Lodhi Colony"
                    className="rounded-lg border hairline-rule bg-ivory-50 px-3.5 py-2.5 text-sm font-normal text-charcoal-900"
                  />
                </label>
                <label className="flex flex-col gap-1.5 text-sm font-medium text-charcoal-800">
                  Helpful landmark
                  <input
                    type="text"
                    maxLength={200}
                    value={locationLabel}
                    onChange={(e) => setLocationLabel(e.target.value)}
                    placeholder="e.g. Near pharmacy steps"
                    className="rounded-lg border hairline-rule bg-ivory-50 px-3.5 py-2.5 text-sm font-normal text-charcoal-900"
                  />
                </label>
              </div>

              {locationError && (
                <p role="alert" className="m-0 text-sm font-medium text-rescue-700">
                  {locationError}
                </p>
              )}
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
                        {uploadedImageKey
                          ? 'Already uploaded safely and ready to link'
                          : 'Uploaded privately to secure storage when you submit'}
                      </div>
                    </div>
                  </div>
                )}
                <div className="grid grid-cols-3 gap-4 py-4 text-sm">
                  <span className="text-charcoal-500">Animal</span>
                  <span className="col-span-2 font-medium text-charcoal-900">
                    {SPECIES_LABELS[species]}
                    {confirmedSpecies ? ' (confirmed)' : ''}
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
                      {locality.trim() || 'Area required'} — {locationLabel.trim() || 'Map pin'}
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

              <div className="grid gap-4 sm:grid-cols-2">
                <label className="flex flex-col gap-1.5 text-sm font-medium text-charcoal-800">
                  Optional callback note (private to shelter)
                  <input
                    type="text"
                    maxLength={120}
                    value={reporterContact}
                    onChange={(e) => setReporterContact(e.target.value)}
                    placeholder="First name or phone (never public)"
                    className="rounded-lg border hairline-rule bg-ivory-50 px-3.5 py-2.5 text-sm font-normal text-charcoal-900"
                  />
                </label>
                <label className="flex flex-col gap-1.5 text-sm font-medium text-charcoal-800">
                  Optional email for status updates
                  <input
                    type="email"
                    maxLength={160}
                    value={reporterEmail}
                    onChange={(e) => setReporterEmail(e.target.value)}
                    placeholder="you@example.com (never public)"
                    className="rounded-lg border hairline-rule bg-ivory-50 px-3.5 py-2.5 text-sm font-normal text-charcoal-900"
                  />
                </label>
              </div>

              <label className="flex cursor-pointer items-start gap-3 rounded-xl border hairline-rule bg-ivory-50 p-4 text-xs leading-relaxed text-charcoal-700">
                <input
                  type="checkbox"
                  checked={emailUpdatesOptIn}
                  onChange={(e) => setEmailUpdatesOptIn(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-forest-800"
                />
                <span>
                  I opt in to receive email updates about this report&rsquo;s public rescue status.
                  Exact location and tracking tokens are never included in emails.
                </span>
              </label>

              {submitError && (
                <div
                  role="alert"
                  className="space-y-3 rounded-xl border border-rescue-200 bg-rescue-50 p-4 text-sm text-rescue-900"
                >
                  <p className="m-0 leading-relaxed">{submitError}</p>
                  <button
                    type="button"
                    onClick={handleSubmit}
                    disabled={submitting}
                    className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full border border-rescue-300 bg-ivory-50 px-4 py-1.5 text-xs font-semibold text-rescue-800 hover:bg-ivory-100 disabled:opacity-60"
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    Retry submission
                  </button>
                </div>
              )}
            </section>
          )}

          {/* Step Navigation Controls */}
          <div className="flex flex-wrap items-center justify-between gap-4 border-t hairline-rule pt-6">
            {step > 1 ? (
              <button
                type="button"
                disabled={submitting}
                onClick={() => setStep((prev) => prev - 1)}
                className="inline-flex min-h-12 cursor-pointer items-center gap-2 rounded-full border hairline-rule bg-ivory-50 px-5 py-3 text-sm font-medium text-charcoal-800 hover:bg-ivory-200 disabled:opacity-60"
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
                {submitStage === 'uploading_photo'
                  ? 'Uploading photograph…'
                  : submitStage === 'submitting_report'
                    ? 'Submitting rescue report…'
                    : 'Submit Rescue Report'}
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
