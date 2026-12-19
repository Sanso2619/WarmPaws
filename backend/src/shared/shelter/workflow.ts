import type {
  ReportStatus,
  ShelterDecision,
  ShelterDecisionRequest,
  ShelterStatusUpdateRequest,
  UrgencyLevel,
  ValidationIssue,
} from '../types/index.ts'

export const VALID_REPORT_STATUSES = new Set<ReportStatus>([
  'submitted',
  'under_review',
  'accepted',
  'en_route',
  'rescued',
  'closed',
  'declined',
])

export const INCOMING_QUEUE_STATUSES = new Set<ReportStatus>(['submitted', 'under_review'])
export const OWNED_QUEUE_STATUSES = new Set<ReportStatus>([
  'accepted',
  'en_route',
  'rescued',
  'closed',
  'declined',
])

export const VALID_URGENCY_LEVELS = new Set<UrgencyLevel>([
  'critical',
  'high',
  'moderate',
  'low',
])

/**
 * Valid status transitions for `PATCH /shelter/cases/{caseId}/status`.
 * Reuses existing domain `ReportStatus` values (`en_route` represents active
 * responder dispatch). Acceptance/decline must go through `/decision`.
 */
export const ALLOWED_STATUS_TRANSITIONS: Record<ReportStatus, readonly ReportStatus[]> = {
  submitted: [],
  under_review: [],
  accepted: ['en_route', 'rescued', 'closed'],
  en_route: ['rescued', 'closed'],
  rescued: ['closed'],
  closed: [],
  declined: [],
}

export function isAllowedStatusTransition(from: ReportStatus, to: ReportStatus): boolean {
  return ALLOWED_STATUS_TRANSITIONS[from]?.includes(to) ?? false
}

export const DEFAULT_LIST_LIMIT = 20
export const MAX_LIST_LIMIT = 50
const MAX_BODY_BYTES = 8 * 1024

export interface ListCasesQuery {
  scope: 'incoming' | 'mine'
  status?: ReportStatus
  urgency?: UrgencyLevel
  limit: number
  exclusiveStartKey?: Record<string, unknown>
}

export function encodePaginationCursor(key: Record<string, unknown>): string {
  return Buffer.from(JSON.stringify(key), 'utf8').toString('base64url')
}

function decodePaginationCursor(
  raw: string,
  expected: { scope: 'incoming' | 'mine'; status: ReportStatus | undefined; shelterId: string },
): Record<string, unknown> | null {
  if (raw.length === 0 || raw.length > 512) return null
  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as unknown
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null
    const key = parsed as Record<string, unknown>

    if (expected.scope === 'incoming') {
      // Incoming cursor must stay locked to the queried unassigned status partition.
      if (typeof key.caseId !== 'string' || typeof key.status !== 'string' || typeof key.urgencyKey !== 'string') {
        return null
      }
      if (key.status !== (expected.status ?? 'submitted')) return null
      return { caseId: key.caseId, status: key.status, urgencyKey: key.urgencyKey }
    }

    // Owned-case cursor must stay locked to the authenticated shelterId partition.
    if (
      typeof key.caseId !== 'string' ||
      typeof key.assignedShelterId !== 'string' ||
      typeof key.updatedAt !== 'string'
    ) {
      return null
    }
    if (key.assignedShelterId !== expected.shelterId) return null
    return {
      caseId: key.caseId,
      assignedShelterId: key.assignedShelterId,
      updatedAt: key.updatedAt,
    }
  } catch {
    return null
  }
}

