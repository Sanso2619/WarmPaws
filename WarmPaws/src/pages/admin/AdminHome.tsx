import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, ArrowRight, RefreshCw } from 'lucide-react'
import { UrgencyBadge } from '@/components/common/UrgencyBadge'
import { COMMUNITY_TYPE_LABELS } from '@/services/publicApi'
import {
  formatShelterApiError,
  RESOURCE_CATEGORY_LABELS,
  type InsightsPeriodDays,
  type ShelterInsightsResponse,
} from '@/services/shelterApi'
import { useShelterAuth } from '@/services/shelterAuth'
import {
  STATUS_LABELS,
  type ReportStatus,
  type UrgencyLevel,
} from '@/services/types'

const PERIOD_OPTIONS: readonly InsightsPeriodDays[] = [7, 30, 90]
const URGENCY_ORDER: readonly UrgencyLevel[] = ['critical', 'high', 'moderate', 'low']
const STATUS_ORDER: readonly ReportStatus[] = [
  'submitted',
  'under_review',
  'accepted',
  'en_route',
  'rescued',
  'closed',
  'declined',
]

export default function AdminHome() {
  const { shelterApi } = useShelterAuth()

  const [period, setPeriod] = useState<InsightsPeriodDays>(30)
  const [areaInput, setAreaInput] = useState('')
  const [appliedArea, setAppliedArea] = useState('')
  const [reloadSeq, setReloadSeq] = useState(0)

  const queryKey = `${period}|${appliedArea}|${reloadSeq}`
  const [loadedKey, setLoadedKey] = useState('')
  const [insights, setInsights] = useState<ShelterInsightsResponse | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const loading = shelterApi.isConfigured && loadedKey !== queryKey

  useEffect(() => {
    if (!shelterApi.isConfigured) return
    const controller = new AbortController()
    let active = true

    shelterApi
      .getInsights(
        {
          period,
          ...(appliedArea ? { area: appliedArea } : {}),
        },
        controller.signal,
      )
      .then((result) => {
        if (!active || controller.signal.aborted) return
        if (!result.ok) {
          setInsights(null)
          setLoadError(formatShelterApiError(result))
        } else {
          setInsights(result.data)
          setLoadError(null)
        }
        setLoadedKey(queryKey)
      })

    return () => {
      active = false
      controller.abort()
    }
  }, [shelterApi, period, appliedArea, queryKey])

  const handleApplyArea = (e: FormEvent) => {
    e.preventDefault()
    setAppliedArea(areaInput.trim())
  }

  return (
    <div className="space-y-12">
      <header className="flex flex-col justify-between gap-6 border-b hairline-rule pb-8 md:flex-row md:items-end">
        <div className="max-w-2xl">
          <p className="m-0 text-xs font-semibold uppercase tracking-[0.16em] text-forest-700">
            Area Insights
          </p>
          <h1 className="font-editorial m-0 mt-2 text-[clamp(2.1rem,4vw,3.15rem)] font-normal leading-[1.08] text-charcoal-900">
            Where winter support matters most
          </h1>
          <p className="mb-0 mt-3 text-base leading-relaxed text-charcoal-700">
            Aggregated rescue demand, approved community items, and your shelter&rsquo;s own
            supply shortages. No individual case details or exact coordinates are exposed here.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setReloadSeq((s) => s + 1)}
          disabled={loading}
          className="inline-flex min-h-9 w-fit cursor-pointer items-center gap-1.5 rounded-full border hairline-rule bg-ivory-50 px-3.5 py-1.5 text-xs font-semibold text-charcoal-800 hover:bg-ivory-200 disabled:opacity-60"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          Refresh
        </button>
      </header>

      {/* Filters */}
      <section className="flex flex-wrap items-center justify-between gap-4">
        <div className="inline-flex rounded-full bg-ivory-200 p-1" role="tablist" aria-label="Insights period">
          {PERIOD_OPTIONS.map((days) => (
            <button
              key={days}
              type="button"
              role="tab"
              aria-selected={period === days}
              onClick={() => setPeriod(days)}
              className={[
                'min-h-8 cursor-pointer rounded-full border-0 px-4 py-1 text-xs font-semibold transition-colors',
                period === days
                  ? 'bg-forest-800 text-ivory-50'
                  : 'bg-transparent text-charcoal-700 hover:text-charcoal-900',
              ].join(' ')}
            >
              Last {days} days
            </button>
          ))}
        </div>

        <form onSubmit={handleApplyArea} className="flex flex-wrap items-center gap-2">
          <label htmlFor="insights-area-input" className="sr-only">
            Filter by area or neighbourhood
          </label>
          <input
            id="insights-area-input"
            type="text"
            maxLength={120}
            value={areaInput}
            onChange={(e) => setAreaInput(e.target.value)}
            placeholder="All areas (or enter area name)"
            className="min-h-9 w-56 rounded-full border hairline-rule bg-ivory-50 px-3.5 py-1.5 text-xs text-charcoal-900"
          />
          <button
            type="submit"
            className="min-h-9 cursor-pointer rounded-full bg-forest-800 px-4 py-1.5 text-xs font-semibold text-ivory-50 hover:bg-forest-900"
          >
            Apply
          </button>
          {appliedArea && (
            <button
              type="button"
              onClick={() => {
                setAreaInput('')
                setAppliedArea('')
              }}
              className="cursor-pointer border-0 bg-transparent text-xs font-medium text-charcoal-600 underline"
            >
              Clear
            </button>
          )}
        </form>
      </section>

      {!shelterApi.isConfigured && (
        <div
          role="status"
          className="rounded-xl border border-ice-200 bg-ice-50 px-5 py-3.5 text-sm text-ice-900"
        >
          API endpoint not configured. Set <code>VITE_API_BASE_URL</code> to load live shelter
          insights.
        </div>
      )}

      {loading && (
        <p role="status" className="rounded-2xl border hairline-rule bg-ivory-50 p-8 text-sm text-charcoal-600">
          Loading aggregated insights for the last {period} days…
        </p>
      )}

      {!loading && loadError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rescue-200 bg-rescue-50 p-6 text-sm text-rescue-900"
        >
          <span>{loadError}</span>
          <button
            type="button"
            onClick={() => setReloadSeq((s) => s + 1)}
            className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full border border-rescue-300 bg-ivory-50 px-4 py-1.5 text-xs font-semibold text-rescue-800"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Retry
          </button>
        </div>
      )}

      {!loading && !loadError && insights && (
        <>
          {insights.dataCoverage.isPartial && (
            <div
              role="status"
              className="flex items-start gap-3 rounded-xl border border-rescue-200 bg-rescue-50 px-5 py-3.5 text-sm text-rescue-900"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <p className="m-0 leading-relaxed">
                <strong>Partial coverage:</strong> {insights.dataCoverage.note}
              </p>
            </div>
          )}

          {/* Open summary figures */}
          <section className="grid grid-cols-2 gap-6 border-b hairline-rule pb-8 md:grid-cols-4">
            <div>
              <div className="font-editorial text-4xl font-normal tabular-nums text-rescue-600">
                {insights.rescueDemand.openCases}
              </div>
              <p className="mb-0 mt-1 text-xs text-charcoal-600">Open rescue cases</p>
            </div>
            <div>
              <div className="font-editorial text-4xl font-normal tabular-nums text-charcoal-900">
                {insights.rescueDemand.totalReports}
              </div>
              <p className="mb-0 mt-1 text-xs text-charcoal-600">
                Reports ({insights.periodDays}d)
              </p>
            </div>
            <div>
              <div className="font-editorial text-4xl font-normal tabular-nums text-ice-600">
                {insights.communityProtection.totalApprovedItems}
              </div>
              <p className="mb-0 mt-1 text-xs text-charcoal-600">Approved community items</p>
            </div>
            <div>
              <div className="font-editorial text-4xl font-normal tabular-nums text-forest-800">
                {insights.resourceNeeds.shortageCount}
              </div>
              <p className="mb-0 mt-1 text-xs text-charcoal-600">Own supply shortages</p>
            </div>
          </section>

          {/* Explainable Area Risk Summary */}
          <div className="grid gap-8 lg:grid-cols-12">
            <section className="rounded-2xl border hairline-rule bg-ivory-50 p-6 lg:col-span-6">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="m-0 text-xs font-medium text-charcoal-500">Area risk summary</p>
                  <h2 className="font-editorial m-0 mt-1 text-2xl font-normal text-charcoal-900">
                    {insights.area ?? 'All reported areas'}
                  </h2>
                </div>
                {insights.areaRiskSummary.classification === 'insufficient_data' ? (
                  <span className="rounded-full border hairline-rule bg-ivory-200 px-3 py-1 text-xs font-semibold text-charcoal-700">
                    Insufficient data
                  </span>
                ) : (
                  <UrgencyBadge
                    level={insights.areaRiskSummary.classification}
                    score={insights.areaRiskSummary.score ?? undefined}
                  />
                )}
              </div>

              {insights.areaRiskSummary.factors.length === 0 ? (
                <p className="mb-0 mt-5 text-sm text-charcoal-600">
                  Not enough reports or approved community records matched this area and timeframe
                  to calculate a risk classification.
                </p>
              ) : (
                <ul className="m-0 mt-5 list-none divide-y divide-charcoal-900/10 p-0 text-sm">
                  {insights.areaRiskSummary.factors.map((factor, i) => (
                    <li key={`${factor.factor}-${i}`} className="flex items-start justify-between gap-4 py-3">
                      <div>
                        <div className="font-medium text-charcoal-900">{factor.factor}</div>
                        <div className="text-xs text-charcoal-600">{factor.detail}</div>
                      </div>
                      <span className="font-mono text-xs font-semibold text-forest-800">
                        +{factor.points}
                      </span>
                    </li>
                  ))}
                </ul>
              )}

              <p className="mb-0 mt-5 border-t hairline-rule pt-3 text-xs leading-relaxed text-charcoal-500">
                {insights.areaRiskSummary.disclaimer}
              </p>
            </section>

            {/* Rescue Demand Breakdown */}
            <section className="space-y-6 rounded-2xl border hairline-rule bg-ivory-50 p-6 lg:col-span-6">
              <div>
                <h2 className="font-editorial m-0 text-2xl font-normal text-charcoal-900">
                  Rescue demand breakdown
                </h2>
                <p className="mb-0 mt-1 text-xs text-charcoal-500">
                  {insights.rescueDemand.openCases} open · {insights.rescueDemand.resolvedCases}{' '}
                  resolved
                </p>
              </div>

              <div className="space-y-2.5">
                <div className="text-xs font-semibold text-charcoal-700">By priority</div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {URGENCY_ORDER.map((level) => (
                    <div key={level} className="rounded-lg border hairline-rule bg-ivory-100 px-3 py-2">
                      <div className="font-mono text-lg font-semibold text-charcoal-900">
                        {insights.rescueDemand.byUrgency[level] ?? 0}
                      </div>
                      <div className="text-[11px] capitalize text-charcoal-600">{level}</div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <div className="text-xs font-semibold text-charcoal-700">By status</div>
                <ul className="m-0 list-none divide-y divide-charcoal-900/10 p-0 text-xs">
                  {STATUS_ORDER.map((st) => {
                    const count = insights.rescueDemand.byStatus[st] ?? 0
                    if (count === 0) return null
                    return (
                      <li key={st} className="flex items-center justify-between py-2">
                        <span className="text-charcoal-700">{STATUS_LABELS[st]}</span>
                        <span className="font-mono font-semibold text-charcoal-900">{count}</span>
                      </li>
                    )
                  })}
                  {insights.rescueDemand.totalReports === 0 && (
                    <li className="py-2 text-charcoal-500">No reports in this window.</li>
                  )}
                </ul>
              </div>
            </section>
          </div>

          {/* Community Protection + Resource Needs */}
          <section className="grid gap-10 border-t hairline-rule pt-10 lg:grid-cols-12">
            <div className="space-y-4 lg:col-span-7">
              <h2 className="font-editorial m-0 text-2xl font-normal text-charcoal-900">
                Approved community protection
              </h2>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {(Object.keys(COMMUNITY_TYPE_LABELS) as Array<keyof typeof COMMUNITY_TYPE_LABELS>).map(
                  (typeKey) => (
                    <div
                      key={typeKey}
                      className="rounded-xl border hairline-rule bg-ivory-50 px-4 py-3"
                    >
                      <div className="font-editorial text-3xl text-charcoal-900">
                        {insights.communityProtection.byType[typeKey] ?? 0}
                      </div>
                      <div className="text-xs text-charcoal-600">
                        {COMMUNITY_TYPE_LABELS[typeKey]}
                      </div>
                    </div>
                  ),
                )}
              </div>

              {insights.communityProtection.recurringHazardAreas.length > 0 && (
                <div className="pt-2">
                  <h3 className="m-0 mb-2 text-xs font-semibold uppercase tracking-[0.12em] text-rescue-700">
                    Recurring hazard areas
                  </h3>
                  <ul className="m-0 list-none divide-y divide-charcoal-900/10 rounded-xl border hairline-rule bg-ivory-50 px-4 p-0 text-sm">
                    {insights.communityProtection.recurringHazardAreas.map((entry) => (
                      <li key={entry.area} className="flex items-center justify-between py-3">
                        <span className="font-medium text-charcoal-900">{entry.area}</span>
                        <span className="font-mono text-xs font-semibold text-rescue-700">
                          {entry.hazardCount} hazard{entry.hazardCount === 1 ? '' : 's'}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            <div className="space-y-4 lg:col-span-5">
              <h2 className="font-editorial m-0 text-2xl font-normal text-charcoal-900">
                Your shelter&rsquo;s supply needs
              </h2>
              <p className="m-0 text-xs text-charcoal-600">
                {insights.resourceNeeds.shortageCount} shortage item
                {insights.resourceNeeds.shortageCount === 1 ? '' : 's'} ·{' '}
                {insights.resourceNeeds.healthyCount} at or above target
              </p>

              {insights.resourceNeeds.lowStockCategories.length === 0 ? (
                <p className="rounded-xl border hairline-rule bg-ivory-50 p-4 text-sm text-charcoal-600">
                  No low-stock categories reported for your shelter.
                </p>
              ) : (
                <ul className="m-0 list-none divide-y divide-charcoal-900/12 p-0">
                  {insights.resourceNeeds.lowStockCategories.map((cat) => (
                    <li
                      key={cat.category}
                      className="flex items-center justify-between gap-3 py-3 text-sm"
                    >
                      <div>
                        <div className="font-medium text-charcoal-900">
                          {RESOURCE_CATEGORY_LABELS[cat.category]}
                        </div>
                        <div className="text-xs text-charcoal-500">
                          {cat.shortageItems} item{cat.shortageItems === 1 ? '' : 's'} below target
                        </div>
                      </div>
                      <span className="font-mono text-xs font-semibold text-rescue-700">
                        −{cat.totalShortfall}
                      </span>
                    </li>
                  ))}
                </ul>
              )}

              <div className="flex flex-wrap gap-6 pt-2 text-sm">
                <Link
                  to="/shelter/resources"
                  className="inline-flex items-center gap-1.5 font-semibold text-forest-800 no-underline hover:text-rescue-600 hover:underline"
                >
                  Manage supplies
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
                <Link
                  to="/shelter/cases"
                  className="inline-flex items-center gap-1.5 font-medium text-charcoal-700 no-underline hover:text-forest-800 hover:underline"
                >
                  Open case queue
                </Link>
              </div>
            </div>
          </section>

          <p className="m-0 text-xs text-charcoal-500">{insights.dataCoverage.note}</p>
        </>
      )}
    </div>
  )
}
