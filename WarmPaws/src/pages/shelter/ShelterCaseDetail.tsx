import { useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, CheckCircle2, Lock } from 'lucide-react'
import { InteractiveMap } from '@/components/common/InteractiveMap'
import { ReportPhoto } from '@/components/common/ReportPhoto'
import { StatusBadge, UrgencyBadge } from '@/components/common/UrgencyBadge'
import { useWarmPawsStore } from '@/services/dataStore'
import { formatClockTime, formatCoords, getFreshnessLabel } from '@/services/geo'
import { useShelterAuth } from '@/services/shelterAuth'
import {
  CONDITION_LABELS,
  SPECIES_LABELS,
  STATUS_LABELS,
  type ReportStatus,
} from '@/services/types'

export default function ShelterCaseDetail() {
  const { caseId } = useParams<{ caseId: string }>()
  const { session } = useShelterAuth()
  const {
    getReportById,
    updateReportStatus,
    assignResponder,
    addInternalNote,
  } = useWarmPawsStore()

  const report = caseId ? getReportById(caseId) : undefined
  const [responderInput, setResponderInput] = useState(report?.assignedResponderName ?? '')
  const [publicUpdateNote, setPublicUpdateNote] = useState('')
  const [outcomeInput, setOutcomeInput] = useState(report?.outcomeSummary ?? '')
  const [internalNoteInput, setInternalNoteInput] = useState('')
  const [feedback, setFeedback] = useState<string | null>(null)

  if (!report) {
    return (
      <section className="space-y-4 rounded-2xl border hairline-rule bg-ivory-50 p-8">
        <h1 className="font-editorial m-0 text-3xl font-normal text-charcoal-900">
          Case not found
        </h1>
        <p className="m-0 text-sm text-charcoal-600">
          We could not find report <code>{caseId}</code> in the queue.
        </p>
        <Link
          to="/shelter"
          className="inline-flex min-h-10 items-center gap-2 rounded-full bg-forest-800 px-5 py-2 text-sm font-semibold text-ivory-50 no-underline"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to queue
        </Link>
      </section>
    )
  }

  const shelterName = session?.shelterName ?? 'Shelter Team'

  const handleStatusUpdate = (nextStatus: ReportStatus, message: string) => {
    updateReportStatus(report.id, nextStatus, {
      publicNote: publicUpdateNote || undefined,
      shelterName,
      responderName: responderInput.trim() || report.assignedResponderName,
      outcomeSummary:
        nextStatus === 'rescued' || nextStatus === 'closed'
          ? outcomeInput.trim() || report.outcomeSummary
          : report.outcomeSummary,
    })
    setPublicUpdateNote('')
    setFeedback(message)
  }

  const handleAssignSubmit = (e: FormEvent) => {
    e.preventDefault()
    assignResponder(report.id, responderInput)
    setFeedback(
      responderInput.trim()
        ? `Assigned to ${responderInput.trim()}.`
        : 'Responder assignment cleared.',
    )
  }

  const handleInternalNote = (e: FormEvent) => {
    e.preventDefault()
    if (!internalNoteInput.trim()) return
    addInternalNote(report.id, shelterName, internalNoteInput)
    setInternalNoteInput('')
    setFeedback('Private shelter note saved (hidden from public tracking).')
  }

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
        <Link
          to={`/track/${report.id}`}
          className="text-xs font-semibold text-forest-800 no-underline hover:underline"
        >
          Preview public tracking view →
        </Link>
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

      <header className="border-b hairline-rule pb-8">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="font-mono text-sm font-semibold text-charcoal-900">{report.id}</span>
          <UrgencyBadge level={report.urgency.level} score={report.urgency.score} />
          <StatusBadge status={report.status} />
          {report.isSimulated && (
            <span className="rounded bg-ivory-200 px-2 py-0.5 text-xs font-medium text-charcoal-700">
              Sample case
            </span>
          )}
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
            <ReportPhoto
              imageRef={report.imageRef}
              alt={`Submitted photograph for case ${report.id}`}
              className="max-h-96 w-full object-cover"
              emptyLabel="No photograph attached to this report"
            />
          </div>

          <section className="space-y-3">
            <h2 className="font-editorial m-0 text-2xl font-normal text-charcoal-900">
              Reported details
            </h2>
            <p className="m-0 text-base leading-relaxed text-charcoal-800">{report.notes}</p>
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
                  id: report.id,
                  position: report.coordinates,
                  title: `${report.id} · ${SPECIES_LABELS[report.species]}`,
                  subtitle: report.locationLabel,
                  tone: 'rescue',
                  isSimulated: report.isSimulated,
                },
              ]}
              showSampleLegend={report.isSimulated}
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
          {/* Status Workflow */}
          <section className="space-y-4 rounded-2xl border hairline-rule bg-ivory-50 p-6">
            <h2 className="font-editorial m-0 text-2xl font-normal text-charcoal-900">
              Update rescue status
            </h2>

            <label className="flex flex-col gap-1.5 text-xs font-medium text-charcoal-700">
              Public update message (shown on tracker)
              <input
                type="text"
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
                value={outcomeInput}
                onChange={(e) => setOutcomeInput(e.target.value)}
                placeholder="e.g. Warmed and settled safely indoors"
                className="rounded-lg border hairline-rule bg-ivory-100 px-3 py-2 text-sm font-normal text-charcoal-900"
              />
            </label>

            <div className="flex flex-wrap gap-2 pt-1">
              {(report.status === 'submitted' ||
                report.status === 'under_review' ||
                report.status === 'declined') && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      handleStatusUpdate('accepted', 'Case accepted and visible on public tracker.')
                    }
                    className="min-h-10 flex-1 cursor-pointer rounded-full bg-forest-800 px-4 py-2 text-xs font-semibold text-ivory-50 hover:bg-forest-900"
                  >
                    Accept case
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleStatusUpdate('declined', 'Case marked declined and unassigned.')
                    }
                    className="min-h-10 cursor-pointer rounded-full border hairline-rule bg-ivory-100 px-4 py-2 text-xs font-semibold text-charcoal-700 hover:bg-ivory-200"
                  >
                    Decline
                  </button>
                </>
              )}

              {report.status === 'accepted' && (
                <button
                  type="button"
                  onClick={() =>
                    handleStatusUpdate('en_route', 'Marked rescue in progress.')
                  }
                  className="min-h-10 w-full cursor-pointer rounded-full bg-rescue-600 px-4 py-2 text-xs font-semibold text-ivory-50 hover:bg-rescue-700"
                >
                  Mark rescuer on the way
                </button>
              )}

              {report.status === 'en_route' && (
                <button
                  type="button"
                  onClick={() =>
                    handleStatusUpdate('rescued', 'Marked rescued! Public tracker updated.')
                  }
                  className="min-h-10 w-full cursor-pointer rounded-full bg-forest-800 px-4 py-2 text-xs font-semibold text-ivory-50 hover:bg-forest-900"
                >
                  Mark rescued
                </button>
              )}

              {report.status === 'rescued' && (
                <button
                  type="button"
                  onClick={() => handleStatusUpdate('closed', 'Case closed.')}
                  className="min-h-10 w-full cursor-pointer rounded-full border hairline-rule bg-ivory-100 px-4 py-2 text-xs font-semibold text-charcoal-800 hover:bg-ivory-200"
                >
                  Close case
                </button>
              )}
            </div>

            {/* Direct status history */}
            <div className="border-t hairline-rule pt-4">
              <div className="mb-2 text-xs font-semibold text-charcoal-600">Status history</div>
              <ul className="m-0 list-none space-y-2 p-0 text-xs">
                {[...report.statusHistory].reverse().map((h, i) => (
                  <li key={i} className="text-charcoal-700">
                    <strong className="text-charcoal-900">{STATUS_LABELS[h.status]}</strong> ·{' '}
                    <span className="text-charcoal-500">{formatClockTime(h.at)}</span>
                    {h.publicNote && <div className="text-charcoal-500">{h.publicNote}</div>}
                  </li>
                ))}
              </ul>
            </div>
          </section>

          {/* Assign Responder */}
          <form
            onSubmit={handleAssignSubmit}
            className="space-y-3 rounded-2xl border hairline-rule bg-ivory-50 p-6"
          >
            <h2 className="font-editorial m-0 text-xl font-normal text-charcoal-900">
              Assign responder or team
            </h2>
            <input
              type="text"
              value={responderInput}
              onChange={(e) => setResponderInput(e.target.value)}
              placeholder="e.g. Van B · Aarav Mehta"
              className="w-full rounded-lg border hairline-rule bg-ivory-100 px-3 py-2 text-sm text-charcoal-900"
            />
            <button
              type="submit"
              className="min-h-10 w-full cursor-pointer rounded-full border hairline-rule bg-ivory-100 px-4 py-2 text-xs font-semibold text-charcoal-900 hover:bg-ivory-200"
            >
              Save assignment
            </button>
          </form>

          {/* Private Internal Notes */}
          <section className="space-y-3 rounded-2xl border border-ice-200 bg-ice-50/70 p-6">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-ice-900">
              <Lock className="h-3.5 w-3.5" aria-hidden="true" />
              Internal shelter notes (private)
            </div>
            <p className="m-0 text-xs text-ice-900/75">
              Never shown on the public tracking page.
            </p>

            {(report.internalNotes ?? []).length > 0 && (
              <ul className="m-0 list-none space-y-2 p-0 text-xs">
                {(report.internalNotes ?? []).map((note) => (
                  <li
                    key={note.id}
                    className="rounded-lg border border-ice-200/80 bg-ivory-50 px-3 py-2 text-charcoal-800"
                  >
                    <div className="text-[11px] font-medium text-charcoal-500">
                      {note.author} · {formatClockTime(note.at)}
                    </div>
                    <div className="mt-0.5">{note.text}</div>
                  </li>
                ))}
              </ul>
            )}

            <form onSubmit={handleInternalNote} className="space-y-2">
              <textarea
                rows={2}
                value={internalNoteInput}
                onChange={(e) => setInternalNoteInput(e.target.value)}
                placeholder="Add dispatch note, gear reminder, or handoff detail…"
                className="w-full rounded-lg border border-ice-200 bg-ivory-50 px-3 py-2 text-xs text-charcoal-900"
              />
              <button
                type="submit"
                className="min-h-9 w-full cursor-pointer rounded-full bg-forest-800 px-4 py-1.5 text-xs font-semibold text-ivory-50 hover:bg-forest-900"
              >
                Add internal note
              </button>
            </form>
          </section>
        </aside>
      </div>
    </div>
  )
}
