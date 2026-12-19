import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { DemoDataBanner } from '@/components/common/DemoDataBanner'
import { ReportPhoto } from '@/components/common/ReportPhoto'
import { StatusBadge, UrgencyBadge } from '@/components/common/UrgencyBadge'
import { useWarmPawsStore } from '@/services/dataStore'
import { getFreshnessLabel } from '@/services/geo'
import {
  CONDITION_LABELS,
  SPECIES_LABELS,
  STATUS_LABELS,
  type ReportStatus,
  type Species,
  type UrgencyLevel,
} from '@/services/types'

interface ShelterDashboardProps {
  /** 'dashboard' shows operational overview + intake ledger; 'cases' focuses on the full queue. */
  view?: 'dashboard' | 'cases'
}

export default function ShelterDashboard({ view = 'dashboard' }: ShelterDashboardProps) {
  const {
    realReports,
    sampleReports,
    showSampleData,
    shelterResources,
  } = useWarmPawsStore()

  const [urgencyFilter, setUrgencyFilter] = useState<'all' | UrgencyLevel>('all')
  const [speciesFilter, setSpeciesFilter] = useState<'all' | Species>('all')
  const [statusFilter, setStatusFilter] = useState<'all' | ReportStatus>('all')
  const [dateFilter, setDateFilter] = useState<'all' | 'today' | 'week'>('all')
  const [referenceNow] = useState(() => Date.now())

  const baseReports = useMemo(
    () => (showSampleData ? [...realReports, ...sampleReports] : realReports),
    [realReports, sampleReports, showSampleData],
  )

  const filteredReports = useMemo(() => {
    return baseReports
      .filter((r) => {
        if (urgencyFilter !== 'all' && r.urgency.level !== urgencyFilter) return false
        if (speciesFilter !== 'all' && r.species !== speciesFilter) return false
        if (statusFilter !== 'all' && r.status !== statusFilter) return false
        if (dateFilter !== 'all') {
          const ageHours = (referenceNow - new Date(r.createdAt).getTime()) / 3600000
          if (dateFilter === 'today' && ageHours > 24) return false
          if (dateFilter === 'week' && ageHours > 168) return false
        }
        return true
      })
      .sort((a, b) => {
        if (a.isSimulated !== b.isSimulated) return a.isSimulated ? 1 : -1
        return b.urgency.score - a.urgency.score
      })
  }, [baseReports, urgencyFilter, speciesFilter, statusFilter, dateFilter, referenceNow])

  const awaitingCount = baseReports.filter(
    (r) => r.status === 'submitted' || r.status === 'under_review',
  ).length
  const urgentCount = baseReports.filter(
    (r) =>
      (r.urgency.level === 'critical' || r.urgency.level === 'high') &&
      r.status !== 'rescued' &&
      r.status !== 'closed',
  ).length
  const ongoingCount = baseReports.filter(
    (r) => r.status === 'accepted' || r.status === 'en_route',
  ).length
  const rescuedCount = baseReports.filter(
    (r) => r.status === 'rescued' || r.status === 'closed',
  ).length
  const lowResources = shelterResources.filter((r) => r.quantity < r.target * 0.6)

  return (
    <div className="space-y-10">
      <header className="flex flex-col justify-between gap-4 border-b hairline-rule pb-7 md:flex-row md:items-end">
        <div>
          <p className="m-0 text-xs font-semibold uppercase tracking-[0.14em] text-forest-700">
            {view === 'cases' ? 'Rescue Cases' : 'Dashboard'}
          </p>
          <h1 className="font-editorial m-0 mt-1.5 text-[clamp(2rem,3.6vw,2.9rem)] font-normal leading-[1.08] text-charcoal-900">
            {view === 'cases' ? 'Incoming case queue' : 'Today at the shelter'}
          </h1>
        </div>

        {view === 'dashboard' && lowResources.length > 0 && (
          <Link
            to="/shelter/resources"
            className="w-fit text-sm font-medium text-rescue-700 no-underline hover:underline"
          >
            {lowResources.length} supply item{lowResources.length === 1 ? '' : 's'} running low →
          </Link>
        )}
      </header>

      {/* Operational summary figures (flat open row, no boxed card grid) */}
      {view === 'dashboard' && (
        <section
          aria-label="Shelter workload summary"
          className="grid grid-cols-2 gap-8 border-b hairline-rule pb-8 md:grid-cols-4"
        >
          <div>
            <div className="font-editorial text-4xl font-normal tabular-nums text-rescue-600">
              {urgentCount}
            </div>
            <p className="mb-0 mt-1 text-xs text-charcoal-600">Urgent active</p>
          </div>
          <div>
            <div className="font-editorial text-4xl font-normal tabular-nums text-charcoal-900">
              {awaitingCount}
            </div>
            <p className="mb-0 mt-1 text-xs text-charcoal-600">Awaiting acceptance</p>
          </div>
          <div>
            <div className="font-editorial text-4xl font-normal tabular-nums text-ice-600">
              {ongoingCount}
            </div>
            <p className="mb-0 mt-1 text-xs text-charcoal-600">Ongoing rescues</p>
          </div>
          <div>
            <div className="font-editorial text-4xl font-normal tabular-nums text-forest-800">
              {rescuedCount}
            </div>
            <p className="mb-0 mt-1 text-xs text-charcoal-600">Rescued or closed</p>
          </div>
        </section>
      )}

      {/* Quiet filter row */}
      <section className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <select
            aria-label="Filter by urgency"
            value={urgencyFilter}
            onChange={(e) => setUrgencyFilter(e.target.value as 'all' | UrgencyLevel)}
            className="min-h-9 rounded-md border hairline-rule bg-ivory-50 px-3 py-1.5 text-xs font-medium text-charcoal-900"
          >
            <option value="all">All priorities</option>
            <option value="critical">Critical</option>
            <option value="high">High</option>
            <option value="moderate">Moderate</option>
            <option value="low">Low</option>
          </select>

          <select
            aria-label="Filter by animal"
            value={speciesFilter}
            onChange={(e) => setSpeciesFilter(e.target.value as 'all' | Species)}
            className="min-h-9 rounded-md border hairline-rule bg-ivory-50 px-3 py-1.5 text-xs font-medium text-charcoal-900"
          >
            <option value="all">All animals</option>
            {(Object.keys(SPECIES_LABELS) as Species[]).map((sp) => (
              <option key={sp} value={sp}>
                {SPECIES_LABELS[sp]}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | ReportStatus)}
            className="min-h-9 rounded-md border hairline-rule bg-ivory-50 px-3 py-1.5 text-xs font-medium text-charcoal-900"
          >
            <option value="all">All statuses</option>
            {(Object.keys(STATUS_LABELS) as ReportStatus[]).map((st) => (
              <option key={st} value={st}>
                {STATUS_LABELS[st]}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by date"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value as 'all' | 'today' | 'week')}
            className="min-h-9 rounded-md border hairline-rule bg-ivory-50 px-3 py-1.5 text-xs font-medium text-charcoal-900"
          >
            <option value="all">Any time</option>
            <option value="today">Last 24 hours</option>
            <option value="week">Last 7 days</option>
          </select>
        </div>

        <span className="text-xs text-charcoal-500">
          {filteredReports.length} case{filteredReports.length === 1 ? '' : 's'} shown
        </span>
      </section>

      {/* Operational ledger list — flat rows separated by subtle hairlines */}
      <section className="border-t hairline-rule">
        {filteredReports.length === 0 ? (
          <p className="py-12 text-center text-sm text-charcoal-600">
            No cases match your current filters.
          </p>
        ) : (
          <ul className="m-0 list-none p-0">
            {filteredReports.map((report) => {
              const isUrgent =
                (report.urgency.level === 'critical' || report.urgency.level === 'high') &&
                report.status !== 'rescued' &&
                report.status !== 'closed'

              return (
                <li key={report.id} className="border-b border-charcoal-900/12">
                  <Link
                    to={`/shelter/cases/${report.id}`}
                    className={[
                      'group grid gap-5 py-6 text-charcoal-900 no-underline transition-colors hover:bg-ivory-200/45 md:grid-cols-12 md:items-center',
                      isUrgent
                        ? 'border-l-[3px] border-l-rescue-600 pl-4 md:pr-3'
                        : 'border-l-[3px] border-l-transparent pl-4 md:pr-3',
                    ].join(' ')}
                  >
                    <div className="overflow-hidden rounded-md border hairline-rule md:col-span-2">
                      <ReportPhoto
                        imageRef={report.imageRef}
                        alt={`Case ${report.id} (${SPECIES_LABELS[report.species]})`}
                        className="h-32 w-full object-cover md:h-20"
                        emptyLabel="No photo"
                      />
                    </div>

                    <div className="min-w-0 space-y-1.5 md:col-span-7">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-semibold text-charcoal-900">
                          {report.id}
                        </span>
                        <UrgencyBadge level={report.urgency.level} score={report.urgency.score} />
                        <StatusBadge status={report.status} />
                        {report.isSimulated && (
                          <span className="text-[11px] font-medium text-charcoal-500">
                            · Sample
                          </span>
                        )}
                      </div>

                      <h2 className="font-editorial m-0 text-xl font-normal text-charcoal-900 group-hover:text-forest-900 md:text-2xl">
                        {SPECIES_LABELS[report.species]} — {report.neighbourhood}
                      </h2>

                      <p className="m-0 line-clamp-1 text-sm text-charcoal-600">{report.notes}</p>

                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-charcoal-500">
                        <span>{report.locationLabel}</span>
                        <span>·</span>
                        <span>{getFreshnessLabel(report.createdAt).label}</span>
                        {report.conditions[0] && (
                          <>
                            <span>·</span>
                            <span>{CONDITION_LABELS[report.conditions[0]]}</span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between md:col-span-3 md:flex-col md:items-end md:gap-1.5">
                      {report.assignedResponderName ? (
                        <span className="text-xs font-medium text-forest-800">
                          {report.assignedResponderName}
                        </span>
                      ) : (
                        <span className="text-xs text-charcoal-400">Unassigned</span>
                      )}
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-forest-800 group-hover:text-rescue-600">
                        Review case
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </span>
                    </div>
                  </Link>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <DemoDataBanner demoCount={sampleReports.length} label="sample cases" />
    </div>
  )
}
