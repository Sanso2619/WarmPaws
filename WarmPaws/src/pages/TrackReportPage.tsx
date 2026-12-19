import { useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowRight, CheckCircle2, Clock, Search } from 'lucide-react'
import { InteractiveMap } from '@/components/common/InteractiveMap'
import { ReportPhoto } from '@/components/common/ReportPhoto'
import { StatusBadge, UrgencyBadge } from '@/components/common/UrgencyBadge'
import { useWarmPawsStore } from '@/services/dataStore'
import { formatClockTime, formatCoords, getFreshnessLabel } from '@/services/geo'
import {
  CONDITION_LABELS,
  PUBLIC_LIFECYCLE,
  SPECIES_LABELS,
  STATUS_LABELS,
} from '@/services/types'

export default function TrackReportPage() {
  const { caseId } = useParams<{ caseId: string }>()
  const navigate = useNavigate()
  const { getReportById, realReports, sampleReports, showSampleData } = useWarmPawsStore()
  const [query, setQuery] = useState(caseId ?? '')

  const activeId = caseId?.trim() ?? ''
  const report = activeId ? getReportById(activeId) : undefined

  const handleSearch = (e: FormEvent) => {
    e.preventDefault()
    const trimmed = query.trim().toUpperCase()
    if (!trimmed) return
    navigate(`/track/${encodeURIComponent(trimmed)}`)
  }

  const currentStageIdx = report ? PUBLIC_LIFECYCLE.indexOf(report.status) : -1
  const quickLookupList = showSampleData ? [...realReports, ...sampleReports.slice(0, 3)] : realReports

  return (
    <div className="space-y-12">
      <header className="max-w-2xl border-b hairline-rule pb-8">
        <p className="m-0 text-xs font-semibold uppercase tracking-[0.16em] text-forest-700">
          Track a Report
        </p>
        <h1 className="font-editorial m-0 mt-2 text-[clamp(2.2rem,4.2vw,3.4rem)] font-normal leading-[1.07] text-charcoal-900">
          Check rescue progress
        </h1>
        <p className="mb-0 mt-3 text-base leading-relaxed text-charcoal-700">
          Enter the tracking ID shown when the report was submitted. No account is needed.
        </p>

        <form onSubmit={handleSearch} className="mt-6 flex flex-col gap-3 sm:flex-row">
          <label htmlFor="case-id-input" className="sr-only">
            Tracking case ID
          </label>
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-charcoal-400"
              aria-hidden="true"
            />
            <input
              id="case-id-input"
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="e.g. WP-2040"
              className="min-h-12 w-full rounded-full border hairline-rule bg-ivory-50 pl-11 pr-4 font-mono text-sm uppercase text-charcoal-900 placeholder:font-sans placeholder:normal-case placeholder:text-charcoal-400"
            />
          </div>
          <button
            type="submit"
            className="inline-flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-full bg-forest-800 px-6 py-3 text-sm font-semibold text-ivory-50 hover:bg-forest-900"
          >
            Look up case
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </form>
      </header>

      {/* Case ID Not Found */}
      {activeId && !report && (
        <section className="rounded-2xl border hairline-rule bg-ivory-50 p-8">
          <h2 className="font-editorial m-0 text-2xl font-normal text-charcoal-900">
            No report found for &ldquo;{activeId}&rdquo;
          </h2>
          <p className="mb-0 mt-2 text-sm leading-relaxed text-charcoal-600">
            Double-check the case ID from your confirmation screen. If you have just seen an animal
            in distress, you can submit a new report right away.
          </p>
          <Link
            to="/report"
            className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-full bg-rescue-600 px-5 py-2.5 text-sm font-semibold text-ivory-50 no-underline hover:bg-rescue-700"
          >
            Report an Animal
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </section>
      )}

      {/* Found Report View (Public Fields Only — NEVER Internal Notes or Reporter Contact) */}
      {report && (
        <article className="space-y-10">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-3">
              <span className="font-mono text-lg font-semibold text-charcoal-900">{report.id}</span>
              <StatusBadge status={report.status} />
              <UrgencyBadge level={report.urgency.level} score={report.urgency.score} />
              {report.isSimulated && (
                <span className="rounded-full bg-ivory-200 px-2.5 py-0.5 text-xs font-medium text-charcoal-700">
                  Sample case
                </span>
              )}
            </div>
            <span className="text-xs text-charcoal-500">
              Reported {getFreshnessLabel(report.createdAt).label.toLowerCase()}
            </span>
          </div>

          {/* Public Lifecycle Progress */}
          {report.status !== 'declined' && (
            <div className="rounded-2xl border hairline-rule bg-ivory-50 p-6">
              <ol className="m-0 grid list-none gap-3 p-0 sm:grid-cols-6">
                {PUBLIC_LIFECYCLE.map((stage, idx) => {
                  const completed = currentStageIdx >= idx
                  const isCurrent = report.status === stage
                  return (
                    <li key={stage} className="flex flex-col gap-1.5">
                      <span
                        className={[
                          'block h-1.5 w-full rounded-full',
                          completed ? 'bg-forest-800' : 'bg-ivory-200',
                        ].join(' ')}
                        aria-hidden="true"
                      />
                      <span
                        className={[
                          'text-xs leading-snug',
                          isCurrent
                            ? 'font-semibold text-forest-900'
                            : completed
                              ? 'text-charcoal-800'
                              : 'text-charcoal-400',
                        ].join(' ')}
                      >
                        {STATUS_LABELS[stage]}
                      </span>
                    </li>
                  )
                })}
              </ol>
            </div>
          )}

          <div className="grid gap-10 lg:grid-cols-12">
            {/* Photo & Case Details */}
            <div className="space-y-6 lg:col-span-7">
              <div className="overflow-hidden rounded-2xl border hairline-rule bg-ivory-50">
                <ReportPhoto
                  imageRef={report.imageRef}
                  fallbackUrl={report.photoPreviewUrl}
                  alt={`Reported ${SPECIES_LABELS[report.species]} (${report.id})`}
                  className="h-72 w-full object-cover"
                />
              </div>

              <div className="space-y-4">
                <h2 className="font-editorial m-0 text-3xl font-normal text-charcoal-900">
                  {SPECIES_LABELS[report.species]} — {report.neighbourhood}
                </h2>
                <p className="m-0 text-base leading-relaxed text-charcoal-800">{report.notes}</p>
                <div className="flex flex-wrap gap-2">
                  {report.conditions.map((cond) => (
                    <span
                      key={cond}
                      className="rounded-full bg-ivory-200 px-3 py-1 text-xs font-medium text-charcoal-800"
                    >
                      {CONDITION_LABELS[cond]}
                    </span>
                  ))}
                </div>
                {report.assignedShelterName && (
                  <p className="m-0 text-sm text-forest-900">
                    Handled by <strong>{report.assignedShelterName}</strong>
                  </p>
                )}
                {report.outcomeSummary && (
                  <p className="m-0 rounded-xl border border-forest-200 bg-forest-100/70 px-4 py-3 text-sm text-forest-900">
                    <strong>Outcome:</strong> {report.outcomeSummary}
                  </p>
                )}
              </div>

              {/* Public Status History */}
              <div className="border-t hairline-rule pt-6">
                <h3 className="font-editorial m-0 text-2xl font-normal text-charcoal-900">
                  Updates
                </h3>
                <ol className="m-0 mt-4 list-none space-y-4 p-0">
                  {[...report.statusHistory].reverse().map((entry, idx) => (
                    <li key={idx} className="flex items-start gap-3">
                      {entry.status === 'rescued' || entry.status === 'closed' ? (
                        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-forest-700" aria-hidden="true" />
                      ) : (
                        <Clock className="mt-0.5 h-4 w-4 shrink-0 text-charcoal-400" aria-hidden="true" />
                      )}
                      <div>
                        <div className="text-sm font-semibold text-charcoal-900">
                          {STATUS_LABELS[entry.status]}
                        </div>
                        {entry.publicNote && (
                          <p className="m-0 mt-0.5 text-sm text-charcoal-600">{entry.publicNote}</p>
                        )}
                        <div className="mt-0.5 text-xs text-charcoal-400">
                          {formatClockTime(entry.at)} · {getFreshnessLabel(entry.at).label}
                        </div>
                      </div>
                    </li>
                  ))}
                </ol>
              </div>
            </div>

            {/* Animal Location Map */}
            <div className="space-y-3 lg:col-span-5">
              <h3 className="font-editorial m-0 text-2xl font-normal text-charcoal-900">
                Reported location
              </h3>
              <InteractiveMap
                initialCenter={report.coordinates}
                initialZoom={14}
                heightClass="h-80"
                pins={[
                  {
                    id: report.id,
                    position: report.coordinates,
                    title: `${report.id} · ${SPECIES_LABELS[report.species]}`,
                    subtitle: report.locationLabel,
                    tone: 'rescue',
                    isSimulated: report.isSimulated,
                  },
                ]}
                showSampleLegend={report.isSimulated}
                caption={report.locationLabel}
              />
              <p className="m-0 font-mono text-xs text-charcoal-500">
                {formatCoords(report.coordinates)}
              </p>
            </div>
          </div>
        </article>
      )}

      {/* Quick recent lookup list */}
      {!report && quickLookupList.length > 0 && (
        <section className="space-y-4">
          <h2 className="font-editorial m-0 text-2xl font-normal text-charcoal-900">
            Recent case IDs
          </h2>
          <div className="divide-y divide-charcoal-900/12 rounded-2xl border hairline-rule bg-ivory-50 px-5">
            {quickLookupList.map((item) => (
              <Link
                key={item.id}
                to={`/track/${item.id}`}
                className="flex flex-wrap items-center justify-between gap-3 py-4 text-sm text-charcoal-900 no-underline transition-colors hover:text-forest-800"
              >
                <div className="flex flex-wrap items-center gap-3">
                  <span className="font-mono font-semibold">{item.id}</span>
                  <span>
                    {SPECIES_LABELS[item.species]} — {item.neighbourhood}
                  </span>
                  {item.isSimulated && (
                    <span className="rounded bg-ivory-200 px-1.5 py-0.5 text-[10px] font-medium text-charcoal-600">
                      Sample
                    </span>
                  )}
                </div>
                <StatusBadge status={item.status} />
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  )
}