export function parseListCasesQuery(
  queryParams: Record<string, string | undefined> | undefined,
  shelterId: string,
): { ok: true; value: ListCasesQuery } | { ok: false; message: string; details?: ValidationIssue[] } {
  const issues: ValidationIssue[] = []
  const rawScope = queryParams?.scope?.trim().toLowerCase()
  const rawStatus = queryParams?.status?.trim().toLowerCase()
  const rawUrgency = queryParams?.urgency?.trim().toLowerCase()
  const rawLimit = queryParams?.limit?.trim()
  const rawCursor = queryParams?.cursor?.trim()

  let status: ReportStatus | undefined
  if (rawStatus) {
    if (!VALID_REPORT_STATUSES.has(rawStatus as ReportStatus)) {
      issues.push({
        field: 'status',
        message: 'status must be a valid report status.',
      })
    } else {
      status = rawStatus as ReportStatus
    }
  }

  let scope: 'incoming' | 'mine'
  if (rawScope === 'incoming' || rawScope === 'mine') {
    scope = rawScope
  } else if (!rawScope) {
    scope = status && OWNED_QUEUE_STATUSES.has(status) ? 'mine' : 'incoming'
  } else {
    issues.push({ field: 'scope', message: 'scope must be either incoming or mine.' })
    scope = 'incoming'
  }

  if (scope === 'incoming' && status && !INCOMING_QUEUE_STATUSES.has(status)) {
    issues.push({
      field: 'status',
      message: 'incoming scope only supports submitted or under_review status filters.',
    })
  }
  if (scope === 'mine' && status && !OWNED_QUEUE_STATUSES.has(status)) {
    issues.push({
      field: 'status',
      message: 'mine scope only supports accepted, en_route, rescued, closed, or declined statuses.',
    })
  }

  let urgency: UrgencyLevel | undefined
  if (rawUrgency) {
    if (!VALID_URGENCY_LEVELS.has(rawUrgency as UrgencyLevel)) {
      issues.push({
        field: 'urgency',
        message: 'urgency must be one of: critical, high, moderate, low.',
      })
    } else {
      urgency = rawUrgency as UrgencyLevel
    }
  }

  let limit = DEFAULT_LIST_LIMIT
  if (rawLimit) {
    const parsedLimit = Number(rawLimit)
    if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > MAX_LIST_LIMIT) {
      issues.push({
        field: 'limit',
        message: `limit must be an integer between 1 and ${MAX_LIST_LIMIT}.`,
      })
    } else {
      limit = parsedLimit
    }
  }

  let exclusiveStartKey: Record<string, unknown> | undefined
  if (rawCursor && issues.length === 0) {
    const decoded = decodePaginationCursor(rawCursor, { scope, status, shelterId })
    if (!decoded) {
      issues.push({ field: 'cursor', message: 'Invalid pagination cursor.' })
    } else {
      exclusiveStartKey = decoded
    }
  }

  if (issues.length > 0) {
    return {
      ok: false,
      message: 'Invalid query parameters.',
      details: issues,
    }
  }

  return {
    ok: true,
    value: {
      scope,
      status: scope === 'incoming' ? (status ?? 'submitted') : status,
      urgency,
      limit,
      exclusiveStartKey,
    },
  }
}

function parseJsonObject(
  rawBody: string | undefined,
  isBase64Encoded: boolean,
): { ok: true; value: Record<string, unknown> } | { ok: false; statusCode: 400 | 413; error: string; message: string } {
  if (!rawBody || rawBody.trim().length === 0) {
    return {
      ok: false,
      statusCode: 400,
      error: 'invalid_json',
      message: 'Request body is required and must be valid JSON.',
    }
  }

  if (Buffer.byteLength(rawBody, 'utf8') > MAX_BODY_BYTES * 2) {
    return {
      ok: false,
      statusCode: 413,
      error: 'payload_too_large',
      message: `Request body must not exceed ${MAX_BODY_BYTES} bytes.`,
    }
  }

  const text = isBase64Encoded ? Buffer.from(rawBody, 'base64').toString('utf8') : rawBody
  if (Buffer.byteLength(text, 'utf8') > MAX_BODY_BYTES) {
    return {
      ok: false,
      statusCode: 413,
      error: 'payload_too_large',
      message: `Request body must not exceed ${MAX_BODY_BYTES} bytes.`,
    }
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return {
      ok: false,
      statusCode: 400,
      error: 'invalid_json',
      message: 'Request body must be valid JSON.',
    }
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return {
      ok: false,
      statusCode: 400,
      error: 'invalid_json',
      message: 'Request body must be a JSON object.',
    }
  }

  return { ok: true, value: parsed as Record<string, unknown> }
}

