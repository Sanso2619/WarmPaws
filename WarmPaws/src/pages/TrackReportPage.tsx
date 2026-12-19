import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  KeyRound,
  RefreshCw,
  Search,
  ShieldCheck,
} from 'lucide-react'
import { StatusBadge, UrgencyBadge } from '@/components/common/UrgencyBadge'
import { env } from '@/config/env'
import { formatClockTime, getFreshnessLabel } from '@/services/geo'
import {
  formatPublicApiError,
  isValidCaseId,
  type TrackReportResponse,
} from '@/services/publicApi'
import { publicApi } from '@/services/publicApiInstance'
import { PUBLIC_LIFECYCLE, SPECIES_LABELS, STATUS_LABELS } from '@/services/types'

interface TrackLocationState {
  trackingToken?: unknown
}

function readTransientToken(state: unknown): string {
  if (typeof state === 'object' && state !== null && 'trackingToken' in state) {
    const token = (state as TrackLocationState).trackingToken
    return typeof token === 'string' ? token.trim() : ''
  }
  return ''
}

type TrackLookupError = {
  kind: 'not_configured' | 'invalid_input' | 'unauthorized' | 'not_found' | 'transient'
  message: string
}

export default function TrackReportPage() {
  const { caseId } = useParams<{ caseId: string }>()
  const location = useLocation()
  const navigate = useNavigate()

  const activeCaseId = caseId?.trim().toUpperCase() ?? ''
  const [prevActiveCaseId, setPrevActiveCaseId] = useState(activeCaseId)
  const [caseIdInput, setCaseIdInput] = useState(activeCaseId)
  const [tokenInput, setTokenInput] = useState(() => readTransientToken(location.state))
  const [showToken, setShowToken] = useState(false)

  // Keep the token currently queried in memory only (never in URL, query string, or storage).
  const activeTokenRef = useRef<string>(readTransientToken(location.state))
  const autoFetchedRef = useRef<string | null>(null)

  const [loading, setLoading] = useState(false)
  const [report, setReport] = useState<TrackReportResponse | null>(null)
  const [error, setError] = useState<TrackLookupError | null>(null)

  // Sync case ID input when route parameter changes without an effect.
  if (prevActiveCaseId !== activeCaseId) {
    setPrevActiveCaseId(activeCaseId)
    setCaseIdInput(activeCaseId)
  }

  // Clear transient navigation state once captured in memory so token doesn't linger in history.
  useEffect(() => {
    if (readTransientToken(location.state)) {
      window.history.replaceState(null, '', window.location.pathname)
    }
  }, [location.state])

  const performLookup = useCallback(async (targetCaseId: string, targetToken: string) => {
    const normalizedId = targetCaseId.trim().toUpperCase()
    const trimmedToken = targetToken.trim()

    setReport(null)
    setError(null)

    if (!publicApi.isConfigured) {
      setError({
        kind: 'not_configured',
        message: env.hasInvalidApiBaseUrl
          ? 'The configured API URL is invalid. Use an HTTPS URL (or localhost for local development) in VITE_API_BASE_URL.'
          : 'Live report tracking is not connected yet. Set VITE_API_BASE_URL to query the WarmPaws backend.',
      })
      return
    }

    if (!isValidCaseId(normalizedId)) {
      setError({
        kind: 'invalid_input',
        message: 'Case ID must start with WP- followed by 10 letters or numbers.',
      })
      return
    }

    if (!trimmedToken || /\s/.test(trimmedToken)) {
      setError({
        kind: 'invalid_input',
        message: 'Enter the tracking token provided when your report was submitted.',
      })
      return
    }

    setLoading(true)
    const result = await publicApi.trackReport(normalizedId, trimmedToken)
    setLoading(false)

    if (!result.ok) {
      if (result.kind === 'not_configured') {
        setError({ kind: 'not_configured', message: result.message })
      } else if (result.status === 401) {
        setError({
          kind: 'unauthorized',
          message:
            'We could not verify that Case ID and tracking token. Double-check both values from your confirmation screen.',
        })
      } else if (result.status === 404) {
        setError({
          kind: 'not_found',
          message: 'No report is currently available for that Case ID.',
        })
      } else if (result.status === 400) {
        setError({ kind: 'invalid_input', message: formatPublicApiError(result) })
      } else {
        setError({ kind: 'transient', message: formatPublicApiError(result) })
      }
      return
    }

    setReport(result.data)
  }, [])

  // Auto-lookup only when arriving with both route caseId and transient navigation-state token.
  useEffect(() => {
    const transientToken = activeTokenRef.current
    if (!activeCaseId || !transientToken) return
    const key = `${activeCaseId}`
    if (autoFetchedRef.current === key) return
    autoFetchedRef.current = key
    void performLookup(activeCaseId, transientToken)
  }, [activeCaseId, performLookup])

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault()
    const normalizedId = caseIdInput.trim().toUpperCase()
    const trimmedToken = tokenInput.trim()

    activeTokenRef.current = trimmedToken
    if (normalizedId !== activeCaseId) {
      // Mark as handled before navigating so the auto-fetch effect doesn't double-call.
      autoFetchedRef.current = normalizedId
      navigate(`/track/${encodeURIComponent(normalizedId)}`, { replace: false })
    }
    void performLookup(normalizedId, trimmedToken)
  }

  const handleRetry = () => {
    void performLookup(caseIdInput || activeCaseId, tokenInput || activeTokenRef.current)
  }

  const currentStageIdx = report ? PUBLIC_LIFECYCLE.indexOf(report.status) : -1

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
          Enter both the Case ID and the private tracking token shown when your report was
          submitted. No account is needed.
        </p>

        {!publicApi.isConfigured && (
          <div
            role="status"
            className="mt-5 rounded-xl border border-ice-200 bg-ice-50 px-4 py-3 text-sm text-ice-900"
          >
            {env.hasInvalidApiBaseUrl
              ? 'The configured API URL is invalid. Use an HTTPS URL (or localhost for local development) in VITE_API_BASE_URL.'
              : 'Live report tracking is not connected yet. Set VITE_API_BASE_URL to look up reports.'}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-6 space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5 text-xs font-semibold text-charcoal-700">
              Case ID
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-charcoal-400"
                  aria-hidden="true"
                />
                <input
                  id="case-id-input"
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  value={caseIdInput}
                  onChange={(e) => setCaseIdInput(e.target.value)}
                  placeholder="WP-XXXXXXXXXX"
                  className="min-h-12 w-full rounded-full border hairline-rule bg-ivory-50 pl-11 pr-4 font-mono text-sm uppercase text-charcoal-900 placeholder:font-sans placeholder:normal-case placeholder:text-charcoal-400"
                />
              </div>
            </label>

            <label className="flex flex-col gap-1.5 text-xs font-semibold text-charcoal-700">
              Tracking token
              <div className="relative">
                <KeyRound
                  className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-charcoal-400"
                  aria-hidden="true"
                />
                <input
                  id="tracking-token-input"
                  type={showToken ? 'text' : 'password'}
                  autoComplete="off"
                  spellCheck={false}
                  value={tokenInput}
                  onChange={(e) => setTokenInput(e.target.value)}
                  placeholder="Paste your saved token"
                  className="min-h-12 w-full rounded-full border hairline-rule bg-ivory-50 pl-11 pr-11 font-mono text-sm text-charcoal-900 placeholder:font-sans placeholder:text-charcoal-400"
                />
                <button
                  type="button"
                  onClick={() => setShowToken((prev) => !prev)}
                  aria-label={showToken ? 'Hide tracking token' : 'Show tracking token'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer border-0 bg-transparent p-1.5 text-charcoal-500 hover:text-charcoal-800"
                >
                  {showToken ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <span className="inline-flex items-center gap-1.5 text-xs text-charcoal-500">
              <ShieldCheck className="h-3.5 w-3.5 text-forest-700" aria-hidden="true" />
              Sent privately via request header—never added to the page URL.
            </span>
            <button
              type="submit"
              disabled={loading}
              className="inline-flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-full bg-forest-800 px-6 py-3 text-sm font-semibold text-ivory-50 hover:bg-forest-900 disabled:opacity-60"
            >
              {loading ? 'Checking…' : 'Look up case'}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </form>
      </header>

      {/* Loading State */}
      {loading && (
        <section
          role="status"
          aria-live="polite"
          className="rounded-2xl border hairline-rule bg-ivory-50 p-8 text-sm text-charcoal-600"
        >
          Verifying your tracking credentials and loading the latest public updates…
        </section>
      )}

      {/* Error States */}
      {!loading && error && (
        <section
          role="alert"
          className="space-y-4 rounded-2xl border border-rescue-200 bg-rescue-50/70 p-8"
        >
          <h2 className="font-editorial m-0 text-2xl font-normal text-charcoal-900">
            {error.kind === 'unauthorized'
              ? 'Unable to verify report access'
              : error.kind === 'not_found'
                ? 'Report not found'
                : error.kind === 'not_configured'
                  ? 'Tracking backend not configured'
                  : error.kind === 'invalid_input'
                    ? 'Check your Case ID and token'
                    : 'Could not reach tracking service'}
          </h2>
          <p className="m-0 max-w-xl text-sm leading-relaxed text-charcoal-700">{error.message}</p>
          <div className="flex flex-wrap gap-3">
            {error.kind === 'transient' && (
              <button
                type="button"
                onClick={handleRetry}
                className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full border border-charcoal-900/15 bg-ivory-50 px-5 py-2.5 text-sm font-semibold text-charcoal-900 hover:bg-ivory-200"
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                Try again
              </button>
            )}
            <Link
              to="/report"
              className="inline-flex min-h-11 items-center gap-2 rounded-full bg-rescue-600 px-5 py-2.5 text-sm font-semibold text-ivory-50 no-underline hover:bg-rescue-700"
            >
              Report an Animal
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
        </section>
      )}

      {/* Found Report View (Public Fields Only) */}
      {!loading && report && (
        <article className="space-y-10">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-3">
              <span className="font-mono text-lg font-semibold text-charcoal-900">
                {report.caseId}
              </span>
              <StatusBadge status={report.status} />
              <UrgencyBadge level={report.urgencyLevel} />
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-xs text-charcoal-500">
                Updated {getFreshnessLabel(report.updatedAt).label.toLowerCase()}
              </span>
              <button
                type="button"
                onClick={handleRetry}
                className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full border hairline-rule bg-ivory-50 px-3.5 py-1.5 text-xs font-semibold text-charcoal-800 hover:bg-ivory-200"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Refresh status
              </button>
            </div>
          </div>

          {/* Public Lifecycle Progress */}
          {report.status !== 'declined' ? (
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
          ) : (
            <div className="rounded-2xl border hairline-rule bg-ivory-50 p-6 text-sm text-charcoal-700">
              A shelter could not take on this report at the moment. Please review any public
              updates below.
            </div>
          )}

          <div className="grid gap-10 lg:grid-cols-12">
            {/* Public Summary & Timeline */}
            <div className="space-y-6 lg:col-span-7">
              <div className="space-y-3">
                <h2 className="font-editorial m-0 text-3xl font-normal text-charcoal-900">
                  {SPECIES_LABELS[report.species]} — {report.neighbourhood}
                </h2>
                <p className="m-0 text-xs text-charcoal-500">
                  Reported {formatClockTime(report.createdAt)} ·{' '}
                  {getFreshnessLabel(report.createdAt).label}
                </p>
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

              <div className="border-t hairline-rule pt-6">
                <h3 className="font-editorial m-0 text-2xl font-normal text-charcoal-900">
                  Updates
                </h3>
                {report.statusHistory.length === 0 ? (
                  <p className="mt-3 text-sm text-charcoal-600">No updates recorded yet.</p>
                ) : (
                  <ol className="m-0 mt-4 list-none space-y-4 p-0">
                    {[...report.statusHistory].reverse().map((entry, idx) => (
                      <li key={`${entry.status}-${entry.at}-${idx}`} className="flex items-start gap-3">
                        {entry.status === 'rescued' || entry.status === 'closed' ? (
                          <CheckCircle2
                            className="mt-0.5 h-4 w-4 shrink-0 text-forest-700"
                            aria-hidden="true"
                          />
                        ) : (
                          <Clock
                            className="mt-0.5 h-4 w-4 shrink-0 text-charcoal-400"
                            aria-hidden="true"
                          />
                        )}
                        <div>
                          <div className="text-sm font-semibold text-charcoal-900">
                            {STATUS_LABELS[entry.status]}
                          </div>
                          {entry.publicNote && (
                            <p className="m-0 mt-0.5 text-sm text-charcoal-600">
                              {entry.publicNote}
                            </p>
                          )}
                          <div className="mt-0.5 text-xs text-charcoal-400">
                            {formatClockTime(entry.at)} · {getFreshnessLabel(entry.at).label}
                          </div>
                        </div>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            </div>

            {/* Privacy Explanation Card */}
            <aside className="lg:col-span-5">
              <div className="space-y-3 rounded-2xl border hairline-rule bg-ivory-50 p-6">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.12em] text-forest-700">
                  <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                  Privacy protection
                </div>
                <p className="m-0 text-sm leading-relaxed text-charcoal-700">
                  To protect the animal and the person who submitted the report, exact GPS
                  coordinates, uploaded photographs, reporter contact details, and internal shelter
                  notes are never displayed on public tracking pages.
                </p>
                <p className="m-0 text-xs leading-relaxed text-charcoal-500">
                  Only verified shelter staff authorised to handle this case can access full rescue
                  details.
                </p>
              </div>
            </aside>
          </div>
        </article>
      )}
    </div>
  )
}
