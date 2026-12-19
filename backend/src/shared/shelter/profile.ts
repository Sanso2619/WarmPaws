import { randomBytes } from 'node:crypto'
import type {
  SelfRegisterShelterRequest,
  ShelterProfileResponse,
  ShelterRecord,
  ValidationIssue,
} from '../types/index.ts'

const MAX_BODY_BYTES = 4 * 1024
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
const PHONE_PATTERN = /^[+\d][\d\s()-]{6,23}$/
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

/** Generates a unique organisation code matching `^[A-Z0-9-]{4,24}$` (never client-supplied). */
export function generateSelfOrganisationCode(): string {
  const bytes = randomBytes(10)
  let suffix = ''
  for (let i = 0; i < 10; i++) {
    suffix += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length]
  }
  return `WP-${suffix}`
}

/**
 * Projects only safe own-profile fields for the authenticated shelter user.
 * Internal verification summaries, notes, and reviewer IDs are never returned.
 */
export function toShelterProfileView(record: ShelterRecord): ShelterProfileResponse {
  return {
    shelterId: record.shelterId,
    organisationCode: record.organisationCode,
    shelterName: record.shelterName,
    contactEmail: record.contactEmail,
    ...(record.contactPhone ? { contactPhone: record.contactPhone } : {}),
    primaryRegion: record.primaryRegion,
    verificationStatus: record.verificationStatus,
    createdAt: record.createdAt,
    ...(record.updatedAt ? { updatedAt: record.updatedAt } : {}),
  }
}

/**
 * Strictly validates self-service shelter registration payloads.
 * Client-supplied shelterId, organisationCode, ownerUserId, verificationStatus,
 * role, and group claims are intentionally ignored.
 */
export function parseSelfRegisterRequest(
  rawBody: string | undefined,
  isBase64Encoded: boolean,
):
  | { ok: true; value: SelfRegisterShelterRequest }
  | { ok: false; statusCode: 400 | 413; error: string; message: string; details?: ValidationIssue[] } {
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

  const data = parsed as Record<string, unknown>
  const issues: ValidationIssue[] = []

  const shelterName = typeof data.shelterName === 'string' ? data.shelterName.trim() : ''
  if (shelterName.length < 2 || shelterName.length > 120) {
    issues.push({
      field: 'shelterName',
      message: 'Shelter or organisation name must be between 2 and 120 characters.',
    })
  }

  const contactPhone = typeof data.contactPhone === 'string' ? data.contactPhone.trim() : ''
  if (!PHONE_PATTERN.test(contactPhone)) {
    issues.push({
      field: 'contactPhone',
      message: 'Enter a valid contact number (digits, spaces, +, -, or parentheses).',
    })
  }

  let contactEmail: string | undefined
  if (data.contactEmail !== undefined && data.contactEmail !== null) {
    if (typeof data.contactEmail !== 'string') {
      issues.push({ field: 'contactEmail', message: 'contactEmail must be a string.' })
    } else {
      const normalized = data.contactEmail.trim().toLowerCase()
      if (normalized.length > 0) {
        if (normalized.length > 160 || !EMAIL_PATTERN.test(normalized)) {
          issues.push({ field: 'contactEmail', message: 'Enter a valid work email address.' })
        } else {
          contactEmail = normalized
        }
      }
    }
  }

  let primaryRegion: string | undefined
  if (data.primaryRegion !== undefined && data.primaryRegion !== null) {
    if (typeof data.primaryRegion !== 'string') {
      issues.push({ field: 'primaryRegion', message: 'primaryRegion must be a string.' })
    } else {
      const trimmed = data.primaryRegion.trim()
      if (trimmed.length > 0) {
        if (trimmed.length < 2 || trimmed.length > 120) {
          issues.push({
            field: 'primaryRegion',
            message: 'Primary region must be between 2 and 120 characters.',
          })
        } else {
          primaryRegion = trimmed
        }
      }
    }
  }

  if (issues.length > 0) {
    return {
      ok: false,
      statusCode: 400,
      error: 'validation_failed',
      message: 'One or more registration fields are missing or invalid.',
      details: issues,
    }
  }

  return {
    ok: true,
    value: {
      shelterName,
      contactPhone,
      ...(contactEmail ? { contactEmail } : {}),
      ...(primaryRegion ? { primaryRegion } : {}),
    },
  }
}
