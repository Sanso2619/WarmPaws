import { isValidPendingImageKey } from '../photos/policy.ts'
import type {
  AnimalCondition,
  Coordinates,
  CreateReportRequest,
  Species,
  ValidationIssue,
} from '../types/index.ts'

const MAX_BODY_BYTES = 16 * 1024
const MAX_NEIGHBOURHOOD_LEN = 120
const MAX_LOCATION_LABEL_LEN = 200
const MAX_NOTES_LEN = 1000
const MAX_CONTACT_LEN = 120
const MAX_EMAIL_LEN = 160
const MAX_CONDITIONS = 10
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

const VALID_SPECIES = new Set<Species>([
  'dog',
  'cat',
  'cow',
  'bird',
  'wildlife',
  'other',
])

const VALID_CONDITIONS = new Set<AnimalCondition>([
  'moving_normally',
  'shivering',
  'lethargic',
  'wet_coat',
  'injured',
  'under_vehicle',
  'young_or_senior',
  'no_shelter',
  'dehydrated',
  'other',
])

// Only server-generated pending upload keys under `uploads/pending/` are permitted.

export type ParseReportResult =
  | { ok: true; value: CreateReportRequest }
  | {
      ok: false
      statusCode: 400 | 413
      error: 'invalid_json' | 'payload_too_large' | 'validation_failed'
      message: string
      details?: ValidationIssue[]
    }

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function validateCoordinates(
  raw: unknown,
  field: string,
  issues: ValidationIssue[],
): Coordinates | undefined {
  if (!isPlainObject(raw)) {
    issues.push({ field, message: `${field} must be an object with numeric lat and lng.` })
    return undefined
  }
  const { lat, lng } = raw
  if (typeof lat !== 'number' || !Number.isFinite(lat) || lat < -90 || lat > 90) {
    issues.push({ field: `${field}.lat`, message: 'Latitude must be a number between -90 and 90.' })
  }
  if (typeof lng !== 'number' || !Number.isFinite(lng) || lng < -180 || lng > 180) {
    issues.push({ field: `${field}.lng`, message: 'Longitude must be a number between -180 and 180.' })
  }
  if (
    typeof lat === 'number' &&
    Number.isFinite(lat) &&
    lat >= -90 &&
    lat <= 90 &&
    typeof lng === 'number' &&
    Number.isFinite(lng) &&
    lng >= -180 &&
    lng <= 180
  ) {
    return { lat, lng }
  }
  return undefined
}

function readTrimmedString(
  raw: unknown,
  field: string,
  maxLength: number,
  required: boolean,
  issues: ValidationIssue[],
): string {
  if (raw === undefined || raw === null) {
    if (required) {
      issues.push({ field, message: `${field} is required.` })
    }
    return ''
  }
  if (typeof raw !== 'string') {
    issues.push({ field, message: `${field} must be a string.` })
    return ''
  }
  const trimmed = raw.trim()
  if (required && trimmed.length === 0) {
    issues.push({ field, message: `${field} must not be empty.` })
    return ''
  }
  if (trimmed.length > maxLength) {
    issues.push({ field, message: `${field} must be at most ${maxLength} characters.` })
    return ''
  }
  return trimmed
}

function decodeRequestBody(rawBody: string | undefined, isBase64Encoded: boolean): {
  ok: true
  text: string
} | {
  ok: false
  statusCode: 400 | 413
  error: 'invalid_json' | 'payload_too_large'
  message: string
} {
  if (!rawBody || rawBody.trim().length === 0) {
    return {
      ok: false,
      statusCode: 400,
      error: 'invalid_json',
      message: 'Request body is required and must be valid JSON.',
    }
  }

  const rawBytes = Buffer.byteLength(rawBody, 'utf8')
  if (rawBytes > MAX_BODY_BYTES * 2) {
    return {
      ok: false,
      statusCode: 413,
      error: 'payload_too_large',
      message: `Request body must not exceed ${MAX_BODY_BYTES} bytes.`,
    }
  }

  const text = isBase64Encoded
    ? Buffer.from(rawBody, 'base64').toString('utf8')
    : rawBody

  if (Buffer.byteLength(text, 'utf8') > MAX_BODY_BYTES) {
    return {
      ok: false,
      statusCode: 413,
      error: 'payload_too_large',
      message: `Request body must not exceed ${MAX_BODY_BYTES} bytes.`,
    }
  }

  return { ok: true, text }
}