function readOptionalText(
  raw: unknown,
  field: string,
  maxLength: number,
  issues: ValidationIssue[],
): string | undefined {
  if (raw === undefined || raw === null) return undefined
  if (typeof raw !== 'string') {
    issues.push({ field, message: `${field} must be a string.` })
    return undefined
  }
  const trimmed = raw.trim()
  if (trimmed.length === 0) return undefined
  if (trimmed.length > maxLength) {
    issues.push({ field, message: `${field} must be at most ${maxLength} characters.` })
    return undefined
  }
  return trimmed
}

export function parseDecisionRequest(
  rawBody: string | undefined,
  isBase64Encoded: boolean,
):
  | { ok: true; value: ShelterDecisionRequest }
  | { ok: false; statusCode: 400 | 413; error: string; message: string; details?: ValidationIssue[] } {
  const json = parseJsonObject(rawBody, isBase64Encoded)
  if (!json.ok) return json

  const issues: ValidationIssue[] = []
  const rawDecision = json.value.decision
  if (rawDecision !== 'accept' && rawDecision !== 'decline') {
    issues.push({ field: 'decision', message: 'decision must be either accept or decline.' })
  }
  const reason = readOptionalText(json.value.reason, 'reason', 500, issues)

  if (issues.length > 0) {
    return {
      ok: false,
      statusCode: 400,
      error: 'validation_failed',
      message: 'One or more decision fields are invalid.',
      details: issues,
    }
  }

  return {
    ok: true,
    value: {
      decision: rawDecision as ShelterDecision,
      ...(reason ? { reason } : {}),
    },
  }
}

export function parseStatusUpdateRequest(
  rawBody: string | undefined,
  isBase64Encoded: boolean,
):
  | { ok: true; value: ShelterStatusUpdateRequest }
  | { ok: false; statusCode: 400 | 413; error: string; message: string; details?: ValidationIssue[] } {
  const json = parseJsonObject(rawBody, isBase64Encoded)
  if (!json.ok) return json

  const issues: ValidationIssue[] = []
  const rawStatus = json.value.status
  if (typeof rawStatus !== 'string' || !VALID_REPORT_STATUSES.has(rawStatus as ReportStatus)) {
    issues.push({ field: 'status', message: 'status must be a valid report status.' })
  }

  let expectedCurrentStatus: ReportStatus | undefined
  if (json.value.expectedCurrentStatus !== undefined && json.value.expectedCurrentStatus !== null) {
    const rawExpected = json.value.expectedCurrentStatus
    if (typeof rawExpected !== 'string' || !VALID_REPORT_STATUSES.has(rawExpected as ReportStatus)) {
      issues.push({
        field: 'expectedCurrentStatus',
        message: 'expectedCurrentStatus must be a valid report status.',
      })
    } else {
      expectedCurrentStatus = rawExpected as ReportStatus
    }
  }

  const publicNote = readOptionalText(json.value.publicNote, 'publicNote', 300, issues)
  const internalNote = readOptionalText(json.value.internalNote, 'internalNote', 500, issues)
  const outcomeSummary = readOptionalText(json.value.outcomeSummary, 'outcomeSummary', 500, issues)
  const assignedResponderName = readOptionalText(
    json.value.assignedResponderName,
    'assignedResponderName',
    100,
    issues,
  )

  if (issues.length > 0) {
    return {
      ok: false,
      statusCode: 400,
      error: 'validation_failed',
      message: 'One or more status update fields are invalid.',
      details: issues,
    }
  }

  return {
    ok: true,
    value: {
      status: rawStatus as ReportStatus,
      ...(expectedCurrentStatus ? { expectedCurrentStatus } : {}),
      ...(publicNote ? { publicNote } : {}),
      ...(internalNote ? { internalNote } : {}),
      ...(outcomeSummary ? { outcomeSummary } : {}),
      ...(assignedResponderName ? { assignedResponderName } : {}),
    },
  }
}
