import { randomBytes } from 'node:crypto'
import type {
  CreateShelterResourceRequest,
  ShelterResourceCategory,
  UpdateShelterResourceRequest,
  ValidationIssue,
} from '../types/index.ts'

export const MAX_RESOURCE_QUANTITY = 1_000_000
const MAX_BODY_BYTES = 4 * 1024
const RESOURCE_ID_PATTERN = /^res-[0-9a-f]{16}$/
const UNIT_PATTERN = /^[A-Za-z][A-Za-z0-9 _/-]{0,31}$/

const VALID_CATEGORIES = new Set<ShelterResourceCategory>([
  'warmth',
  'nutrition',
  'operations',
])

export function generateResourceId(): string {
  return `res-${randomBytes(8).toString('hex')}`
}

export function isValidResourceId(resourceId: string): boolean {
  return RESOURCE_ID_PATTERN.test(resourceId)
}

function parseJsonObject(
  rawBody: string | undefined,
  isBase64Encoded: boolean,
):
  | { ok: true; value: Record<string, unknown> }
  | { ok: false; statusCode: 400 | 413; error: string; message: string } {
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

function readIntegerInRange(
  raw: unknown,
  field: string,
  min: number,
  max: number,
  issues: ValidationIssue[],
): number | undefined {
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < min || raw > max) {
    issues.push({
      field,
      message: `${field} must be an integer between ${min} and ${max}.`,
    })
    return undefined
  }
  return raw
}

export function parseCreateResourceRequest(
  rawBody: string | undefined,
  isBase64Encoded: boolean,
):
  | { ok: true; value: CreateShelterResourceRequest }
  | { ok: false; statusCode: 400 | 413; error: string; message: string; details?: ValidationIssue[] } {
  const json = parseJsonObject(rawBody, isBase64Encoded)
  if (!json.ok) return json

  const issues: ValidationIssue[] = []
  const data = json.value

  const label = typeof data.label === 'string' ? data.label.trim() : ''
  if (label.length < 2 || label.length > 100) {
    issues.push({ field: 'label', message: 'label must be a string between 2 and 100 characters.' })
  }

  const category = data.category
  if (typeof category !== 'string' || !VALID_CATEGORIES.has(category as ShelterResourceCategory)) {
    issues.push({
      field: 'category',
      message: 'category must be one of: warmth, nutrition, operations.',
    })
  }

  const quantity = readIntegerInRange(data.quantity, 'quantity', 0, MAX_RESOURCE_QUANTITY, issues)
  const target = readIntegerInRange(data.target, 'target', 0, MAX_RESOURCE_QUANTITY, issues)

  const unit = typeof data.unit === 'string' ? data.unit.trim() : ''
  if (!UNIT_PATTERN.test(unit)) {
    issues.push({
      field: 'unit',
      message: 'unit must be 1–32 characters starting with a letter.',
    })
  }

  let note: string | undefined
  if (data.note !== undefined && data.note !== null) {
    if (typeof data.note !== 'string') {
      issues.push({ field: 'note', message: 'note must be a string.' })
    } else {
      const trimmed = data.note.trim()
      if (trimmed.length > 300) {
        issues.push({ field: 'note', message: 'note must be at most 300 characters.' })
      } else if (trimmed.length > 0) {
        note = trimmed
      }
    }
  }

  if (
    issues.length > 0 ||
    quantity === undefined ||
    target === undefined ||
    !VALID_CATEGORIES.has(category as ShelterResourceCategory)
  ) {
    return {
      ok: false,
      statusCode: 400,
      error: 'validation_failed',
      message: 'One or more resource fields are missing or invalid.',
      details: issues,
    }
  }

  return {
    ok: true,
    value: {
      label,
      category: category as ShelterResourceCategory,
      quantity,
      target,
      unit,
      ...(note ? { note } : {}),
    },
  }
}

export function parseUpdateResourceRequest(
  rawBody: string | undefined,
  isBase64Encoded: boolean,
):
  | { ok: true; value: UpdateShelterResourceRequest }
  | { ok: false; statusCode: 400 | 413; error: string; message: string; details?: ValidationIssue[] } {
  const json = parseJsonObject(rawBody, isBase64Encoded)
  if (!json.ok) return json

  const issues: ValidationIssue[] = []
  const data = json.value
  const update: UpdateShelterResourceRequest = {}
  let hasField = false

  if (data.label !== undefined) {
    const label = typeof data.label === 'string' ? data.label.trim() : ''
    if (label.length < 2 || label.length > 100) {
      issues.push({ field: 'label', message: 'label must be between 2 and 100 characters.' })
    } else {
      update.label = label
      hasField = true
    }
  }

  if (data.category !== undefined) {
    if (typeof data.category !== 'string' || !VALID_CATEGORIES.has(data.category as ShelterResourceCategory)) {
      issues.push({
        field: 'category',
        message: 'category must be one of: warmth, nutrition, operations.',
      })
    } else {
      update.category = data.category as ShelterResourceCategory
      hasField = true
    }
  }

  if (data.quantity !== undefined && data.quantityDelta !== undefined) {
    issues.push({
      field: 'quantityDelta',
      message: 'Provide either quantity or quantityDelta, not both.',
    })
  } else if (data.quantity !== undefined) {
    const quantity = readIntegerInRange(data.quantity, 'quantity', 0, MAX_RESOURCE_QUANTITY, issues)
    if (quantity !== undefined) {
      update.quantity = quantity
      hasField = true
    }
  } else if (data.quantityDelta !== undefined) {
    const delta = readIntegerInRange(
      data.quantityDelta,
      'quantityDelta',
      -MAX_RESOURCE_QUANTITY,
      MAX_RESOURCE_QUANTITY,
      issues,
    )
    if (delta !== undefined) {
      update.quantityDelta = delta
      hasField = true
    }
  }

  if (data.target !== undefined) {
    const target = readIntegerInRange(data.target, 'target', 0, MAX_RESOURCE_QUANTITY, issues)
    if (target !== undefined) {
      update.target = target
      hasField = true
    }
  }

  if (data.unit !== undefined) {
    const unit = typeof data.unit === 'string' ? data.unit.trim() : ''
    if (!UNIT_PATTERN.test(unit)) {
      issues.push({ field: 'unit', message: 'unit must be 1–32 characters starting with a letter.' })
    } else {
      update.unit = unit
      hasField = true
    }
  }

  if (data.note !== undefined) {
    if (data.note === null) {
      update.note = null
      hasField = true
    } else if (typeof data.note !== 'string') {
      issues.push({ field: 'note', message: 'note must be a string or null.' })
    } else {
      const trimmed = data.note.trim()
      if (trimmed.length > 300) {
        issues.push({ field: 'note', message: 'note must be at most 300 characters.' })
      } else {
        update.note = trimmed.length === 0 ? null : trimmed
        hasField = true
      }
    }
  }

  if (data.expectedVersion !== undefined) {
    const expectedVersion = readIntegerInRange(
      data.expectedVersion,
      'expectedVersion',
      1,
      Number.MAX_SAFE_INTEGER,
      issues,
    )
    if (expectedVersion !== undefined) {
      update.expectedVersion = expectedVersion
    }
  }

  if (!hasField && issues.length === 0) {
    issues.push({
      field: 'body',
      message: 'Provide at least one updatable field.',
    })
  }

  if (issues.length > 0) {
    return {
      ok: false,
      statusCode: 400,
      error: 'validation_failed',
      message: 'One or more resource fields are invalid.',
      details: issues,
    }
  }

  return { ok: true, value: update }
}