/**
 * Strictly parses and allow-lists incoming `POST /reports` payloads.
 * Client-supplied status, urgency, caseId, trackingToken, shelter assignment,
 * internalNotes, verification flags, and timestamps are intentionally ignored.
 */
export function parseAndValidateCreateReport(
  rawBody: string | undefined,
  isBase64Encoded: boolean = false,
): ParseReportResult {
  const decoded = decodeRequestBody(rawBody, isBase64Encoded)
  if (!decoded.ok) return decoded

  let parsed: unknown
  try {
    parsed = JSON.parse(decoded.text)
  } catch {
    return {
      ok: false,
      statusCode: 400,
      error: 'invalid_json',
      message: 'Request body must be valid JSON.',
    }
  }

  if (!isPlainObject(parsed)) {
    return {
      ok: false,
      statusCode: 400,
      error: 'invalid_json',
      message: 'Request body must be a JSON object.',
    }
  }

  const issues: ValidationIssue[] = []

  const neighbourhood = readTrimmedString(
    parsed.neighbourhood,
    'neighbourhood',
    MAX_NEIGHBOURHOOD_LEN,
    true,
    issues,
  )
  const locationLabel = readTrimmedString(
    parsed.locationLabel,
    'locationLabel',
    MAX_LOCATION_LABEL_LEN,
    true,
    issues,
  )
  const coordinates = validateCoordinates(parsed.coordinates, 'coordinates', issues)

  let reporterLocation: Coordinates | undefined
  if (parsed.reporterLocation !== undefined && parsed.reporterLocation !== null) {
    reporterLocation = validateCoordinates(parsed.reporterLocation, 'reporterLocation', issues)
  }

  let species: Species = 'other'
  if (typeof parsed.species !== 'string' || !VALID_SPECIES.has(parsed.species as Species)) {
    issues.push({
      field: 'species',
      message: `species must be one of: ${Array.from(VALID_SPECIES).join(', ')}.`,
    })
  } else {
    species = parsed.species as Species
  }

  let speciesConfirmedByHuman = false
  if (parsed.speciesConfirmedByHuman !== undefined) {
    if (typeof parsed.speciesConfirmedByHuman !== 'boolean') {
      issues.push({
        field: 'speciesConfirmedByHuman',
        message: 'speciesConfirmedByHuman must be a boolean.',
      })
    } else {
      speciesConfirmedByHuman = parsed.speciesConfirmedByHuman
    }
  }

  const conditions: AnimalCondition[] = []
  if (!Array.isArray(parsed.conditions) || parsed.conditions.length === 0) {
    issues.push({
      field: 'conditions',
      message: 'conditions must be a non-empty array of valid animal conditions.',
    })
  } else if (parsed.conditions.length > MAX_CONDITIONS) {
    issues.push({
      field: 'conditions',
      message: `conditions must contain at most ${MAX_CONDITIONS} items.`,
    })
  } else {
    const seen = new Set<AnimalCondition>()
    for (const item of parsed.conditions) {
      if (typeof item !== 'string' || !VALID_CONDITIONS.has(item as AnimalCondition)) {
        issues.push({
          field: 'conditions',
          message: `conditions contains an unsupported value.`,
        })
        break
      }
      const typed = item as AnimalCondition
      if (!seen.has(typed)) {
        seen.add(typed)
        conditions.push(typed)
      }
    }
  }

  const notes = readTrimmedString(parsed.notes, 'notes', MAX_NOTES_LEN, false, issues)

  let ambientTempC: number | undefined
  if (parsed.ambientTempC !== undefined && parsed.ambientTempC !== null) {
    if (
      typeof parsed.ambientTempC !== 'number' ||
      !Number.isFinite(parsed.ambientTempC) ||
      parsed.ambientTempC < -40 ||
      parsed.ambientTempC > 60
    ) {
      issues.push({
        field: 'ambientTempC',
        message: 'ambientTempC must be a finite number between -40 and 60.',
      })
    } else {
      ambientTempC = parsed.ambientTempC
    }
  }

  let windKph: number | undefined
  if (parsed.windKph !== undefined && parsed.windKph !== null) {
    if (
      typeof parsed.windKph !== 'number' ||
      !Number.isFinite(parsed.windKph) ||
      parsed.windKph < 0 ||
      parsed.windKph > 150
    ) {
      issues.push({
        field: 'windKph',
        message: 'windKph must be a finite number between 0 and 150.',
      })
    } else {
      windKph = parsed.windKph
    }
  }

  let imageKey: string | undefined
  if (parsed.imageKey !== undefined && parsed.imageKey !== null && parsed.imageKey !== '') {
    if (typeof parsed.imageKey !== 'string') {
      issues.push({ field: 'imageKey', message: 'imageKey must be a string.' })
    } else {
      const candidate = parsed.imageKey.trim()
      if (candidate.includes('..') || !isValidPendingImageKey(candidate)) {
        issues.push({
          field: 'imageKey',
          message: 'imageKey must reference a valid server-issued pending photo upload.',
        })
      } else {
        imageKey = candidate
      }
    }
  }

  const contactRaw = readTrimmedString(
    parsed.reporterContact,
    'reporterContact',
    MAX_CONTACT_LEN,
    false,
    issues,
  )
  const reporterContact = contactRaw.length > 0 ? contactRaw : undefined

  let reporterEmail: string | undefined
  if (parsed.reporterEmail !== undefined && parsed.reporterEmail !== null && parsed.reporterEmail !== '') {
    if (typeof parsed.reporterEmail !== 'string') {
      issues.push({ field: 'reporterEmail', message: 'reporterEmail must be a string.' })
    } else {
      const normalized = parsed.reporterEmail.trim().toLowerCase()
      if (normalized.length > MAX_EMAIL_LEN || !EMAIL_PATTERN.test(normalized)) {
        issues.push({
          field: 'reporterEmail',
          message: 'reporterEmail must be a valid email address.',
        })
      } else {
        reporterEmail = normalized
      }
    }
  }

  let emailUpdatesOptIn = false
  if (parsed.emailUpdatesOptIn !== undefined) {
    if (typeof parsed.emailUpdatesOptIn !== 'boolean') {
      issues.push({
        field: 'emailUpdatesOptIn',
        message: 'emailUpdatesOptIn must be a boolean.',
      })
    } else {
      emailUpdatesOptIn = parsed.emailUpdatesOptIn
    }
  }
  if (emailUpdatesOptIn && !reporterEmail) {
    issues.push({
      field: 'reporterEmail',
      message: 'reporterEmail is required when emailUpdatesOptIn is true.',
    })
  }

  if (issues.length > 0 || !coordinates) {
    return {
      ok: false,
      statusCode: 400,
      error: 'validation_failed',
      message: 'One or more report fields are missing or invalid.',
      details: issues,
    }
  }

  return {
    ok: true,
    value: {
      neighbourhood,
      locationLabel,
      coordinates,
      reporterLocation,
      species,
      speciesConfirmedByHuman,
      conditions,
      notes,
      ambientTempC,
      windKph,
      imageKey,
      reporterContact,
      ...(reporterEmail ? { reporterEmail } : {}),
      emailUpdatesOptIn,
    },
  }
}
