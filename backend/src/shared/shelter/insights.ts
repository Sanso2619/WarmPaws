import type {
  AreaRiskClassification,
  CommunityPublicItemType,
  InsightsPeriodDays,
  ReportStatus,
  ShelterInsightsResponse,
  ShelterResourceCategory,
  ShelterResourceRecord,
  UrgencyLevel,
  ValidationIssue,
} from '../types/index.ts'

export interface ReportInsightSummary {
  neighbourhood: string
  neighbourhoodKey?: string
  status: ReportStatus
  urgencyLevel: UrgencyLevel
  createdAt: string
}

export interface CommunityInsightSummary {
  itemType: CommunityPublicItemType
  neighbourhood: string
  neighbourhoodKey?: string
  moderationStatus: string
  createdAt: string
}

export interface ParsedInsightsQuery {
  area: string | null
  neighbourhoodKey: string | null
  periodDays: InsightsPeriodDays
}

const OPEN_STATUSES = new Set<ReportStatus>(['submitted', 'under_review', 'accepted', 'en_route'])
const RESOLVED_STATUSES = new Set<ReportStatus>(['rescued', 'closed'])

function normalizeArea(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ')
}

export function parseInsightsQuery(
  queryParams: Record<string, string | undefined> | undefined,
): { ok: true; value: ParsedInsightsQuery } | { ok: false; message: string; details: ValidationIssue[] } {
  const issues: ValidationIssue[] = []

  const rawArea = queryParams?.area?.trim() ?? queryParams?.neighbourhood?.trim() ?? ''
  let area: string | null = null
  let neighbourhoodKey: string | null = null
  if (rawArea.length > 0) {
    if (rawArea.length > 120) {
      issues.push({ field: 'area', message: 'area must be at most 120 characters.' })
    } else {
      area = rawArea
      neighbourhoodKey = normalizeArea(rawArea)
    }
  }

  let periodDays: InsightsPeriodDays = 30
  const rawPeriod = queryParams?.period?.trim().toLowerCase()
  if (rawPeriod) {
    if (rawPeriod === '7' || rawPeriod === '7d') {
      periodDays = 7
    } else if (rawPeriod === '30' || rawPeriod === '30d') {
      periodDays = 30
    } else if (rawPeriod === '90' || rawPeriod === '90d') {
      periodDays = 90
    } else {
      issues.push({
        field: 'period',
        message: 'period must be one of: 7, 30, 90 (or 7d, 30d, 90d).',
      })
    }
  }

  if (issues.length > 0) {
    return { ok: false, message: 'Invalid query parameters.', details: issues }
  }

  return { ok: true, value: { area, neighbourhoodKey, periodDays } }
}

/**
 * Pure, explainable aggregation helper for `GET /shelter/insights`.
 * Does not invent data: when no matching reports or approved community items
 * exist, returns `insufficient_data` with `score: null`.
 */
