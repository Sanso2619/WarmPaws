import { randomBytes } from 'node:crypto'
import type {
  CreateShelterRequest,
  InviteShelterUserRequest,
  ShelterVerificationDecision,
  ShelterVerificationDecisionRequest,
  ShelterVerificationStatus,
  ValidationIssue,
} from '../types/index.ts'

const MAX_BODY_BYTES = 8 * 1024
const SHELTER_ID_PATTERN = /^shl-[0-9a-f]{16}$/
const ORG_CODE_PATTERN = /^[A-Z0-9-]{4,24}$/
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
const PHONE_PATTERN = /^[+\d][\d\s()-]{6,23}$/

export const VALID_VERIFICATION_STATUSES = new Set<ShelterVerificationStatus>([
  'pending',
  'verified',
  'suspended',
])

export function generateShelterId(): string {
  return `shl-${randomBytes(8).toString('hex')}`
}

export function isValidShelterId(shelterId: string): boolean {
  return SHELTER_ID_PATTERN.test(shelterId)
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

/**
 * Strictly validates platform-owner shelter creation payloads.
 * Client-supplied shelterId, verificationStatus, role, groups, and ownerUserId
 * are intentionally ignored.
 */
export function parseCreateShelterRequest(
  rawBody: string | undefined,
  isBase64Encoded: boolean,
):
  | { ok: true; value: CreateShelterRequest }
  | { ok: false; statusCode: 400 | 413; error: string; message: string; details?: ValidationIssue[] } {
  const json = parseJsonObject(rawBody, isBase64Encoded)
  if (!json.ok) return json

  const issues: ValidationIssue[] = []
  const data = json.value

  const shelterName = typeof data.shelterName === 'string' ? data.shelterName.trim() : ''
  if (shelterName.length < 2 || shelterName.length > 120) {
    issues.push({
      field: 'shelterName',
      message: 'shelterName must be between 2 and 120 characters.',
    })
  }

  const organisationCode =
    typeof data.organisationCode === 'string' ? data.organisationCode.trim().toUpperCase() : ''
  if (!ORG_CODE_PATTERN.test(organisationCode)) {
    issues.push({
      field: 'organisationCode',
      message: 'organisationCode must be 4–24 uppercase letters, numbers, or hyphens.',
    })
  }

  const contactEmail =
    typeof data.contactEmail === 'string' ? data.contactEmail.trim().toLowerCase() : ''
  if (contactEmail.length > 160 || !EMAIL_PATTERN.test(contactEmail)) {
    issues.push({ field: 'contactEmail', message: 'contactEmail must be a valid email address.' })
  }

  let contactPhone: string | undefined
  if (data.contactPhone !== undefined && data.contactPhone !== null) {
    if (typeof data.contactPhone !== 'string') {
      issues.push({ field: 'contactPhone', message: 'contactPhone must be a string.' })
    } else {
      const trimmed = data.contactPhone.trim()
      if (trimmed.length > 0) {
        if (!PHONE_PATTERN.test(trimmed)) {
          issues.push({ field: 'contactPhone', message: 'contactPhone format is invalid.' })
        } else {
          contactPhone = trimmed
        }
      }
    }
  }

  const primaryRegion = typeof data.primaryRegion === 'string' ? data.primaryRegion.trim() : ''
  if (primaryRegion.length < 2 || primaryRegion.length > 120) {
    issues.push({
      field: 'primaryRegion',
      message: 'primaryRegion must be between 2 and 120 characters.',
    })
  }

  const verificationSummary =
    typeof data.verificationSummary === 'string' ? data.verificationSummary.trim() : ''
  if (verificationSummary.length < 10 || verificationSummary.length > 1000) {
    issues.push({
      field: 'verificationSummary',
      message: 'verificationSummary must be between 10 and 1000 characters.',
    })
  }

  if (issues.length > 0) {
    return {
      ok: false,
      statusCode: 400,
      error: 'validation_failed',
      message: 'One or more shelter onboarding fields are missing or invalid.',
      details: issues,
    }
  }

  return {
    ok: true,
    value: {
      shelterName,
      organisationCode,
      contactEmail,
      ...(contactPhone ? { contactPhone } : {}),
      primaryRegion,
      verificationSummary,
    },
  }
}

export function parseInviteShelterUserRequest(
  rawBody: string | undefined,
  isBase64Encoded: boolean,
):
  | { ok: true; value: InviteShelterUserRequest }
  | { ok: false; statusCode: 400 | 413; error: string; message: string; details?: ValidationIssue[] } {
  const json = parseJsonObject(rawBody, isBase64Encoded)
  if (!json.ok) return json

  const email = typeof json.value.email === 'string' ? json.value.email.trim().toLowerCase() : ''
  if (email.length > 160 || !EMAIL_PATTERN.test(email)) {
    return {
      ok: false,
      statusCode: 400,
      error: 'validation_failed',
      message: 'A valid email address is required.',
      details: [{ field: 'email', message: 'email must be a valid email address.' }],
    }
  }

  return { ok: true, value: { email } }
}

export function parseVerificationDecisionRequest(
  rawBody: string | undefined,
  isBase64Encoded: boolean,
):
  | { ok: true; value: ShelterVerificationDecisionRequest }
  | { ok: false; statusCode: 400 | 413; error: string; message: string; details?: ValidationIssue[] } {
  const json = parseJsonObject(rawBody, isBase64Encoded)
  if (!json.ok) return json

  const issues: ValidationIssue[] = []
  const decision = json.value.decision
  if (decision !== 'approve' && decision !== 'reject') {
    issues.push({ field: 'decision', message: 'decision must be either approve or reject.' })
  }

  let note: string | undefined
  if (json.value.note !== undefined && json.value.note !== null) {
    if (typeof json.value.note !== 'string') {
      issues.push({ field: 'note', message: 'note must be a string.' })
    } else {
      const trimmed = json.value.note.trim()
      if (trimmed.length > 500) {
        issues.push({ field: 'note', message: 'note must be at most 500 characters.' })
      } else if (trimmed.length > 0) {
        note = trimmed
      }
    }
  }

  if (issues.length > 0) {
    return {
      ok: false,
      statusCode: 400,
      error: 'validation_failed',
      message: 'One or more verification decision fields are invalid.',
      details: issues,
    }
  }

  return {
    ok: true,
    value: {
      decision: decision as ShelterVerificationDecision,
      ...(note ? { note } : {}),
    },
  }
}

export function parseListSheltersQuery(
  queryParams: Record<string, string | undefined> | undefined,
):
  | { ok: true; value: { status: ShelterVerificationStatus; limit: number } }
  | { ok: false; message: string; details: ValidationIssue[] } {
  const issues: ValidationIssue[] = []
  const rawStatus = queryParams?.status?.trim().toLowerCase() ?? 'pending'
  let status: ShelterVerificationStatus = 'pending'
  if (!VALID_VERIFICATION_STATUSES.has(rawStatus as ShelterVerificationStatus)) {
    issues.push({
      field: 'status',
      message: 'status must be one of: pending, verified, suspended.',
    })
  } else {
    status = rawStatus as ShelterVerificationStatus
  }

  let limit = 20
  const rawLimit = queryParams?.limit?.trim()
  if (rawLimit) {
    const parsed = Number(rawLimit)
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 50) {
      issues.push({ field: 'limit', message: 'limit must be an integer between 1 and 50.' })
    } else {
      limit = parsed
    }
  }

  if (issues.length > 0) {
    return { ok: false, message: 'Invalid query parameters.', details: issues }
  }
  return { ok: true, value: { status, limit } }
}
