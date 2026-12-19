import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'

// Unambiguous 32-character alphabet (no 0/O/1/I) for readable case references.
const CASE_ID_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const CASE_ID_LENGTH = 10
const CASE_ID_PATTERN = /^WP-[A-HJ-NP-Z2-9]{10}$/
const SHA256_HEX_PATTERN = /^[0-9a-f]{64}$/i

/**
 * Generates an unpredictable, human-readable case reference like `WP-9F4K2M7Q8A`.
 * Uses 50 bits of CSPRNG entropy (never sequential counters).
 * Tracking access must still require the separate `trackingToken` secret.
 */
export function generateCaseId(): string {
  const bytes = randomBytes(CASE_ID_LENGTH)
  let suffix = ''
  for (let i = 0; i < CASE_ID_LENGTH; i++) {
    suffix += CASE_ID_ALPHABET[bytes[i] % CASE_ID_ALPHABET.length]
  }
  return `WP-${suffix}`
}

export function isValidCaseId(caseId: string): boolean {
  return CASE_ID_PATTERN.test(caseId)
}

/**
 * Generates a separate 256-bit secret token returned once to the reporter.
 * Only its SHA-256 hash is persisted in DynamoDB.
 */
export function generateTrackingToken(): string {
  return randomBytes(32).toString('base64url')
}

export function hashTrackingToken(trackingToken: string): string {
  return createHash('sha256').update(trackingToken, 'utf8').digest('hex')
}

/**
 * Constant-time verification comparing the SHA-256 hash of a supplied token
 * against the stored SHA-256 hex digest.
 */
export function verifyTrackingToken(suppliedToken: string, storedHashHex: string): boolean {
  if (!suppliedToken || typeof storedHashHex !== 'string' || !SHA256_HEX_PATTERN.test(storedHashHex)) {
    return false
  }
  const suppliedHash = Buffer.from(hashTrackingToken(suppliedToken), 'hex')
  const storedHash = Buffer.from(storedHashHex, 'hex')
  if (suppliedHash.length !== storedHash.length) return false
  return timingSafeEqual(suppliedHash, storedHash)
}