export function computeShelterInsights(input: {
  area: string | null
  periodDays: InsightsPeriodDays
  windowStart: string
  windowEnd: string
  generatedAt: string
  reports: ReportInsightSummary[]
  communityItems: CommunityInsightSummary[]
  resources: ShelterResourceRecord[]
  reportsTruncated?: boolean
  communityTruncated?: boolean
}): ShelterInsightsResponse {
  const byUrgency: Record<UrgencyLevel, number> = {
    critical: 0,
    high: 0,
    moderate: 0,
    low: 0,
  }
  const byStatus: Record<ReportStatus, number> = {
    submitted: 0,
    under_review: 0,
    accepted: 0,
    en_route: 0,
    rescued: 0,
    closed: 0,
    declined: 0,
  }

  let openCases = 0
  let resolvedCases = 0

  for (const report of input.reports) {
    if (report.urgencyLevel in byUrgency) byUrgency[report.urgencyLevel] += 1
    if (report.status in byStatus) byStatus[report.status] += 1
    if (OPEN_STATUSES.has(report.status)) openCases += 1
    if (RESOLVED_STATUSES.has(report.status)) resolvedCases += 1
  }

  // Defense-in-depth: aggregate strictly approved community items only.
  const approvedCommunity = input.communityItems.filter(
    (item) => item.moderationStatus === 'approved',
  )
  const byType: Record<CommunityPublicItemType, number> = {
    sighting: 0,
    winter_hazard: 0,
    feeding_station: 0,
    water_station: 0,
  }
  const hazardCounts = new Map<string, { area: string; hazardCount: number }>()

  for (const item of approvedCommunity) {
    if (item.itemType in byType) byType[item.itemType] += 1
    if (item.itemType === 'winter_hazard') {
      const key = item.neighbourhoodKey ?? normalizeArea(item.neighbourhood)
      const existing = hazardCounts.get(key)
      if (existing) {
        existing.hazardCount += 1
      } else {
        hazardCounts.set(key, { area: item.neighbourhood, hazardCount: 1 })
      }
    }
  }

  const recurringHazardAreas = Array.from(hazardCounts.values())
    .filter((entry) => entry.hazardCount >= 2)
    .sort((a, b) => b.hazardCount - a.hazardCount || a.area.localeCompare(b.area))

  // Resource shortages strictly from the authenticated shelter's own inventory.
  let shortageCount = 0
  const categoryMap = new Map<
    ShelterResourceCategory,
    { shortageItems: number; totalShortfall: number }
  >()

  for (const resource of input.resources) {
    const shortfall = Math.max(0, resource.target - resource.quantity)
    if (shortfall > 0) {
      shortageCount += 1
      const current = categoryMap.get(resource.category) ?? {
        shortageItems: 0,
        totalShortfall: 0,
      }
      current.shortageItems += 1
      current.totalShortfall += shortfall
      categoryMap.set(resource.category, current)
    }
  }

  const lowStockCategories = Array.from(categoryMap.entries())
    .map(([category, stats]) => ({
      category,
      shortageItems: stats.shortageItems,
      totalShortfall: stats.totalShortfall,
    }))
    .sort((a, b) => b.shortageItems - a.shortageItems || b.totalShortfall - a.totalShortfall)

  const totalReports = input.reports.length
  const totalApprovedItems = approvedCommunity.length

  const factors: Array<{ factor: string; detail: string; points: number }> = []
  let classification: AreaRiskClassification
  let score: number | null

  if (totalReports === 0 && totalApprovedItems === 0) {
    classification = 'insufficient_data'
    score = null
    factors.push({
      factor: 'No recorded data in window',
      detail: 'No rescue reports or approved community items matched the selected area and period.',
      points: 0,
    })
  } else {
    if (openCases > 0) {
      const pts = Math.min(35, openCases * 7)
      factors.push({
        factor: 'Open rescue cases',
        detail: `${openCases} active case${openCases === 1 ? '' : 's'} awaiting completion.`,
        points: pts,
      })
    }
    const highUrgencyCount = byUrgency.critical + byUrgency.high
    if (highUrgencyCount > 0) {
      const pts = Math.min(30, byUrgency.critical * 12 + byUrgency.high * 6)
      factors.push({
        factor: 'Critical or high urgency reports',
        detail: `${byUrgency.critical} critical and ${byUrgency.high} high urgency report${highUrgencyCount === 1 ? '' : 's'}.`,
        points: pts,
      })
    }
    if (recurringHazardAreas.length > 0) {
      const pts = Math.min(20, recurringHazardAreas.length * 10)
      factors.push({
        factor: 'Recurring winter hazards',
        detail: `${recurringHazardAreas.length} area${recurringHazardAreas.length === 1 ? '' : 's'} with 2 or more approved winter hazards.`,
        points: pts,
      })
    } else if (byType.winter_hazard > 0) {
      factors.push({
        factor: 'Approved winter hazards',
        detail: `${byType.winter_hazard} approved winter hazard report${byType.winter_hazard === 1 ? '' : 's'}.`,
        points: 5,
      })
    }
    if (shortageCount > 0) {
      const pts = Math.min(15, shortageCount * 5)
      factors.push({
        factor: 'Shelter resource shortages',
        detail: `${shortageCount} inventory item${shortageCount === 1 ? '' : 's'} below minimum target.`,
        points: pts,
      })
    }

    score = Math.min(
      100,
      factors.reduce((sum, item) => sum + item.points, 0),
    )
    classification =
      score >= 70 ? 'critical' : score >= 45 ? 'high' : score >= 20 ? 'moderate' : 'low'
  }

  const truncatedSources: Array<'reports' | 'community_items'> = []
  if (input.reportsTruncated) truncatedSources.push('reports')
  if (input.communityTruncated) truncatedSources.push('community_items')
  const isPartial = truncatedSources.length > 0

  const baseDisclaimer =
    'Rule-based operational prioritisation aid based on recorded reports, approved community items, and this shelter’s inventory. Not a statistically validated forecast or veterinary diagnosis.'
  const baseCoverageNote =
    'Includes reports indexed with date/area keys and approved community items within the selected window. Legacy reports written before these index attributes existed are not included until backfilled.'

  return {
    area: input.area,
    periodDays: input.periodDays,
    windowStart: input.windowStart,
    windowEnd: input.windowEnd,
    generatedAt: input.generatedAt,
    rescueDemand: {
      totalReports,
      byUrgency,
      byStatus,
      openCases,
      resolvedCases,
    },
    communityProtection: {
      totalApprovedItems,
      byType,
      recurringHazardAreas,
    },
    resourceNeeds: {
      totalItems: input.resources.length,
      shortageCount,
      healthyCount: Math.max(0, input.resources.length - shortageCount),
      lowStockCategories,
    },
    areaRiskSummary: {
      classification,
      score,
      methodology: 'explainable_heuristic',
      disclaimer: isPartial
        ? `${baseDisclaimer} Partial data: one or more queries hit the page cap; counts represent a lower bound.`
        : baseDisclaimer,
      factors,
    },
    dataCoverage: {
      reportsIndexedByDate: true,
      communityModerationScope: 'approved_only',
      isPartial,
      truncatedSources,
      note: isPartial
        ? `Partial results: query page cap reached for ${truncatedSources.join(', ')}. Narrow area or period for complete counts. ${baseCoverageNote}`
        : baseCoverageNote,
    },
  }
}

