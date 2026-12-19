import { AlertCircle, CheckCircle2, Clock, Info, ShieldAlert } from 'lucide-react'
import { STATUS_LABELS, type ReportStatus, type UrgencyLevel } from '@/services/types'

const URGENCY_STYLES: Record<UrgencyLevel, string> = {
  critical: 'bg-rescue-600 text-ivory-50 border-rescue-700',
  high: 'bg-rescue-100 text-rescue-900 border-rescue-200',
  moderate: 'bg-ice-100 text-ice-900 border-ice-200',
  low: 'bg-forest-100 text-forest-800 border-forest-200',
}

function UrgencyIcon({ level }: { level: UrgencyLevel }) {
  if (level === 'critical') return <ShieldAlert className="h-3 w-3 shrink-0" aria-hidden="true" />
  if (level === 'high') return <AlertCircle className="h-3 w-3 shrink-0" aria-hidden="true" />
  if (level === 'moderate') return <Info className="h-3 w-3 shrink-0" aria-hidden="true" />
  return <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
}

export function UrgencyBadge({ level, score }: { level: UrgencyLevel; score?: number }) {
  return (
    <span
      className={[
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold capitalize tracking-[0.02em]',
        URGENCY_STYLES[level],
      ].join(' ')}
    >
      <UrgencyIcon level={level} />
      <span>{level}</span>
      {typeof score === 'number' && <span className="font-mono opacity-90">{score}</span>}
    </span>
  )
}

const STATUS_STYLES: Record<ReportStatus, string> = {
  submitted: 'bg-ivory-200 text-charcoal-800 border-charcoal-900/15',
  under_review: 'bg-ice-50 text-ice-900 border-ice-200',
  accepted: 'bg-ice-100 text-ice-900 border-ice-200',
  en_route: 'bg-rescue-50 text-rescue-900 border-rescue-200',
  rescued: 'bg-forest-800 text-ivory-50 border-forest-900',
  closed: 'bg-charcoal-200/70 text-charcoal-700 border-charcoal-900/15',
  declined: 'bg-ivory-100 text-charcoal-600 border-charcoal-900/15',
}

export function StatusBadge({ status }: { status: ReportStatus }) {
  return (
    <span
      className={[
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium',
        STATUS_STYLES[status],
      ].join(' ')}
    >
      {(status === 'submitted' || status === 'under_review') && (
        <Clock className="h-3 w-3 shrink-0 opacity-75" aria-hidden="true" />
      )}
      {status === 'rescued' && (
        <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
      )}
      <span>{STATUS_LABELS[status]}</span>
    </span>
  )
}
