import type { SheltersReadRepository } from '../storage/sheltersRepository.ts'
import type { HttpApiEvent } from '../types/index.ts'

export const VERIFIED_SHELTERS_GROUP = 'verified_shelters'

export interface VerifiedShelterIdentity {
  userId: string
  shelterId: string
  shelterName: string
}

export type ShelterAuthResult =
  | { ok: true; identity: VerifiedShelterIdentity }
  | { ok: false; statusCode: 401 | 403; error: 'unauthorized' | 'forbidden'; message: string }

export function parseCognitoGroups(rawGroups: unknown): string[] {
  if (Array.isArray(rawGroups)) {
    return rawGroups.filter((g): g is string => typeof g === 'string').map((g) => g.trim())
  }
  if (typeof rawGroups !== 'string') return []
  const trimmed = rawGroups.trim()
  if (!trimmed) return []

  // API Gateway HTTP API v2 may serialize string[] JWT claims as "[group_a group_b]".
  if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
    const inner = trimmed.slice(1, -1).trim()
    if (!inner) return []
    return inner.split(/[\s,]+/).map((g) => g.trim().replace(/^["']|["']$/g, ''))
  }

  return trimmed.split(/[\s,]+/).map((g) => g.trim())
}

/**
 * Verifies Cognito JWT subject, exact `verified_shelters` group membership,
 * and authoritative `SheltersTable.verificationStatus === 'verified'`.
 * Never trusts client-supplied shelter IDs.
 */
export async function authorizeVerifiedShelter(
  event: HttpApiEvent,
  sheltersRepository: SheltersReadRepository,
): Promise<ShelterAuthResult> {
  const claims = event?.requestContext?.authorizer?.jwt?.claims
  const rawSub = claims?.sub
  const userId = typeof rawSub === 'string' ? rawSub.trim() : ''

  if (!userId) {
    return {
      ok: false,
      statusCode: 401,
      error: 'unauthorized',
      message: 'Authentication is required.',
    }
  }

  const emailVerified = claims?.email_verified
  if (emailVerified === false || emailVerified === 'false') {
    return {
      ok: false,
      statusCode: 403,
      error: 'forbidden',
      message: 'Email verification is required to access shelter operations.',
    }
  }

  const groups = parseCognitoGroups(claims?.['cognito:groups'])
  if (!groups.includes(VERIFIED_SHELTERS_GROUP)) {
    return {
      ok: false,
      statusCode: 403,
      error: 'forbidden',
      message: 'Shelter account is not active. Complete email verification to continue.',
    }
  }

  const shelter = await sheltersRepository.getShelterByOwnerUserId(userId)
  if (!shelter || shelter.verificationStatus !== 'verified' || !shelter.shelterId) {
    return {
      ok: false,
      statusCode: 403,
      error: 'forbidden',
      message:
        shelter?.verificationStatus === 'suspended'
          ? 'Shelter account is suspended.'
          : 'Shelter account is not active. Complete email verification to continue.',
    }
  }

  return {
    ok: true,
    identity: {
      userId,
      shelterId: shelter.shelterId,
      shelterName: shelter.shelterName,
    },
  }
}
