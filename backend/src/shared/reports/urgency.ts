import type {
  AnimalCondition,
  Species,
  UrgencyBreakdown,
  UrgencyFactor,
  UrgencyLevel,
} from '../types/index.ts'

const CONDITION_WEIGHTS: Record<
  AnimalCondition,
  { points: number; label: string; detail: string }
> = {
  moving_normally: {
    points: 0,
    label: 'Moving normally',
    detail: 'Animal is mobile and responsive',
  },
  lethargic: {
    points: 24,
    label: 'Weak or unable to stand',
    detail: 'Needs prompt shelter assessment',
  },
  injured: {
    points: 22,
    label: 'Visible injury',
    detail: 'Reduced mobility limits seeking warmth',
  },
  dehydrated: {
    points: 22,
    label: 'Unresponsive / dehydrated',
    detail: 'Requires immediate responder attention',
  },
  wet_coat: {
    points: 18,
    label: 'Wet or exposed coat',
    detail: 'Wet fur loses insulating warmth rapidly',
  },
  under_vehicle: {
    points: 16,
    label: 'Under vehicle',
    detail: 'Immediate risk if the vehicle starts',
  },
  young_or_senior: {
    points: 15,
    label: 'Very young or alone',
    detail: 'Younger animals lose heat fastest',
  },
  shivering: {
    points: 14,
    label: 'Visible shivering',
    detail: 'Active sign of cold discomfort',
  },
  no_shelter: {
    points: 9,
    label: 'No shelter nearby',
    detail: 'Exposed to open air and frost',
  },
  other: {
    points: 6,
    label: 'Other concern',
    detail: 'Marked for closer review',
  },
}

/**
 * Server-side urgency scoring (0–100), aligned with WarmPaws' frontend
 * `riskEngine.ts` rules. Never trust client-supplied urgency scores or levels.
 * Not a veterinary diagnosis or clinically validated predictor.
 */
export function calculateUrgency(input: {
  conditions: AnimalCondition[]
  species: Species
  ambientTempC?: number
  windKph?: number
}): UrgencyBreakdown {
  const factors: UrgencyFactor[] = []

  if (typeof input.ambientTempC === 'number') {
    if (input.ambientTempC <= 4) {
      factors.push({
        label: 'Severe cold exposure',
        points: 28,
        detail: `${input.ambientTempC}°C outside temperature`,
      })
    } else if (input.ambientTempC <= 8) {
      factors.push({
        label: 'Low temperature',
        points: 20,
        detail: `${input.ambientTempC}°C outside temperature`,
      })
    } else if (input.ambientTempC <= 13) {
      factors.push({
        label: 'Chilly conditions',
        points: 10,
        detail: `${input.ambientTempC}°C outside temperature`,
      })
    }
  }

  if (typeof input.windKph === 'number') {
    if (input.windKph >= 18) {
      factors.push({
        label: 'Strong wind chill',
        points: 10,
        detail: `${input.windKph} km/h wind increases heat loss`,
      })
    } else if (input.windKph >= 10) {
      factors.push({
        label: 'Moderate wind',
        points: 5,
        detail: `${input.windKph} km/h breeze speeds up cooling`,
      })
    }
  }

  const seen = new Set<AnimalCondition>()
  for (const cond of input.conditions) {
    if (seen.has(cond)) continue
    seen.add(cond)
    const meta = CONDITION_WEIGHTS[cond]
    if (meta && meta.points > 0) {
      factors.push({
        label: meta.label,
        points: meta.points,
        detail: meta.detail,
      })
    }
  }

  if (input.species === 'bird' || input.species === 'cat') {
    factors.push({
      label: 'Small body size',
      points: 6,
      detail: 'Smaller animals cool down faster in winter wind',
    })
  }

  const rawTotal = factors.reduce((sum, factor) => sum + factor.points, 0)
  const score = Math.min(100, Math.max(0, Math.round(rawTotal)))
  const level: UrgencyLevel =
    score >= 72 ? 'critical' : score >= 48 ? 'high' : score >= 25 ? 'moderate' : 'low'

  return { score, level, factors }
}

/**
 * Lexicographically sortable GSI range key for `StatusUrgencyIndex`.
 * Example: score 74 at 2026-12-19T01:30:00.000Z -> `074#2026-12-19T01:30:00.000Z`
 */
export function formatUrgencyKey(score: number, createdAtIso: string): string {
  const clamped = Math.min(100, Math.max(0, Math.round(score)))
  return `${String(clamped).padStart(3, '0')}#${createdAtIso}`
}
