import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, ArrowRight, CheckCircle2, Shield, Volume2, VolumeX } from 'lucide-react'
import {
  ALL_SPECIES_GUIDES,
  GENERAL_WINTER_GUIDE,
  getReviewedSafetyGuidance,
} from '@/services/safetyGuidance'
import { canSpeakLocally, speakGuidanceLocally, stopLocalSpeech } from '@/services/speech'
import { SPECIES_LABELS, type Species } from '@/services/types'

const VEHICLE_CHECKS = [
  {
    id: 'tap',
    title: 'Tap firmly on the bonnet three times',
    detail: 'Gives sleeping cats or small animals inside the engine area a calm warning.',
  },
  {
    id: 'wheels',
    title: 'Check inside front and rear wheel arches',
    detail: 'Animals frequently perch directly on top of warm tyres overnight.',
  },
  {
    id: 'under',
    title: 'Glance beneath the vehicle before sunrise',
    detail: 'Use a torch in dim parking lots or covered lanes during foggy mornings.',
  },
  {
    id: 'pause',
    title: 'Wait 15 seconds before turning the ignition',
    detail: 'Leaves time for a startled animal to walk clear before the engine starts.',
  },
]

const URGENT_SIGNS = [
  'Unresponsive, limp, or breathing very slowly',
  'Visible bleeding, broken limb, or inability to stand',
  'Soaked or icy coat in freezing temperatures',
  'Very young puppy or kitten completely alone',
  'Trapped under a vehicle or near moving traffic',
]

