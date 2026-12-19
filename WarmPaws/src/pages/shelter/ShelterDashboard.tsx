import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Image as ImageIcon, ImageOff, RefreshCw } from 'lucide-react'
import { StatusBadge, UrgencyBadge } from '@/components/common/UrgencyBadge'
import { getFreshnessLabel } from '@/services/geo'
import {
  formatShelterApiError,
  type PhotoProcessingStatus,
  type ShelterCaseScope,
  type ShelterCaseSummary,
} from '@/services/shelterApi'
import { useShelterAuth } from '@/services/shelterAuth'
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

const INCOMING_STATUSES: ReportStatus[] = ['submitted', 'under_review']
const OWNED_STATUSES: ReportStatus[] = ['accepted', 'en_route', 'rescued', 'closed', 'declined']

function PhotoStatusLabel({ status }: { status: PhotoProcessingStatus }) {
  if (status === 'ready') {
    return (
      <span className="inline-flex h-16 w-full flex-col items-center justify-center gap-1 bg-forest-100/70 px-2 text-center text-[11px] font-medium text-forest-900 md:h-20">
        <ImageIcon className="h-4 w-4" aria-hidden="true" />
        Photo ready
      </span>
    )
  }
  if (status === 'pending') {
    return (
      <span className="inline-flex h-16 w-full flex-col items-center justify-center gap-1 bg-ice-50 px-2 text-center text-[11px] font-medium text-ice-900 md:h-20">
        <ImageIcon className="h-4 w-4 opacity-70" aria-hidden="true" />
        Processing
      </span>
    )
  }
  if (status === 'failed') {
    return (
      <span className="inline-flex h-16 w-full flex-col items-center justify-center gap-1 bg-rescue-50 px-2 text-center text-[11px] font-medium text-rescue-800 md:h-20">
        <ImageOff className="h-4 w-4" aria-hidden="true" />
        Unavailable
      </span>
    )
  }
  return (
    <span className="inline-flex h-16 w-full flex-col items-center justify-center gap-1 bg-ivory-200/60 px-2 text-center text-[11px] text-charcoal-500 md:h-20">
      <ImageOff className="h-4 w-4 opacity-60" aria-hidden="true" />
      No photo
    </span>
  )
}

interface OverviewCounts {
  incomingCount: number
  incomingHasMore: boolean
  urgentActive: number
  ongoingCount: number
  rescuedCount: number
  mineHasMore: boolean
  lowResourceCount: number
}

