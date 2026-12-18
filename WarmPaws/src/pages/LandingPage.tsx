import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { ArrowRight, ChevronDown } from 'lucide-react'
import { WinterScene } from '@/components/story/WinterScene'
import { getActiveChapterIndex, STORY_CHAPTERS } from '@/components/story/chapters'
import { useWarmPawsStore } from '@/services/dataStore'
import { describeDataSource } from '@/config/env'

gsap.registerPlugin(ScrollTrigger)

const PILLARS = [
  {
    index: '01',
    title: 'Rescue',
    to: '/citizen',
    subtitle: 'Report, confirm, stabilise',
    description:
      'Submit a photograph, map pin, and observed cold-stress signs. Receive an explainable urgency score, human-confirmed species suggestion, and immediate reviewed safety guidance.',
    cta: 'Open Rescue view',
  },
  {
    index: '02',
    title: 'Shelter',
    to: '/volunteer',
    subtitle: 'Match nearby care & supplies',
    description:
      'Toggle availability, track blankets and insulated boxes on hand, accept nearby urgent cases ranked by distance, and advance status from dispatch through sheltered.',
    cta: 'Open Shelter view',
  },
  {
    index: '03',
    title: 'Protect',
    to: '/protect',
    subtitle: 'Prevent before exposure escalates',
    description:
      'Run the morning vehicle warm-engine checklist, log non-emergency community sightings, and flag icy stretches, broken night shelters, or foggy road crossings.',
    cta: 'Open Protect view',
  },
  {
    index: '04',
    title: 'Predict',
    to: '/admin',
    subtitle: 'Explainable winter-risk priorities',
    description:
      'Inspect weighted cold-exposure scores by neighbourhood, compare shelter capacity against open reports, and identify unmet blanket and carrier deficits ahead of cold waves.',
    cta: 'Open Predict view',
  },
] as const

const AWS_INTENT = [
  { name: 'AWS Amplify', role: 'Hosting (amplify.yml ready)' },
  { name: 'API Gateway + Lambda', role: 'REST API adapter wired' },
  { name: 'DynamoDB', role: 'Planned persistence' },
  { name: 'Amazon S3', role: 'Planned photo uploads' },
  { name: 'Amazon Bedrock', role: 'Planned species assist' },
  { name: 'Amazon Location', role: 'Tile URL env-ready' },
  { name: 'SNS + EventBridge', role: 'Planned alerts & scans' },
  { name: 'Amazon Polly', role: 'Planned spoken guidance' },
]

