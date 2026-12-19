import { parseCognitoGroups } from '../shelter/auth.ts'
import type { HttpApiEvent } from '../types/index.ts'

export const PLATFORM_APPROVERS_GROUP = 'platform_approvers'

export type ApproverAuthResult =
  | { ok: true; userId: string }
  | { ok: false; statusCode: 401 | 403; error: 'unauthorized' | 'forbidden'; message: string }

/**
 * Verifies Cognito JWT subject and exact membership in `platform_approvers`.
 */
export function authorizePlatformApprover(
  event: HttpApiEvent,
  forbiddenMessage: string = 'Account is not authorised to moderate community items.',
): ApproverAuthResult {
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

  const groups = parseCognitoGroups(claims?.['cognito:groups'])
  if (!groups.includes(PLATFORM_APPROVERS_GROUP)) {
    return {
      ok: false,
      statusCode: 403,
      error: 'forbidden',
      message: forbiddenMessage,
    }
  }

  return { ok: true, userId }
}
