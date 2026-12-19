// Pure TypeScript helpers for decoding Cognito JWT claims (for UI gating only)
// and mapping Cognito error codes to human-friendly messages.
//
// Security note:
// Client-side JWT inspection NEVER grants authorization. API Gateway JWT
// verification + Lambda group checks + DynamoDB SheltersTable verification
// remain the authoritative security boundary.

export const VERIFIED_SHELTERS_GROUP = 'verified_shelters'

export interface DecodedTokenClaims {
  sub?: string
  email?: string
  emailVerified?: boolean
  requestedOrg?: string
  phoneNumber?: string
  groups: string[]
  exp?: number
}

function base64UrlDecode(segment: string): string {
  const padded = segment.replace(/-/g, '+').replace(/_/g, '/')
  const padLen = (4 - (padded.length % 4)) % 4
  const normalized = padded + '='.repeat(padLen)
  const binary = atob(normalized)
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0))
  return new TextDecoder().decode(bytes)
}

export function parseCognitoGroups(rawGroups: unknown): string[] {
  if (Array.isArray(rawGroups)) {
    return rawGroups.filter((g): g is string => typeof g === 'string').map((g) => g.trim())
  }
  if (typeof rawGroups !== 'string') return []
  const trimmed = rawGroups.trim()
  if (!trimmed) return []
  if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
    const inner = trimmed.slice(1, -1).trim()
    if (!inner) return []
    return inner.split(/[\s,]+/).map((g) => g.trim().replace(/^["']|["']$/g, ''))
  }
  return trimmed.split(/[\s,]+/).map((g) => g.trim())
}

export function decodeJwtClaims(token: string): DecodedTokenClaims | null {
  const parts = token.split('.')
  if (parts.length !== 3) return null
  try {
    const parsed = JSON.parse(base64UrlDecode(parts[1])) as unknown
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null
    const claims = parsed as Record<string, unknown>
    return {
      ...(typeof claims.sub === 'string' ? { sub: claims.sub } : {}),
      ...(typeof claims.email === 'string' ? { email: claims.email } : {}),
      ...(typeof claims.email_verified === 'boolean'
        ? { emailVerified: claims.email_verified }
        : claims.email_verified === 'true'
          ? { emailVerified: true }
          : claims.email_verified === 'false'
            ? { emailVerified: false }
            : {}),
      ...(typeof claims['custom:requestedOrg'] === 'string'
        ? { requestedOrg: claims['custom:requestedOrg'] }
        : {}),
      ...(typeof claims.phone_number === 'string' ? { phoneNumber: claims.phone_number } : {}),
      groups: parseCognitoGroups(claims['cognito:groups']),
      ...(typeof claims.exp === 'number' && Number.isFinite(claims.exp) ? { exp: claims.exp } : {}),
    }
  } catch {
    return null
  }
}

export function hasVerifiedShelterAccess(accessToken: string): boolean {
  const claims = decodeJwtClaims(accessToken)
  if (!claims) return false
  return claims.groups.includes(VERIFIED_SHELTERS_GROUP)
}

export function isTokenExpired(token: string, nowMs = Date.now(), skewSeconds = 30): boolean {
  const claims = decodeJwtClaims(token)
  if (!claims || typeof claims.exp !== 'number') return true
  return claims.exp - skewSeconds <= Math.floor(nowMs / 1000)
}

export function validateShelterPassword(password: string): string | null {
  if (password.length < 12) {
    return 'Password must be at least 12 characters long.'
  }
  if (!/[A-Z]/.test(password)) {
    return 'Password must include at least one uppercase letter.'
  }
  if (!/[a-z]/.test(password)) {
    return 'Password must include at least one lowercase letter.'
  }
  if (!/[0-9]/.test(password)) {
    return 'Password must include at least one number.'
  }
  if (!/[^A-Za-z0-9]/.test(password)) {
    return 'Password must include at least one symbol (e.g. !@#$%).'
  }
  return null
}

/**
 * Normalizes an international phone number to E.164 format for Cognito's
 * optional `phone_number` attribute. Returns undefined for local numbers that
 * lack a leading country code (they are still stored in DynamoDB).
 */
export function normalizePhoneE164(raw: string): string | undefined {
  const cleaned = raw.trim().replace(/[\s()-]+/g, '')
  return /^\+[1-9]\d{6,14}$/.test(cleaned) ? cleaned : undefined
}

export function mapCognitoError(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code ?? '')
      : error instanceof Error
        ? error.name
        : ''

  switch (code) {
    case 'NotAuthorizedException':
      return 'Incorrect email or password, or your account is disabled.'
    case 'UserNotFoundException':
      return 'Incorrect email or password.'
    case 'UserNotConfirmedException':
      return 'Your email address has not been verified yet. Contact WarmPaws to activate access.'
    case 'PasswordResetRequiredException':
      return 'A password reset is required before signing in. Contact your WarmPaws coordinator.'
    case 'InvalidPasswordException':
      return 'Password must be at least 12 characters and include uppercase, lowercase, a number, and a symbol.'
    case 'UsernameExistsException':
      return 'An account with that email address already exists. Try signing in instead.'
    case 'InvalidParameterException':
      return 'One or more details could not be accepted. Check your email, phone number, and password format.'
    case 'CodeDeliveryFailureException':
      return 'Unable to send the verification email right now. Please try again shortly.'
    case 'CodeMismatchException':
      return 'That verification code was incorrect. Please try again.'
    case 'ExpiredCodeException':
      return 'That verification code has expired. Please sign in again.'
    case 'TooManyRequestsException':
    case 'LimitExceededException':
      return 'Too many attempts right now. Please wait a moment and try again.'
    case 'NetworkError':
      return 'Unable to reach the authentication service. Check your connection and try again.'
    default:
      return 'Unable to complete sign-in right now. Please verify your details and try again.'
  }
}

export function buildShelterSessionInfo(input: {
  accessToken: string
  idToken?: string
  fallbackEmail?: string
}): {
  userId: string
  email: string
  emailVerified: boolean
  requestedOrg?: string
  phoneNumber?: string
  isVerifiedGroupMember: boolean
} | null {
  const accessClaims = decodeJwtClaims(input.accessToken)
  if (!accessClaims || !accessClaims.sub) return null
  const idClaims = input.idToken ? decodeJwtClaims(input.idToken) : null
  const email = idClaims?.email ?? accessClaims.email ?? input.fallbackEmail ?? ''
  const emailVerified = idClaims?.emailVerified ?? accessClaims.emailVerified ?? true
  const groups = idClaims?.groups.length ? idClaims.groups : accessClaims.groups
  return {
    userId: accessClaims.sub,
    email,
    emailVerified,
    ...(idClaims?.requestedOrg ? { requestedOrg: idClaims.requestedOrg } : {}),
    ...(idClaims?.phoneNumber ? { phoneNumber: idClaims.phoneNumber } : {}),
    isVerifiedGroupMember: groups.includes(VERIFIED_SHELTERS_GROUP),
  }
}
