import { createHash, randomBytes } from 'node:crypto'

// Unambiguous 32-character alphabet (no 0/O/1/I) for readable case references.
const CASE_ID_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const CASE_ID_LENGTH = 10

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