export default function ShelterDashboard({ view = 'dashboard' }: ShelterDashboardProps) {
  const { shelterApi } = useShelterAuth()

  const [scope, setScope] = useState<ShelterCaseScope>('incoming')
  const [urgencyFilter, setUrgencyFilter] = useState<'all' | UrgencyLevel>('all')
  const [speciesFilter, setSpeciesFilter] = useState<'all' | Species>('all')
  const [statusFilter, setStatusFilter] = useState<'all' | ReportStatus>('all')
  const [reloadSeq, setReloadSeq] = useState(0)

  const queryKey = `${scope}|${statusFilter}|${urgencyFilter}|${reloadSeq}`
  const [loadedKey, setLoadedKey] = useState('')
  const [cases, setCases] = useState<ShelterCaseSummary[]>([])
  const [nextCursor, setNextCursor] = useState<string | undefined>(undefined)
  const [loadingMore, setLoadingMore] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const loading = shelterApi.isConfigured && loadedKey !== queryKey

  const [overviewKey, setOverviewKey] = useState('')
  const expectedOverviewKey = `${view}|${reloadSeq}`
  const [overview, setOverview] = useState<OverviewCounts | null>(null)

  const handleScopeChange = (nextScope: ShelterCaseScope) => {
    if (nextScope === scope) return
    setScope(nextScope)
    setStatusFilter('all')
    setNextCursor(undefined)
  }

  // Load main filtered case queue from GET /shelter/cases
  useEffect(() => {
    if (!shelterApi.isConfigured) return
    const controller = new AbortController()
    let active = true

    const allowedStatuses = scope === 'incoming' ? INCOMING_STATUSES : OWNED_STATUSES
    const effectiveStatus =
      statusFilter !== 'all' && allowedStatuses.includes(statusFilter) ? statusFilter : undefined

    shelterApi
      .listCases(
        {
          scope,
          ...(effectiveStatus ? { status: effectiveStatus } : {}),
          ...(urgencyFilter !== 'all' ? { urgency: urgencyFilter } : {}),
          limit: 50,
        },
        controller.signal,
      )
      .then((result) => {
        if (!active || controller.signal.aborted) return
        if (!result.ok) {
          setCases([])
          setNextCursor(undefined)
          setLoadError(formatShelterApiError(result))
        } else {
          setCases(result.data.items)
          setNextCursor(result.data.nextCursor)
          setLoadError(null)
        }
        setLoadedKey(queryKey)
      })

    return () => {
      active = false
      controller.abort()
    }
  }, [shelterApi, scope, statusFilter, urgencyFilter, queryKey])

  // Load operational summary figures on dashboard view from live backend endpoints.
  useEffect(() => {
    if (view !== 'dashboard' || !shelterApi.isConfigured) return
    const controller = new AbortController()
    let active = true

    Promise.all([
      shelterApi.listCases({ scope: 'incoming', status: 'submitted', limit: 50 }, controller.signal),
      shelterApi.listCases({ scope: 'mine', limit: 50 }, controller.signal),
      shelterApi.listResources(controller.signal),
    ]).then(([incomingRes, mineRes, resourcesRes]) => {
      if (!active || controller.signal.aborted) return
      const incomingItems = incomingRes.ok ? incomingRes.data.items : []
      const mineItems = mineRes.ok ? mineRes.data.items : []
      const resourceItems = resourcesRes.ok ? resourcesRes.data.items : []

      const urgentActive = [...incomingItems, ...mineItems].filter(
        (c) =>
          (c.urgencyLevel === 'critical' || c.urgencyLevel === 'high') &&
          c.status !== 'rescued' &&
          c.status !== 'closed' &&
          c.status !== 'declined',
      ).length

      setOverview({
        incomingCount: incomingItems.length,
        incomingHasMore: incomingRes.ok && Boolean(incomingRes.data.nextCursor),
        urgentActive,
        ongoingCount: mineItems.filter((c) => c.status === 'accepted' || c.status === 'en_route')
          .length,
        rescuedCount: mineItems.filter((c) => c.status === 'rescued' || c.status === 'closed')
          .length,
        mineHasMore: mineRes.ok && Boolean(mineRes.data.nextCursor),
        lowResourceCount: resourceItems.filter((r) => r.isShortage).length,
      })
      setOverviewKey(expectedOverviewKey)
    })

    return () => {
      active = false
      controller.abort()
    }
  }, [view, shelterApi, expectedOverviewKey])

  const loadMore = useCallback(async () => {
    if (!nextCursor || !shelterApi.isConfigured) return
    setLoadingMore(true)
    const allowedStatuses = scope === 'incoming' ? INCOMING_STATUSES : OWNED_STATUSES
    const effectiveStatus =
      statusFilter !== 'all' && allowedStatuses.includes(statusFilter) ? statusFilter : undefined

    const result = await shelterApi.listCases({
      scope,
      ...(effectiveStatus ? { status: effectiveStatus } : {}),
      ...(urgencyFilter !== 'all' ? { urgency: urgencyFilter } : {}),
      limit: 50,
      cursor: nextCursor,
    })
    setLoadingMore(false)

    if (!result.ok) {
      setLoadError(formatShelterApiError(result))
      return
    }
    setCases((prev) => [...prev, ...result.data.items])
    setNextCursor(result.data.nextCursor)
  }, [shelterApi, scope, statusFilter, urgencyFilter, nextCursor])

  const filteredCases = useMemo(() => {
    const matching =
      speciesFilter === 'all' ? cases : cases.filter((c) => c.species === speciesFilter)
    return [...matching].sort((a, b) => b.urgencyScore - a.urgencyScore)
  }, [cases, speciesFilter])

  const statusOptions = scope === 'incoming' ? INCOMING_STATUSES : OWNED_STATUSES
  const overviewLoading = view === 'dashboard' && shelterApi.isConfigured && overviewKey !== expectedOverviewKey

  return (
    <div className="space-y-10">
      <header className="flex flex-col justify-between gap-4 border-b hairline-rule pb-7 md:flex-row md:items-end">
        <div>
          <p className="m-0 text-xs font-semibold uppercase tracking-[0.14em] text-forest-700">
            {view === 'cases' ? 'Rescue Cases' : 'Dashboard'}
          </p>
          <h1 className="font-editorial m-0 mt-1.5 text-[clamp(2rem,3.6vw,2.9rem)] font-normal leading-[1.08] text-charcoal-900">
            {view === 'cases' ? 'Rescue case queue' : 'Today at the shelter'}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          {view === 'dashboard' && overview && overview.lowResourceCount > 0 && (
            <Link
              to="/shelter/resources"
              className="w-fit text-sm font-medium text-rescue-700 no-underline hover:underline"
            >
              {overview.lowResourceCount} supply item{overview.lowResourceCount === 1 ? '' : 's'}{' '}
              below target →
            </Link>
          )}
          <button
            type="button"
            onClick={() => setReloadSeq((s) => s + 1)}
            disabled={loading}
            className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full border hairline-rule bg-ivory-50 px-3.5 py-1.5 text-xs font-semibold text-charcoal-800 hover:bg-ivory-200 disabled:opacity-60"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Refresh
          </button>
        </div>
      </header>

      {!shelterApi.isConfigured && (
        <div
          role="status"
          className="rounded-xl border border-ice-200 bg-ice-50 px-5 py-3.5 text-sm text-ice-900"
        >
          API endpoint not configured. Set <code>VITE_API_BASE_URL</code> to load live shelter cases.
        </div>
      )}

      {/* Operational summary figures */}
      {view === 'dashboard' && shelterApi.isConfigured && (
        <section
          aria-label="Shelter workload summary"
          className="grid grid-cols-2 gap-8 border-b hairline-rule pb-8 md:grid-cols-4"
        >
          <div>
            <div className="font-editorial text-4xl font-normal tabular-nums text-rescue-600">
              {overviewLoading
                ? '—'
                : `${overview?.urgentActive ?? 0}${overview?.incomingHasMore || overview?.mineHasMore ? '+' : ''}`}
            </div>
            <p className="mb-0 mt-1 text-xs text-charcoal-600">Urgent active</p>
          </div>
          <div>
            <div className="font-editorial text-4xl font-normal tabular-nums text-charcoal-900">
              {overviewLoading
                ? '—'
                : `${overview?.incomingCount ?? 0}${overview?.incomingHasMore ? '+' : ''}`}
            </div>
            <p className="mb-0 mt-1 text-xs text-charcoal-600">Awaiting acceptance</p>
          </div>
          <div>
            <div className="font-editorial text-4xl font-normal tabular-nums text-ice-600">
              {overviewLoading
                ? '—'
                : `${overview?.ongoingCount ?? 0}${overview?.mineHasMore ? '+' : ''}`}
            </div>
            <p className="mb-0 mt-1 text-xs text-charcoal-600">Ongoing rescues</p>
          </div>
          <div>
            <div className="font-editorial text-4xl font-normal tabular-nums text-forest-800">
              {overviewLoading
                ? '—'
                : `${overview?.rescuedCount ?? 0}${overview?.mineHasMore ? '+' : ''}`}
            </div>
            <p className="mb-0 mt-1 text-xs text-charcoal-600">Rescued or closed</p>
          </div>
        </section>
      )}

      {/* Scope toggle + filters */}
      <section className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div role="tablist" aria-label="Case queue scope" className="inline-flex rounded-full bg-ivory-200 p-1">
            {(
              [
                ['incoming', 'Incoming queue'],
                ['mine', 'Our cases'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={scope === key}
                onClick={() => handleScopeChange(key)}
                className={[
                  'min-h-8 cursor-pointer rounded-full border-0 px-4 py-1 text-xs font-semibold transition-colors',
                  scope === key
                    ? 'bg-forest-800 text-ivory-50'
                    : 'bg-transparent text-charcoal-700 hover:text-charcoal-900',
                ].join(' ')}
              >
                {label}
              </button>
            ))}
          </div>

          <select
            aria-label="Filter by priority"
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
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | ReportStatus)}
            className="min-h-9 rounded-md border hairline-rule bg-ivory-50 px-3 py-1.5 text-xs font-medium text-charcoal-900"
          >
            <option value="all">
              {scope === 'incoming' ? 'Submitted' : 'All our statuses'}
            </option>
            {statusOptions.map((st) => (
              <option key={st} value={st}>
                {STATUS_LABELS[st]}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter loaded results by animal"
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
        </div>

        <span className="text-xs text-charcoal-500">
          {loading
            ? 'Loading…'
            : `${filteredCases.length} case${filteredCases.length === 1 ? '' : 's'} shown`}
        </span>
      </section>

      {/* Error state */}
      {!loading && loadError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rescue-200 bg-rescue-50 p-6 text-sm text-rescue-900"
        >
          <span>{loadError}</span>
          <button
            type="button"
            onClick={() => setReloadSeq((s) => s + 1)}
            className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full border border-rescue-300 bg-ivory-50 px-4 py-1.5 text-xs font-semibold text-rescue-800 hover:bg-ivory-100"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Retry
          </button>
        </div>
      )}

      {/* Operational ledger list */}
      <section className="border-t hairline-rule">
        {loading ? (
          <p role="status" className="py-12 text-center text-sm text-charcoal-600">
            Loading {scope === 'incoming' ? 'incoming rescue queue' : 'your shelter cases'}…
          </p>
        ) : !loadError && filteredCases.length === 0 ? (
          <p className="py-12 text-center text-sm text-charcoal-600">
            {shelterApi.isConfigured
              ? scope === 'incoming'
                ? 'No incoming cases match your current filters.'
                : 'Your shelter has no cases matching these filters yet.'
              : 'Connect VITE_API_BASE_URL to view shelter cases.'}
          </p>
        ) : (
          <ul className="m-0 list-none p-0">
            {filteredCases.map((item) => {
              const isUrgent =
                (item.urgencyLevel === 'critical' || item.urgencyLevel === 'high') &&
                item.status !== 'rescued' &&
                item.status !== 'closed' &&
                item.status !== 'declined'

              return (
                <li key={item.caseId} className="border-b border-charcoal-900/12">
                  <Link
                    to={`/shelter/cases/${encodeURIComponent(item.caseId)}`}
                    className={[
                      'group grid gap-5 py-6 text-charcoal-900 no-underline transition-colors hover:bg-ivory-200/45 md:grid-cols-12 md:items-center',
                      isUrgent
                        ? 'border-l-[3px] border-l-rescue-600 pl-4 md:pr-3'
                        : 'border-l-[3px] border-l-transparent pl-4 md:pr-3',
                    ].join(' ')}
                  >
                    <div className="overflow-hidden rounded-md border hairline-rule md:col-span-2">
                      <PhotoStatusLabel status={item.photoStatus} />
                    </div>

                    <div className="min-w-0 space-y-1.5 md:col-span-7">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-semibold text-charcoal-900">
                          {item.caseId}
                        </span>
                        <UrgencyBadge level={item.urgencyLevel} score={item.urgencyScore} />
                        <StatusBadge status={item.status} />
                      </div>

                      <h2 className="font-editorial m-0 text-xl font-normal text-charcoal-900 group-hover:text-forest-900 md:text-2xl">
                        {SPECIES_LABELS[item.species]} — {item.neighbourhood}
                      </h2>

                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-charcoal-500">
                        <span>{item.locationLabel}</span>
                        <span>·</span>
                        <span>{getFreshnessLabel(item.createdAt).label}</span>
                        {item.conditions.slice(0, 2).map((cond) => (
                          <span key={cond}>· {CONDITION_LABELS[cond]}</span>
                        ))}
                      </div>
                    </div>

                    <div className="flex items-center justify-between md:col-span-3 md:flex-col md:items-end md:gap-1.5">
                      {item.assignedResponderName ? (
                        <span className="text-xs font-medium text-forest-800">
                          {item.assignedResponderName}
                        </span>
                      ) : (
                        <span className="text-xs text-charcoal-400">
                          {item.assignedShelterName ? 'Assigned' : 'Unassigned'}
                        </span>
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

      {nextCursor && !loading && (
        <div className="flex justify-center">
          <button
            type="button"
            disabled={loadingMore}
            onClick={() => void loadMore()}
            className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-full border hairline-rule bg-ivory-50 px-5 py-2 text-xs font-semibold text-charcoal-800 hover:bg-ivory-200 disabled:opacity-60"
          >
            {loadingMore ? 'Loading more…' : 'Load more cases'}
          </button>
        </div>
      )}
    </div>
  )
}
