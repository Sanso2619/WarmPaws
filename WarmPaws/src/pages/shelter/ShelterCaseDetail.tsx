import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, CheckCircle2, ImageOff, Lock, RefreshCw } from 'lucide-react'
import { InteractiveMap } from '@/components/common/InteractiveMap'
import { StatusBadge, UrgencyBadge } from '@/components/common/UrgencyBadge'
import { formatClockTime, formatCoords, getFreshnessLabel } from '@/services/geo'
import {
  ALLOWED_STATUS_TRANSITIONS,
  formatShelterApiError,
  type ShelterCaseDetailResponse,
} from '@/services/shelterApi'
import { useShelterAuth } from '@/services/shelterAuth'
import {
  CONDITION_LABELS,
  SPECIES_LABELS,
  STATUS_LABELS,
  type ReportStatus,
} from '@/services/types'

const STATUS_BUTTON_LABEL: Record<ReportStatus, string> = {
  submitted: 'Submitted',
  under_review: 'Under review',
  accepted: 'Accept case',
  en_route: 'Mark rescuer on the way',
  rescued: 'Mark rescued',
  closed: 'Close case',
  declined: 'Decline',
}

export default function ShelterCaseDetail() {
  const { caseId } = useParams<{ caseId: string }>()
  const { shelterApi } = useShelterAuth()
  const normalizedId = caseId?.trim().toUpperCase() ?? ''

  const [reloadSeq, setReloadSeq] = useState(0)
  const requestKey = `${normalizedId}|${reloadSeq}`
  const [loadedKey, setLoadedKey] = useState('')
  const [report, setReport] = useState<ShelterCaseDetailResponse | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [notFound, setNotFound] = useState(false)
  const loading = Boolean(normalizedId) && shelterApi.isConfigured && loadedKey !== requestKey

  // Mutation form inputs
  const [decisionReason, setDecisionReason] = useState('')
  const [responderInput, setResponderInput] = useState('')
  const [publicUpdateNote, setPublicUpdateNote] = useState('')
  const [outcomeInput, setOutcomeInput] = useState('')
  const [internalNoteInput, setInternalNoteInput] = useState('')
  const [saving, setSaving] = useState(false)
  const [feedback, setFeedback] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  useEffect(() => {
    if (!normalizedId || !shelterApi.isConfigured) return
    const controller = new AbortController()
    let active = true

    shelterApi.getCaseDetail(normalizedId, controller.signal).then((result) => {
      if (!active || controller.signal.aborted) return
      if (!result.ok) {
        setReport(null)
        setNotFound(result.status === 404)
        setLoadError(formatShelterApiError(result))
      } else {
        setReport(result.data)
        setResponderInput(result.data.assignedResponderName ?? '')
        setOutcomeInput(result.data.outcomeSummary ?? '')
        setNotFound(false)
        setLoadError(null)
      }
      setLoadedKey(requestKey)
    })

    return () => {
      active = false
      controller.abort()
    }
  }, [normalizedId, shelterApi, requestKey])

  const refreshCase = () => {
    setActionError(null)
    setReloadSeq((s) => s + 1)
  }

  const handleDecision = async (decision: 'accept' | 'decline') => {
    if (!report) return
    setSaving(true)
    setActionError(null)
    setFeedback(null)

    const result = await shelterApi.decideCase(report.caseId, {
      decision,
      ...(decisionReason.trim() ? { reason: decisionReason.trim() } : {}),
    })
    setSaving(false)

    if (!result.ok) {
      setActionError(formatShelterApiError(result))
      if (result.status === 409) {
        setReloadSeq((s) => s + 1)
      }
      return
    }

    setDecisionReason('')
    setFeedback(
      decision === 'accept'
        ? 'Case accepted and assigned to your shelter.'
        : 'Case declined and recorded.',
    )
    setReloadSeq((s) => s + 1)
  }

  const handleStatusUpdate = async (nextStatus: ReportStatus) => {
    if (!report) return
    setSaving(true)
    setActionError(null)
    setFeedback(null)

    const result = await shelterApi.updateCaseStatus(report.caseId, {
      status: nextStatus,
      expectedCurrentStatus: report.status,
      ...(publicUpdateNote.trim() ? { publicNote: publicUpdateNote.trim() } : {}),
      ...(internalNoteInput.trim() ? { internalNote: internalNoteInput.trim() } : {}),
      ...(responderInput.trim() ? { assignedResponderName: responderInput.trim() } : {}),
      ...(outcomeInput.trim() && (nextStatus === 'rescued' || nextStatus === 'closed')
        ? { outcomeSummary: outcomeInput.trim() }
        : {}),
    })
    setSaving(false)

    if (!result.ok) {
      setActionError(formatShelterApiError(result))
      if (result.status === 409) {
        setReloadSeq((s) => s + 1)
      }
      return
    }

    setPublicUpdateNote('')
    setInternalNoteInput('')
    setFeedback(`Case status updated to ${STATUS_LABELS[nextStatus]}.`)
    setReloadSeq((s) => s + 1)
  }

  if (!shelterApi.isConfigured) {
    return (
      <section className="space-y-4 rounded-2xl border hairline-rule bg-ivory-50 p-8">
        <h1 className="font-editorial m-0 text-3xl font-normal text-charcoal-900">
          API not configured
        </h1>
        <p className="m-0 text-sm text-charcoal-600">
          Set <code>VITE_API_BASE_URL</code> to load live case details.
        </p>
      </section>
    )
  }

  if (loading) {
    return (
      <section role="status" className="rounded-2xl border hairline-rule bg-ivory-50 p-8 text-sm text-charcoal-600">
        Loading case <code>{normalizedId}</code>…
      </section>
    )
  }

  if (!report) {
    return (
      <section className="space-y-4 rounded-2xl border hairline-rule bg-ivory-50 p-8">
        <h1 className="font-editorial m-0 text-3xl font-normal text-charcoal-900">
          {notFound ? 'Case not found or unavailable' : 'Unable to load case'}
        </h1>
        <p className="m-0 text-sm text-charcoal-600">
          {notFound
            ? `Report ${normalizedId} could not be found or is assigned to another verified shelter.`
            : loadError ?? 'Please try again.'}
        </p>
        <div className="flex flex-wrap gap-3">
          {!notFound && (
            <button
              type="button"
              onClick={refreshCase}
              className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-full border hairline-rule bg-ivory-100 px-5 py-2 text-sm font-semibold text-charcoal-900"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Retry
            </button>
          )}
          <Link
            to="/shelter"
            className="inline-flex min-h-10 items-center gap-2 rounded-full bg-forest-800 px-5 py-2 text-sm font-semibold text-ivory-50 no-underline"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back to queue
          </Link>
        </div>
      </section>
    )
  }

  const nextTransitions = ALLOWED_STATUS_TRANSITIONS[report.status] ?? []
  const canDecide = report.status === 'submitted' || report.status === 'under_review'
  const canAdvanceStatus = nextTransitions.length > 0

  return (
    <div className="space-y-10">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <Link
          to="/shelter"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-charcoal-600 no-underline hover:text-forest-800"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to incoming queue
        </Link>
        <button
          type="button"
          onClick={refreshCase}
          disabled={saving}
          className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full border hairline-rule bg-ivory-50 px-3.5 py-1.5 text-xs font-semibold text-charcoal-800 hover:bg-ivory-200 disabled:opacity-60"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          Refresh case
        </button>
      </div>

      {feedback && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-forest-200 bg-forest-100/80 px-5 py-3.5 text-sm text-forest-900"
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-forest-700" aria-hidden="true" />
            <span>{feedback}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="cursor-pointer border-0 bg-transparent text-xs font-semibold text-forest-800 underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {actionError && (
        <div
          role="alert"
          className="rounded-xl border border-rescue-200 bg-rescue-50 px-5 py-3.5 text-sm text-rescue-900"
        >
          {actionError}
        </div>
      )}

      <header className="border-b hairline-rule pb-8">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="font-mono text-sm font-semibold text-charcoal-900">{report.caseId}</span>
          <UrgencyBadge level={report.urgency.level} score={report.urgency.score} />
          <StatusBadge status={report.status} />
        </div>
        <h1 className="font-editorial m-0 mt-3 text-[clamp(2rem,4vw,3.1rem)] font-normal leading-[1.08] text-charcoal-900">
          {SPECIES_LABELS[report.species]} — {report.neighbourhood}
        </h1>
        <p className="mb-0 mt-2 text-sm text-charcoal-600">
          {report.locationLabel} · {getFreshnessLabel(report.createdAt).label} (
          {formatClockTime(report.createdAt)})
        </p>
      </header>

      <div className="grid gap-10 lg:grid-cols-12">
        {/* Photo, Details & Map */}
        <div className="space-y-8 lg:col-span-7">
          <div className="overflow-hidden rounded-2xl border hairline-rule bg-ivory-50">
            {report.photoStatus === 'ready' && report.photoPresignedUrl ? (
              <img
                src={report.photoPresignedUrl}
                alt={`Sanitised photograph for case ${report.caseId}`}
                className="max-h-96 w-full object-cover"
              />
            ) : (
              <div className="flex h-56 flex-col items-center justify-center gap-2 bg-ivory-200/60 px-6 text-center text-sm text-charcoal-600">
                <ImageOff className="h-5 w-5 opacity-60" aria-hidden="true" />
                <span>
                  {report.photoStatus === 'pending'
                    ? 'Photograph is still being checked and optimised. Refresh shortly to view.'
                    : report.photoStatus === 'failed'
                      ? 'The uploaded photograph did not pass safety processing and cannot be displayed.'
                      : 'No photograph attached to this report.'}
                </span>
              </div>
            )}
          </div>

          <section className="space-y-3">
            <h2 className="font-editorial m-0 text-2xl font-normal text-charcoal-900">
              Reported details
            </h2>
            <p className="m-0 text-base leading-relaxed text-charcoal-800">
              {report.notes || 'No additional description provided.'}
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              {report.conditions.map((cond) => (
                <span
                  key={cond}
                  className="rounded-full bg-ivory-200 px-3 py-1 text-xs font-medium text-charcoal-800"
                >
                  {CONDITION_LABELS[cond]}
                </span>
              ))}
            </div>
            {(report.ambientTempC !== undefined || report.windKph !== undefined) && (
              <p className="m-0 text-xs text-charcoal-600">
                {report.ambientTempC !== undefined ? `Estimated temp: ${report.ambientTempC}°C` : ''}
                {report.ambientTempC !== undefined && report.windKph !== undefined ? ' · ' : ''}
                {report.windKph !== undefined ? `Wind: ${report.windKph} km/h` : ''}
              </p>
            )}
            {report.reporterContact && (
              <p className="m-0 pt-2 text-xs text-charcoal-600">
                <strong className="text-charcoal-900">Private reporter callback:</strong>{' '}
                {report.reporterContact}
              </p>
            )}
          </section>

          <section className="space-y-3">
            <h2 className="font-editorial m-0 text-2xl font-normal text-charcoal-900">
              Animal location
            </h2>
            <InteractiveMap
              initialCenter={report.coordinates}
              initialZoom={14}
              heightClass="h-72"
              pins={[
                {
                  id: report.caseId,
                  position: report.coordinates,
                  title: `${report.caseId} · ${SPECIES_LABELS[report.species]}`,
                  subtitle: report.locationLabel,
                  tone: 'rescue',
                  isSimulated: false,
                },
              ]}
              userLocation={report.reporterLocation ?? null}
              caption={formatCoords(report.coordinates)}
            />
          </section>

          <section className="space-y-3 border-t hairline-rule pt-6">
            <h2 className="font-editorial m-0 text-2xl font-normal text-charcoal-900">
              Why this case is prioritised
            </h2>
            <ul className="m-0 list-none divide-y divide-charcoal-900/10 p-0 text-sm">
              {report.urgency.factors.map((f, i) => (
                <li key={i} className="flex items-start justify-between gap-4 py-2.5">
                  <div>
                    <div className="font-medium text-charcoal-900">{f.label}</div>
                    <div className="text-xs text-charcoal-500">{f.detail}</div>
                  </div>
                  <span className="font-mono font-semibold text-forest-800">+{f.points}</span>
                </li>
              ))}
            </ul>
          </section>
        </div>

        {/* Operational Actions Sidebar */}
        <aside className="space-y-6 lg:col-span-5">
          {/* Decision Section for Incoming Cases */}
          {canDecide && (
            <section className="space-y-4 rounded-2xl border hairline-rule bg-ivory-50 p-6">
              <h2 className="font-editorial m-0 text-2xl font-normal text-charcoal-900">
                Review incoming request
              </h2>
              <label className="flex flex-col gap-1.5 text-xs font-medium text-charcoal-700">
                Optional internal note / reason
                <textarea
                  rows={2}
                  maxLength={500}
                  value={decisionReason}
                  onChange={(e) => setDecisionReason(e.target.value)}
                  placeholder="Optional context saved privately for your team…"
                  className="rounded-lg border hairline-rule bg-ivory-100 px-3 py-2 text-sm font-normal text-charcoal-900"
                />
              </label>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleDecision('accept')}
                  className="min-h-10 flex-1 cursor-pointer rounded-full bg-forest-800 px-4 py-2 text-xs font-semibold text-ivory-50 hover:bg-forest-900 disabled:opacity-60"
                >
                  {saving ? 'Saving…' : 'Accept case'}
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleDecision('decline')}
                  className="min-h-10 cursor-pointer rounded-full border hairline-rule bg-ivory-100 px-4 py-2 text-xs font-semibold text-charcoal-700 hover:bg-ivory-200 disabled:opacity-60"
                >
                  Decline
                </button>
              </div>
            </section>
          )}

          {/* Status Workflow for Accepted / Active Cases */}
          {canAdvanceStatus && (
            <section className="space-y-4 rounded-2xl border hairline-rule bg-ivory-50 p-6">
              <h2 className="font-editorial m-0 text-2xl font-normal text-charcoal-900">
                Update rescue status
              </h2>

              <label className="flex flex-col gap-1.5 text-xs font-medium text-charcoal-700">
                Assigned responder or team
                <input
                  type="text"
                  maxLength={100}
                  value={responderInput}
                  onChange={(e) => setResponderInput(e.target.value)}
                  placeholder="e.g. Van B · Aarav Mehta"
                  className="rounded-lg border hairline-rule bg-ivory-100 px-3 py-2 text-sm font-normal text-charcoal-900"
                />
              </label>

              <label className="flex flex-col gap-1.5 text-xs font-medium text-charcoal-700">
                Public update message (shown on tracker)
                <input
                  type="text"
                  maxLength={300}
                  value={publicUpdateNote}
                  onChange={(e) => setPublicUpdateNote(e.target.value)}
                  placeholder="e.g. Responder carrying warm blankets"
                  className="rounded-lg border hairline-rule bg-ivory-100 px-3 py-2 text-sm font-normal text-charcoal-900"
                />
              </label>

              <label className="flex flex-col gap-1.5 text-xs font-medium text-charcoal-700">
                Outcome summary (for Rescued / Closed)
                <input
                  type="text"
                  maxLength={500}
                  value={outcomeInput}
                  onChange={(e) => setOutcomeInput(e.target.value)}
                  placeholder="e.g. Warmed and settled safely indoors"
                  className="rounded-lg border hairline-rule bg-ivory-100 px-3 py-2 text-sm font-normal text-charcoal-900"
                />
              </label>

              <label className="flex flex-col gap-1.5 text-xs font-medium text-charcoal-700">
                Private internal note (attached to update)
                <textarea
                  rows={2}
                  maxLength={500}
                  value={internalNoteInput}
                  onChange={(e) => setInternalNoteInput(e.target.value)}
                  placeholder="Dispatch note or handoff detail (never public)…"
                  className="rounded-lg border hairline-rule bg-ivory-100 px-3 py-2 text-xs font-normal text-charcoal-900"
                />
              </label>

              <div className="flex flex-col gap-2 pt-1">
                {nextTransitions.map((nextStatus) => (
                  <button
                    key={nextStatus}
                    type="button"
                    disabled={saving}
                    onClick={() => void handleStatusUpdate(nextStatus)}
                    className={[
                      'min-h-10 w-full cursor-pointer rounded-full px-4 py-2 text-xs font-semibold disabled:opacity-60',
                      nextStatus === 'en_route'
                        ? 'bg-rescue-600 text-ivory-50 hover:bg-rescue-700'
                        : nextStatus === 'rescued'
                          ? 'bg-forest-800 text-ivory-50 hover:bg-forest-900'
                          : 'border hairline-rule bg-ivory-100 text-charcoal-800 hover:bg-ivory-200',
                    ].join(' ')}
                  >
                    {saving ? 'Saving…' : STATUS_BUTTON_LABEL[nextStatus]}
                  </button>
                ))}
              </div>

              <p className="m-0 text-[11px] leading-relaxed text-charcoal-500">
                Responder names and internal notes are saved atomically when you advance the case
                status.
              </p>
            </section>
          )}

          {/* Status history */}
          <section className="space-y-3 rounded-2xl border hairline-rule bg-ivory-50 p-6">
            <h2 className="font-editorial m-0 text-xl font-normal text-charcoal-900">
              Status history
            </h2>
            {report.statusHistory.length === 0 ? (
              <p className="m-0 text-xs text-charcoal-500">No history entries yet.</p>
            ) : (
              <ul className="m-0 list-none space-y-2.5 p-0 text-xs">
                {[...report.statusHistory].reverse().map((h, i) => (
                  <li key={`${h.status}-${h.at}-${i}`} className="text-charcoal-700">
                    <strong className="text-charcoal-900">{STATUS_LABELS[h.status]}</strong> ·{' '}
                    <span className="text-charcoal-500">{formatClockTime(h.at)}</span>
                    {h.publicNote && <div className="text-charcoal-500">{h.publicNote}</div>}
                  </li>
                ))}
              </ul>
            )}
            {report.outcomeSummary && (
              <p className="m-0 border-t hairline-rule pt-3 text-xs text-forest-900">
                <strong>Outcome:</strong> {report.outcomeSummary}
              </p>
            )}
          </section>

          {/* Private Internal Notes Log */}
          <section className="space-y-3 rounded-2xl border border-ice-200 bg-ice-50/70 p-6">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-ice-900">
              <Lock className="h-3.5 w-3.5" aria-hidden="true" />
              Internal shelter notes (private)
            </div>
            <p className="m-0 text-xs text-ice-900/75">
              Never shown on the public tracking page.
            </p>
            {report.internalNotes.length === 0 ? (
              <p className="m-0 text-xs text-ice-900/70">No internal notes recorded yet.</p>
            ) : (
              <ul className="m-0 list-none space-y-2 p-0 text-xs">
                {report.internalNotes.map((note) => (
                  <li
                    key={note.id}
                    className="rounded-lg border border-ice-200/80 bg-ivory-50 px-3 py-2 text-charcoal-800"
                  >
                    <div className="text-[11px] font-medium text-charcoal-500">
                      {note.authorLabel} · {formatClockTime(note.at)}
                    </div>
                    <div className="mt-0.5">{note.text}</div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </aside>
      </div>
    </div>
  )
}
