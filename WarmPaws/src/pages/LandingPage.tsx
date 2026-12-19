import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { ArrowRight, ChevronDown } from 'lucide-react'
import PublicHeader from '@/components/layout/PublicHeader'
import PublicFooter from '@/components/layout/PublicFooter'
import { WinterScene } from '@/components/story/WinterScene'
import { getActiveChapterIndex, STORY_CHAPTERS } from '@/components/story/chapters'

gsap.registerPlugin(ScrollTrigger)

export default function LandingPage() {
  const storyTrackRef = useRef<HTMLDivElement>(null)
  const progressRef = useRef(0)
  const [activeIndex, setActiveIndex] = useState(0)
  const [pastHero, setPastHero] = useState(false)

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

  return (
    <div className="min-h-svh bg-ivory-100 text-charcoal-900">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:rounded-md focus:bg-ivory-50 focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:shadow"
      >
        Skip to main content
      </a>

      <PublicHeader variant="overlay" scrolled={pastHero} />

      {/* Continuous Scroll-Driven 3D Storytelling Sequence */}
      <section
        ref={storyTrackRef}
        aria-label="WarmPaws winter story"
        className="relative z-0 h-[540vh] w-full bg-[#13222e]"
        style={{ isolation: 'isolate' }}
      >
        <div className="sticky top-0 isolate z-0 h-svh w-full overflow-hidden">
          <div
            className="pointer-events-none absolute inset-0 z-0"
            style={{ transform: 'translate3d(0, 0, 0)' }}
          >
            <WinterScene progressRef={progressRef} />
          </div>

          <div
            className="pointer-events-none absolute inset-0 z-10"
            aria-hidden="true"
            style={{
              background:
                'radial-gradient(ellipse at 52% 48%, rgba(16,28,36,0.08) 28%, rgba(10,18,24,0.58) 100%), linear-gradient(180deg, rgba(10,18,24,0.34) 0%, rgba(10,18,24,0) 24%, rgba(10,18,24,0) 68%, rgba(10,18,24,0.54) 100%)',
            }}
          />

          <div className="pointer-events-none absolute inset-0 z-20 mx-auto flex max-w-7xl items-center px-6 md:px-12">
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
                        'mb-3 inline-flex items-center gap-3 text-xs font-medium tracking-[0.12em] text-ice-100',
                        chapter.align === 'right' ? 'md:flex-row-reverse' : '',
                      ].join(' ')}
                    >
                      <span className="font-editorial text-base italic text-rescue-200">
                        {chapter.numeral}
                      </span>
                      <span className="h-px w-8 bg-ivory-100/45" aria-hidden="true" />
                      <span>{chapter.eyebrow}</span>
                    </div>

                    <h1 className="font-editorial m-0 text-[clamp(2.15rem,5vw,4.35rem)] font-normal leading-[1.07] tracking-[-0.02em] text-ivory-50 drop-shadow-[0_2px_20px_rgba(0,0,0,0.52)]">
                      {chapter.title}
                    </h1>

                    <p className="mt-5 text-[16px] leading-relaxed text-ivory-100/92 drop-shadow-[0_1px_14px_rgba(0,0,0,0.5)] md:text-[17px]">
                      {chapter.body}
                    </p>

                    {chapter.metricLabel && chapter.metricValue && (
                      <div
                        className={[
                          'mt-6 inline-flex flex-col border-t border-ivory-100/35 pt-3',
                          chapter.align === 'right' ? 'md:items-end' : 'items-start',
                        ].join(' ')}
                      >
                        <span className="text-xs text-ice-200/90">{chapter.metricLabel}</span>
                        <span className="mt-0.5 font-editorial text-xl text-ivory-50">
                          {chapter.metricValue}
                        </span>
                      </div>
                    )}

                    {chapter.cta && (
                      <div className="pointer-events-auto mt-8 flex flex-wrap items-center justify-center gap-3">
                        <Link
                          to={chapter.cta.primaryTo}
                          className="inline-flex min-h-12 items-center gap-2 rounded-full bg-rescue-600 px-6 py-3 text-sm font-semibold text-ivory-50 no-underline transition-colors hover:bg-rescue-700"
                        >
                          {chapter.cta.primaryLabel}
                          <ArrowRight className="h-4 w-4" aria-hidden="true" />
                        </Link>
                        <Link
                          to={chapter.cta.secondaryTo}
                          className="inline-flex min-h-12 items-center gap-2 rounded-full border border-ivory-100/50 bg-charcoal-950/30 px-6 py-3 text-sm font-medium text-ivory-50 no-underline backdrop-blur-[2px] transition-colors hover:bg-ivory-50 hover:text-forest-900"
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

          <nav
            aria-label="Story chapters"
            className="pointer-events-auto absolute right-5 top-1/2 z-30 hidden -translate-y-1/2 flex-col items-center gap-3 md:flex"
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
                        : 'w-3 bg-ivory-100/45 group-hover:w-5 group-hover:bg-ivory-100/85',
                    ].join(' ')}
                  />
                  <span
                    className={[
                      'font-editorial text-xs transition-opacity',
                      active ? 'text-ivory-50 opacity-100' : 'text-ivory-100/60 opacity-80',
                    ].join(' ')}
                  >
                    {chapter.numeral}
                  </span>
                </button>
              )
            })}
          </nav>

          <div
            className={[
              'pointer-events-none absolute bottom-8 left-1/2 z-20 flex -translate-x-1/2 flex-col items-center gap-1.5 text-ivory-100/85 transition-opacity duration-500',
              activeIndex === 0 ? 'opacity-100' : 'opacity-0',
            ].join(' ')}
          >
            <span className="text-xs uppercase tracking-[0.16em]">Scroll to follow</span>
            <ChevronDown className="h-4 w-4 animate-bounce" aria-hidden="true" />
          </div>
        </div>
      </section>

      {/* Editorial Warm Ivory Transition into the Platform */}
      <main id="main" className="relative z-10 bg-ivory-100">
        {/* What WarmPaws does */}
        <section className="border-b hairline-rule px-6 py-24 md:px-10 md:py-32">
          <div className="mx-auto grid max-w-6xl gap-10 md:grid-cols-12 md:items-end">
            <div className="md:col-span-7">
              <p className="m-0 text-xs font-semibold uppercase tracking-[0.18em] text-forest-700">
                What WarmPaws does
              </p>
              <h2 className="font-editorial m-0 mt-3 text-[clamp(2.2rem,4.4vw,3.75rem)] font-normal leading-[1.08] tracking-[-0.02em] text-charcoal-900">
                A quiet bridge between someone who notices and a shelter that can help.
              </h2>
            </div>
            <div className="space-y-4 md:col-span-5">
              <p className="m-0 text-base leading-relaxed text-charcoal-700">
                During cold nights, minutes matter—and complicated sign-up forms get in the way.
                WarmPaws lets anyone share a photograph and exact location immediately, while local
                shelters coordinate care through a calm, dedicated workspace.
              </p>
              <Link
                to="/how-it-works"
                className="inline-flex items-center gap-1.5 text-sm font-semibold text-forest-800 no-underline hover:text-rescue-600 hover:underline"
              >
                See how it works
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          </div>
        </section>

        {/* How to report & how shelters respond — asymmetric editorial flow */}
        <section className="px-6 py-20 md:px-10 md:py-28">
          <div className="mx-auto max-w-6xl divide-y divide-charcoal-900/12">
            <article className="grid gap-6 py-10 md:grid-cols-12 md:items-baseline">
              <span className="font-editorial text-xl text-rescue-600 md:col-span-2">01</span>
              <h3 className="font-editorial m-0 text-3xl font-normal text-charcoal-900 md:col-span-4">
                Report without registering
              </h3>
              <div className="space-y-4 md:col-span-6">
                <p className="m-0 text-base leading-relaxed text-charcoal-700">
                  Upload a photograph, note what you observe, and place a pin directly where the
                  animal is waiting. Receive a tracking ID right away and calm safety steps to
                  follow while waiting.
                </p>
                <Link
                  to="/report"
                  className="inline-flex items-center gap-1.5 text-sm font-semibold text-rescue-700 no-underline hover:underline"
                >
                  Start a report
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </div>
            </article>

            <article className="grid gap-6 py-10 md:grid-cols-12 md:items-baseline">
              <span className="font-editorial text-xl text-forest-700 md:col-span-2">02</span>
              <h3 className="font-editorial m-0 text-3xl font-normal text-charcoal-900 md:col-span-4">
                How shelters respond
              </h3>
              <div className="space-y-4 md:col-span-6">
                <p className="m-0 text-base leading-relaxed text-charcoal-700">
                  Authorised shelter teams review the same photograph and location, assign
                  responders, track blankets and transport, and update progress so the person who
                  reported can follow every step.
                </p>
                <div className="flex flex-wrap gap-6 text-sm">
                  <Link
                    to="/track"
                    className="inline-flex items-center gap-1.5 font-semibold text-forest-800 no-underline hover:underline"
                  >
                    Track a report
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                  <Link
                    to="/shelter/login"
                    className="font-medium text-charcoal-600 no-underline hover:text-forest-800 hover:underline"
                  >
                    Shelter login
                  </Link>
                </div>
              </div>
            </article>

            <article className="grid gap-6 py-10 md:grid-cols-12 md:items-baseline">
              <span className="font-editorial text-xl text-ice-600 md:col-span-2">03</span>
              <h3 className="font-editorial m-0 text-3xl font-normal text-charcoal-900 md:col-span-4">
                Community protection &amp; winter safety
              </h3>
              <div className="space-y-4 md:col-span-6">
                <p className="m-0 text-base leading-relaxed text-charcoal-700">
                  Before cold mornings begin, check under vehicles, flag foggy road crossings, log
                  recent sightings, and keep feeding and water stations stocked across the
                  neighbourhood.
                </p>
                <div className="flex flex-wrap gap-6 text-sm">
                  <Link
                    to="/explore"
                    className="inline-flex items-center gap-1.5 font-semibold text-forest-800 no-underline hover:underline"
                  >
                    Explore community map
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                  <Link
                    to="/safety"
                    className="inline-flex items-center gap-1.5 font-medium text-charcoal-700 no-underline hover:text-forest-800 hover:underline"
                  >
                    Winter safety guide
                  </Link>
                </div>
              </div>
            </article>
          </div>
        </section>

        {/* Closing Warm CTA */}
        <section className="border-t hairline-rule bg-ivory-200/70 px-6 py-20 md:px-10">
          <div className="mx-auto flex max-w-6xl flex-col justify-between gap-8 md:flex-row md:items-center">
            <div className="max-w-xl">
              <h2 className="font-editorial m-0 text-3xl font-normal text-charcoal-900 md:text-4xl">
                Found an animal out in the cold?
              </h2>
              <p className="mb-0 mt-3 text-base text-charcoal-700">
                Share a photograph and location in under two minutes—no sign-up needed.
              </p>
            </div>
            <Link
              to="/report"
              className="inline-flex min-h-12 w-fit shrink-0 items-center gap-2 rounded-full bg-rescue-600 px-7 py-3.5 text-sm font-semibold text-ivory-50 no-underline transition-colors hover:bg-rescue-700"
            >
              Report an Animal
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
        </section>
      </main>

      <PublicFooter />
    </div>
  )
}