export default function SafetyPage() {
  const [checkedIds, setCheckedIds] = useState<string[]>([])
  const [activeSpecies, setActiveSpecies] = useState<Species>('dog')
  const [isSpeaking, setIsSpeaking] = useState(false)

  useEffect(() => {
    return () => stopLocalSpeech()
  }, [])

  const toggleCheck = (id: string) => {
    setCheckedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    )
  }

  const allChecked = checkedIds.length === VEHICLE_CHECKS.length
  const guide = ALL_SPECIES_GUIDES[activeSpecies]

  const handleSpeak = () => {
    if (isSpeaking) {
      stopLocalSpeech()
      setIsSpeaking(false)
      return
    }
    const script = getReviewedSafetyGuidance(activeSpecies, []).spokenScript
    const started = speakGuidanceLocally(script, () => setIsSpeaking(false))
    setIsSpeaking(started)
  }

  return (
    <div className="space-y-16">
      <header className="max-w-3xl border-b hairline-rule pb-10">
        <p className="m-0 text-xs font-semibold uppercase tracking-[0.16em] text-ice-600">
          Winter Safety
        </p>
        <h1 className="font-editorial m-0 mt-3 text-[clamp(2.3rem,4.5vw,3.75rem)] font-normal leading-[1.06] text-charcoal-900">
          Simple ways to keep animals safe in the cold.
        </h1>
        <p className="mb-0 mt-4 text-base leading-relaxed text-charcoal-700 md:text-lg">
          Reviewed, practical guidance you can follow before driving, walking past a quiet lane, or
          waiting for a rescue team to arrive.
        </p>
      </header>

      {/* Vehicle Safety Checklist */}
      <section className="rounded-2xl bg-forest-900 p-7 text-ivory-100 md:p-10">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-xl">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.14em] text-rescue-200">
              <Shield className="h-4 w-4" aria-hidden="true" />
              Cold-morning vehicle check
            </div>
            <h2 className="font-editorial m-0 mt-2 text-3xl font-normal text-ivory-50">
              Take thirty seconds before you start your engine
            </h2>
          </div>
          <span
            className={[
              'rounded-full px-4 py-1.5 text-xs font-semibold',
              allChecked
                ? 'bg-ivory-50 text-forest-900'
                : 'border border-ivory-100/25 text-ivory-100/85',
            ].join(' ')}
          >
            {allChecked
              ? 'All 4 checks complete'
              : `${checkedIds.length} of ${VEHICLE_CHECKS.length} checked`}
          </span>
        </div>

        <div className="mt-7 grid gap-3 sm:grid-cols-2">
          {VEHICLE_CHECKS.map((step) => {
            const done = checkedIds.includes(step.id)
            return (
              <button
                key={step.id}
                type="button"
                onClick={() => toggleCheck(step.id)}
                aria-pressed={done}
                className={[
                  'flex min-h-20 cursor-pointer items-start gap-3 rounded-xl border p-4 text-left transition-colors',
                  done
                    ? 'border-ivory-100/50 bg-forest-700/85'
                    : 'border-ivory-100/18 bg-forest-950/35 hover:bg-forest-800/75',
                ].join(' ')}
              >
                <CheckCircle2
                  className={[
                    'mt-0.5 h-5 w-5 shrink-0',
                    done ? 'text-rescue-200' : 'text-ivory-100/40',
                  ].join(' ')}
                  aria-hidden="true"
                />
                <span>
                  <span className="block text-sm font-semibold text-ivory-50">{step.title}</span>
                  <span className="mt-1 block text-xs leading-relaxed text-ivory-100/78">
                    {step.detail}
                  </span>
                </span>
              </button>
            )
          })}
        </div>
      </section>

      {/* Species-appropriate immediate care */}
      <section className="grid gap-10 md:grid-cols-12">
        <div className="space-y-4 md:col-span-5">
          <p className="m-0 text-xs font-semibold uppercase tracking-[0.16em] text-forest-700">
            By animal type
          </p>
          <h2 className="font-editorial m-0 text-3xl font-normal text-charcoal-900">
            Calm first steps while waiting for help
          </h2>
          <p className="m-0 text-sm leading-relaxed text-charcoal-600">
            These notes help prevent accidental harm while trained responders are on the way. They
            do not replace veterinary care.
          </p>
          <div className="flex flex-wrap gap-2 pt-2">
            {(Object.keys(SPECIES_LABELS) as Species[]).map((sp) => (
              <button
                key={sp}
                type="button"
                onClick={() => {
                  stopLocalSpeech()
                  setIsSpeaking(false)
                  setActiveSpecies(sp)
                }}
                className={[
                  'min-h-10 cursor-pointer rounded-full border px-4 py-2 text-xs font-semibold transition-colors',
                  activeSpecies === sp
                    ? 'border-forest-800 bg-forest-800 text-ivory-50'
                    : 'border-charcoal-900/18 bg-ivory-50 text-charcoal-800 hover:bg-ivory-200',
                ].join(' ')}
              >
                {SPECIES_LABELS[sp]}
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-2xl border hairline-rule bg-ivory-50 p-7 md:col-span-7 md:p-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="font-editorial m-0 text-3xl font-normal text-charcoal-900">
              {guide.title}
            </h3>
            {canSpeakLocally() && (
              <button
                type="button"
                onClick={handleSpeak}
                className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full border hairline-rule bg-ivory-100 px-3.5 py-1.5 text-xs font-semibold text-charcoal-800 hover:bg-ivory-200"
              >
                {isSpeaking ? (
                  <>
                    <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
                    Stop audio
                  </>
                ) : (
                  <>
                    <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Listen to steps
                  </>
                )}
              </button>
            )}
          </div>

          <ol className="m-0 mt-5 list-decimal space-y-3 pl-5 text-base leading-relaxed text-charcoal-800">
            {guide.steps.map((step, idx) => (
              <li key={idx}>{step}</li>
            ))}
          </ol>

          <div className="mt-6 border-t hairline-rule pt-4 text-sm text-charcoal-700">
            <strong className="font-semibold text-charcoal-900">Keep in mind:</strong>{' '}
            {guide.caution}
          </div>

          <div className="mt-8 border-t hairline-rule pt-6">
            <h4 className="font-editorial m-0 text-xl font-normal text-charcoal-900">
              {GENERAL_WINTER_GUIDE.title}
            </h4>
            <ul className="m-0 mt-3 list-disc space-y-2 pl-5 text-sm leading-relaxed text-charcoal-700">
              {GENERAL_WINTER_GUIDE.steps.map((step, idx) => (
                <li key={idx}>{step}</li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* Urgent Warning Signs */}
      <section className="grid gap-8 border-t hairline-rule pt-12 md:grid-cols-12 md:items-start">
        <div className="md:col-span-5">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.14em] text-rescue-700">
            <AlertTriangle className="h-4 w-4" aria-hidden="true" />
            When to request urgent help
          </div>
          <h2 className="font-editorial m-0 mt-2 text-3xl font-normal text-charcoal-900">
            Report immediately if you notice any of these signs
          </h2>
        </div>

        <div className="space-y-6 md:col-span-7">
          <ul className="m-0 list-none divide-y divide-charcoal-900/12 p-0">
            {URGENT_SIGNS.map((sign) => (
              <li key={sign} className="flex items-center gap-3 py-3 text-base text-charcoal-800">
                <span className="h-2 w-2 shrink-0 rounded-full bg-rescue-600" aria-hidden="true" />
                {sign}
              </li>
            ))}
          </ul>

          <Link
            to="/report"
            className="inline-flex min-h-12 items-center gap-2 rounded-full bg-rescue-600 px-6 py-3 text-sm font-semibold text-ivory-50 no-underline transition-colors hover:bg-rescue-700"
          >
            Report an Animal Now
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
      </section>
    </div>
  )
}