export default function LandingPage() {
  const storyTrackRef = useRef<HTMLDivElement>(null)
  const progressRef = useRef(0)
  const [activeIndex, setActiveIndex] = useState(0)
  const [pastHero, setPastHero] = useState(false)
  const { reports, volunteers, hazards, neighbourhoodRisks } = useWarmPawsStore()

  useEffect(() => {
    const track = storyTrackRef.current
    if (!track) return

    const ctx = gsap.context(() => {
      ScrollTrigger.create({
        trigger: track,
        start: 'top top',
        end: 'bottom bottom',
        scrub: 0.55,
        onUpdate: (self) => {
          progressRef.current = self.progress
          const idx = getActiveChapterIndex(self.progress)
          setActiveIndex((prev) => (prev === idx ? prev : idx))
          setPastHero(self.progress > 0.992)
        },
      })
    }, track)

    return () => ctx.revert()
  }, [])

  const scrollToChapter = (chapterIndex: number) => {
    const track = storyTrackRef.current
    if (!track) return
    const chapter = STORY_CHAPTERS[chapterIndex]
    const targetProgress = chapter.start + (chapter.end - chapter.start) * 0.42
    const maxScroll = track.offsetHeight - window.innerHeight
    const y = track.offsetTop + Math.max(0, maxScroll * targetProgress)
    window.scrollTo({ top: y, behavior: 'smooth' })
  }

  const openCases = reports.filter((r) => r.status !== 'sheltered' && r.status !== 'closed').length
  const criticalCases = reports.filter(
    (r) => r.urgency.level === 'critical' && r.status !== 'sheltered' && r.status !== 'closed',
  ).length
  const availableVols = volunteers.filter((v) => v.availability === 'available').length
  const activeHazards = hazards.filter((h) => !h.resolved).length
  const topRisk = neighbourhoodRisks[0]

  return (
    <div className="min-h-svh bg-ivory-100 text-charcoal-900">
      {/* Editorial Top Bar */}
      <header
        className={[
          'fixed inset-x-0 top-0 z-40 transition-colors duration-500',
          pastHero
            ? 'border-b border-charcoal-900/12 bg-ivory-100/95 text-charcoal-900 backdrop-blur-sm'
            : 'bg-gradient-to-b from-charcoal-950/55 via-charcoal-950/20 to-transparent text-ivory-50',
        ].join(' ')}
      >
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-6 py-4 md:px-10">
          <Link to="/" className="flex items-baseline gap-2.5 no-underline">
            <span className="font-editorial text-2xl font-medium tracking-tight">WarmPaws</span>
            <span
              className={[
                'hidden text-[11px] uppercase tracking-[0.2em] sm:inline',
                pastHero ? 'text-charcoal-500' : 'text-ivory-100/75',
              ].join(' ')}
            >
              Winter Protection
            </span>
          </Link>

          <nav aria-label="Primary navigation" className="hidden items-center gap-7 text-sm md:flex">
            {[
              { to: '/citizen', label: 'Rescue' },
              { to: '/volunteer', label: 'Shelter' },
              { to: '/protect', label: 'Protect' },
              { to: '/admin', label: 'Predict' },
            ].map((item) => (
              <Link
                key={item.to}
                to={item.to}
                className={[
                  'no-underline transition-opacity hover:opacity-100',
                  pastHero ? 'text-charcoal-700' : 'text-ivory-100/85',
                ].join(' ')}
              >
                {item.label}
              </Link>
            ))}
          </nav>

          <Link
            to="/citizen"
            className="inline-flex items-center gap-2 rounded-full bg-rescue-600 px-4 py-2 text-xs font-semibold uppercase tracking-[0.12em] text-ivory-50 no-underline transition-colors hover:bg-rescue-700"
          >
            Report now
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>
      </header>

      {/* Scroll-Driven 3D Storytelling Track */}
      <section
        ref={storyTrackRef}
        aria-label="WarmPaws winter storytelling sequence"
        className="relative h-[540vh] w-full bg-[#13222e]"
      >
        <div className="sticky top-0 h-svh w-full overflow-hidden">
          <WinterScene progressRef={progressRef} />

          {/* Subtle directional vignette scrims for editorial readability */}
          <div
            className="pointer-events-none absolute inset-0"
            aria-hidden="true"
            style={{
              background:
                'radial-gradient(ellipse at 55% 48%, rgba(16,28,36,0) 34%, rgba(12,20,26,0.48) 100%), linear-gradient(180deg, rgba(12,22,28,0.28) 0%, rgba(12,22,28,0) 24%, rgba(12,22,28,0) 70%, rgba(12,22,28,0.45) 100%)',
            }}
          />

          {/* Synchronized Editorial Story Copy */}
          <div className="pointer-events-none absolute inset-0 mx-auto flex max-w-7xl items-center px-6 md:px-12">
            {STORY_CHAPTERS.map((chapter, idx) => {
              const isActive = idx === activeIndex
              const alignmentClass =
                chapter.align === 'right'
                  ? 'ml-auto max-w-lg text-left md:text-right'
                  : chapter.align === 'center'
                    ? 'mx-auto max-w-2xl text-center'
                    : 'mr-auto max-w-lg text-left'

              return (
                <article
                  key={chapter.id}
                  aria-hidden={!isActive}
                  className={[
                    'absolute inset-x-6 transition-all duration-700 ease-out md:inset-x-12',
                    isActive
                      ? 'translate-y-0 opacity-100'
                      : idx < activeIndex
                        ? '-translate-y-6 opacity-0'
                        : 'translate-y-6 opacity-0',
                  ].join(' ')}
                >
                  <div className={alignmentClass}>
                    <div
                      className={[
                        'mb-3 inline-flex items-center gap-3 text-[11px] font-semibold uppercase tracking-[0.22em] text-ice-200',
                        chapter.align === 'right' ? 'md:flex-row-reverse' : '',
                      ].join(' ')}
                    >
                      <span className="font-editorial text-sm italic text-rescue-200">
                        {chapter.numeral}
                      </span>
                      <span className="h-px w-8 bg-ivory-100/35" aria-hidden="true" />
                      <span>{chapter.eyebrow}</span>
                    </div>

                    <h1 className="font-editorial m-0 text-[clamp(2.2rem,5vw,4.35rem)] font-normal leading-[1.06] tracking-[-0.02em] text-ivory-50 drop-shadow-[0_2px_18px_rgba(0,0,0,0.45)]">
                      {chapter.title}
                    </h1>

                    <p className="mt-5 text-[15px] leading-relaxed text-ivory-100/88 drop-shadow-[0_1px_12px_rgba(0,0,0,0.45)] md:text-base">
                      {chapter.body}
                    </p>

                    {chapter.metricLabel && chapter.metricValue && (
                      <div
                        className={[
                          'mt-6 inline-flex flex-col border-t border-ivory-100/30 pt-3',
                          chapter.align === 'right' ? 'md:items-end' : 'items-start',
                        ].join(' ')}
                      >
                        <span className="text-[10px] uppercase tracking-[0.2em] text-ice-200/80">
                          {chapter.metricLabel}
                        </span>
                        <span className="mt-0.5 font-editorial text-lg text-ivory-50">
                          {chapter.metricValue}
                        </span>
                      </div>
                    )}

                    {chapter.cta && (
                      <div className="pointer-events-auto mt-8 flex flex-wrap items-center justify-center gap-3">
                        <Link
                          to={chapter.cta.primaryTo}
                          className="inline-flex items-center gap-2 rounded-full bg-rescue-600 px-6 py-3 text-sm font-semibold text-ivory-50 no-underline transition-colors hover:bg-rescue-700"
                        >
                          {chapter.cta.primaryLabel}
                          <ArrowRight className="h-4 w-4" aria-hidden="true" />
                        </Link>
                        <Link
                          to={chapter.cta.secondaryTo}
                          className="inline-flex items-center gap-2 rounded-full border border-ivory-100/45 bg-charcoal-950/25 px-6 py-3 text-sm font-medium text-ivory-50 no-underline backdrop-blur-[2px] transition-colors hover:bg-ivory-50 hover:text-forest-900"
                        >
                          {chapter.cta.secondaryLabel}
                        </Link>
                      </div>
                    )}
                  </div>
                </article>
              )
            })}
          </div>

          {/* Right-edge Chapter Progress Rail */}
          <nav
            aria-label="Story chapters"
            className="absolute right-5 top-1/2 z-20 hidden -translate-y-1/2 flex-col items-center gap-3 md:flex"
          >
            {STORY_CHAPTERS.map((chapter, idx) => {
              const active = idx === activeIndex
              return (
                <button
                  key={chapter.id}
                  type="button"
                  onClick={() => scrollToChapter(idx)}
                  aria-label={`Jump to chapter ${chapter.numeral}: ${chapter.eyebrow}`}
                  className="group flex cursor-pointer items-center gap-2 border-0 bg-transparent p-1"
                >
                  <span
                    className={[
                      'block h-px transition-all duration-300',
                      active
                        ? 'w-7 bg-rescue-500'
                        : 'w-3 bg-ivory-100/40 group-hover:w-5 group-hover:bg-ivory-100/80',
                    ].join(' ')}
                  />
                  <span
                    className={[
                      'font-editorial text-[11px] transition-opacity',
                      active ? 'text-ivory-50 opacity-100' : 'text-ivory-100/50 opacity-70',
                    ].join(' ')}
                  >
                    {chapter.numeral}
                  </span>
                </button>
              )
            })}
          </nav>

          {/* Subtle scroll prompt on opening frame */}
          <div
            className={[
              'pointer-events-none absolute bottom-7 left-1/2 flex -translate-x-1/2 flex-col items-center gap-1.5 text-ivory-100/75 transition-opacity duration-500',
              activeIndex === 0 ? 'opacity-100' : 'opacity-0',
            ].join(' ')}
          >
            <span className="text-[10px] uppercase tracking-[0.24em]">Scroll to follow</span>
            <ChevronDown className="h-4 w-4 animate-bounce" aria-hidden="true" />
          </div>

          {/* Transparent asset/data honesty note */}
          <p className="pointer-events-none absolute bottom-4 left-6 hidden text-[11px] text-ivory-100/55 md:block">
            Procedural 3D winter sequence · Built for WeMakeDevs × AWS Bharat Builds 2026
          </p>
        </div>
      </section>

      {/* Editorial Warm Ivory Platform Section */}
      <main id="main" className="bg-ivory-100">
        {/* Intro statement */}
        <section className="border-b hairline-rule px-6 py-24 md:px-10 md:py-32">
          <div className="mx-auto max-w-6xl">
            <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-forest-700">
              Platform Architecture
            </p>
            <div className="mt-5 grid gap-10 md:grid-cols-12 md:items-end">
              <h2 className="font-editorial m-0 text-[clamp(2.1rem,4.2vw,3.5rem)] font-normal leading-[1.08] tracking-[-0.02em] text-charcoal-900 md:col-span-8">
                Designed for calm coordination during the coldest hours of the night.
              </h2>
              <p className="m-0 text-sm leading-relaxed text-charcoal-700 md:col-span-4">
                Every workflow prioritises human judgment, explainable urgency scores, and
                transparent status updates—never black-box automation.
              </p>
            </div>
          </div>
        </section>

        {/* Four Core Pillars */}
        <section className="px-6 py-20 md:px-10 md:py-24">
          <div className="mx-auto grid max-w-6xl gap-x-10 gap-y-14 md:grid-cols-2">
            {PILLARS.map((pillar) => (
              <article
                key={pillar.title}
                className="flex flex-col border-t hairline-rule pt-7"
              >
                <div className="flex items-baseline justify-between gap-4">
                  <span className="font-mono text-xs text-rescue-600">{pillar.index}</span>
                  <span className="text-xs uppercase tracking-[0.16em] text-charcoal-500">
                    {pillar.subtitle}
                  </span>
                </div>
                <h3 className="font-editorial m-0 mt-4 text-3xl font-normal text-forest-900">
                  {pillar.title}
                </h3>
                <p className="mt-3 flex-1 text-[15px] leading-relaxed text-charcoal-700">
                  {pillar.description}
                </p>
                <Link
                  to={pillar.to}
                  className="mt-6 inline-flex w-fit items-center gap-2 text-sm font-semibold text-forest-800 no-underline underline-offset-4 transition-colors hover:text-rescue-600 hover:underline"
                >
                  {pillar.cta}
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </article>
            ))}
          </div>
        </section>

        {/* Simulated Live Snapshot Band (clearly labelled) */}
        <section className="border-y hairline-rule bg-ivory-200/70 px-6 py-16 md:px-10">
          <div className="mx-auto max-w-6xl">
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-rescue-700">
                  Simulated Demo Snapshot · New Delhi Area
                </p>
                <h2 className="font-editorial m-0 mt-1 text-2xl font-normal text-charcoal-900 md:text-3xl">
                  Current state inside your local browser session
                </h2>
              </div>
              <span className="rounded-full border border-charcoal-900/15 bg-ivory-50 px-3 py-1 text-[11px] font-medium text-charcoal-700">
                No real animals or NGOs connected
              </span>
            </div>

            <div className="mt-10 grid grid-cols-2 gap-8 md:grid-cols-4">
              <div>
                <div className="font-editorial text-4xl font-normal text-charcoal-900 tabular-nums md:text-5xl">
                  {openCases}
                </div>
                <p className="mt-1.5 text-xs uppercase tracking-[0.14em] text-charcoal-500">
                  Open cases ({criticalCases} critical)
                </p>
              </div>
              <div>
                <div className="font-editorial text-4xl font-normal text-forest-800 tabular-nums md:text-5xl">
                  {availableVols}
                </div>
                <p className="mt-1.5 text-xs uppercase tracking-[0.14em] text-charcoal-500">
                  Available demo volunteers
                </p>
              </div>
              <div>
                <div className="font-editorial text-4xl font-normal text-charcoal-900 tabular-nums md:text-5xl">
                  {activeHazards}
                </div>
                <p className="mt-1.5 text-xs uppercase tracking-[0.14em] text-charcoal-500">
                  Active winter hazards
                </p>
              </div>
              <div>
                <div className="font-editorial text-4xl font-normal text-rescue-600 tabular-nums md:text-5xl">
                  {topRisk?.overallScore ?? 0}
                </div>
                <p className="mt-1.5 text-xs uppercase tracking-[0.14em] text-charcoal-500">
                  Top risk · {topRisk?.name ?? '—'}
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Honest AWS Integration Intent Section */}
        <section className="px-6 py-20 md:px-10 md:py-24">
          <div className="mx-auto max-w-6xl">
            <div className="grid gap-10 md:grid-cols-12">
              <div className="md:col-span-5">
                <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-forest-700">
                  Cloud Readiness
                </p>
                <h2 className="font-editorial m-0 mt-3 text-3xl font-normal leading-tight text-charcoal-900">
                  Built honestly for AWS integration.
                </h2>
                <p className="mt-4 text-sm leading-relaxed text-charcoal-700">
                  WarmPaws runs today as a clean, working frontend MVP using clearly labelled
                  simulated data and zero hardcoded secrets. Frontend adapters are structured
                  to connect to live AWS services once provisioned.
                </p>
                <Link
                  to="/admin"
                  className="mt-5 inline-flex items-center gap-2 text-sm font-semibold text-forest-800 no-underline hover:text-rescue-600 hover:underline"
                >
                  View integration readiness table
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </div>
              <div className="grid grid-cols-1 gap-x-8 gap-y-4 sm:grid-cols-2 md:col-span-7">
                {AWS_INTENT.map((svc) => (
                  <div key={svc.name} className="border-t hairline-rule pt-3">
                    <div className="text-sm font-semibold text-charcoal-900">{svc.name}</div>
                    <div className="mt-0.5 text-xs text-charcoal-500">{svc.role}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Editorial Forest-Green Footer */}
      <footer className="bg-forest-900 px-6 py-14 text-ivory-100 md:px-10">
        <div className="mx-auto flex max-w-6xl flex-col justify-between gap-8 md:flex-row md:items-end">
          <div>
            <div className="font-editorial text-3xl font-normal text-ivory-50">WarmPaws</div>
            <p className="mt-2 max-w-md text-xs leading-relaxed text-ivory-100/70">
              Winter animal rescue and protection platform built for WeMakeDevs × AWS Bharat
              Builds: Winter Hacks 2026. Data source: {describeDataSource()}.
            </p>
          </div>
          <div className="flex flex-wrap gap-6 text-xs uppercase tracking-[0.14em] text-ivory-100/80">
            <Link to="/citizen" className="no-underline hover:text-ivory-50">
              Rescue
            </Link>
            <Link to="/volunteer" className="no-underline hover:text-ivory-50">
              Shelter
            </Link>
            <Link to="/protect" className="no-underline hover:text-ivory-50">
              Protect
            </Link>
            <Link to="/admin" className="no-underline hover:text-ivory-50">
              Predict
            </Link>
          </div>
        </div>
      </footer>
    </div>
  )
}
