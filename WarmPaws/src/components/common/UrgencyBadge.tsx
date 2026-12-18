import type { ReportStatus, UrgencyLevel } from '@/services/types'
import { STATUS_LABELS } from '@/services/types'

const URGENCY_STYLES: Record<UrgencyLevel, string> = {
  critical: 'bg-rescue-600 text-ivory-50 border-rescue-700',
  high: 'bg-rescue-100 text-rescue-900 border-rescue-200',
  moderate: 'bg-ice-100 text-ice-900 border-ice-200',
  low: 'bg-forest-100 text-forest-800 border-forest-200',
}

export function UrgencyBadge({ level, score }: { level: UrgencyLevel; score?: number }) {
  return (
    <span
      className={[
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-[0.08em]',
        URGENCY_STYLES[level],
      ].join(' ')}
    >
      <span>{level}</span>
      {typeof score === 'number' && <span className="font-mono opacity-90">{score}</span>}
    </span>
  )
}

const STATUS_STYLES: Record<ReportStatus, string> = {
  pending: 'bg-ivory-200 text-charcoal-800 border-charcoal-900/15',
  accepted: 'bg-ice-100 text-ice-900 border-ice-200',
  en_route: 'bg-rescue-50 text-rescue-900 border-rescue-200',
  sheltered: 'bg-forest-800 text-ivory-50 border-forest-900',
  closed: 'bg-charcoal-200/70 text-charcoal-700 border-charcoal-900/15',
  declined: 'bg-ivory-100 text-charcoal-500 border-charcoal-900/12',
}

export function StatusBadge({ status }: { status: ReportStatus }) {
  return (
    <span
      className={[
        'inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-medium',
        STATUS_STYLES[status],
      ].join(' ')}
    >
      {STATUS_LABELS[status]}
    </span>
  )
}
