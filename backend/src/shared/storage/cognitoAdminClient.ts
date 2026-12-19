import type {
  AdminAddUserToGroupCommand as AdminAddUserToGroupCommandType,
  AdminCreateUserCommand as AdminCreateUserCommandType,
  AdminRemoveUserFromGroupCommand as AdminRemoveUserFromGroupCommandType,
  CognitoIdentityProviderClient as CognitoClientType,
} from '@aws-sdk/client-cognito-identity-provider'
import { VERIFIED_SHELTERS_GROUP } from '../shelter/auth.ts'

export interface CognitoShelterAdmin {
  inviteShelterUser(input: { email: string; shelterName: string }): Promise<{ userSub: string }>
  addUserToVerifiedSheltersGroup(username: string): Promise<void>
  removeUserFromVerifiedSheltersGroup(username: string): Promise<void>
}

interface CognitoBundle {
  client: CognitoClientType
  AdminCreateUserCommand: typeof AdminCreateUserCommandType
  AdminAddUserToGroupCommand: typeof AdminAddUserToGroupCommandType
  AdminRemoveUserFromGroupCommand: typeof AdminRemoveUserFromGroupCommandType
}

async function createCognitoBundle(): Promise<CognitoBundle> {
  const {
    CognitoIdentityProviderClient,
    AdminCreateUserCommand,
    AdminAddUserToGroupCommand,
    AdminRemoveUserFromGroupCommand,
  } = await import('@aws-sdk/client-cognito-identity-provider')
  return {
    client: new CognitoIdentityProviderClient({}),
    AdminCreateUserCommand,
    AdminAddUserToGroupCommand,
    AdminRemoveUserFromGroupCommand,
  }
}

export function isCognitoUsernameExistsError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false
  return (error as { name?: unknown }).name === 'UsernameExistsException'
}

function isUserNotFoundError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false
  const name = (error as { name?: unknown }).name
  return name === 'UserNotFoundException' || name === 'ResourceNotFoundException'
}

/**
 * Controlled Cognito administration adapter.
 * Uses `AdminCreateUser` with email delivery only (never returns temporary
 * passwords or exposes raw Cognito user records). Strictly scoped to the
 * `verified_shelters` group — never touches `platform_approvers`.
 */
export function createCognitoShelterAdmin(userPoolId: string): CognitoShelterAdmin {
  let bundlePromise: Promise<CognitoBundle> | null = null

  function getBundle(): Promise<CognitoBundle> {
    if (!bundlePromise) {
      bundlePromise = createCognitoBundle()
    }
    return bundlePromise
  }

  return {
    async inviteShelterUser(input): Promise<{ userSub: string }> {
      const { client, AdminCreateUserCommand } = await getBundle()
      const result = await client.send(
        new AdminCreateUserCommand({
          UserPoolId: userPoolId,
          Username: input.email,
          DesiredDeliveryMediums: ['EMAIL'],
          UserAttributes: [
            { Name: 'email', Value: input.email },
            { Name: 'email_verified', Value: 'true' },
            { Name: 'custom:requestedOrg', Value: input.shelterName.slice(0, 120) },
          ],
        }),
      )

      const subAttr = result.User?.Attributes?.find((attr) => attr.Name === 'sub')?.Value?.trim()
      if (!subAttr) {
        throw new Error('cognito_missing_user_sub')
      }
      return { userSub: subAttr }
    },

    async addUserToVerifiedSheltersGroup(username: string): Promise<void> {
      const { client, AdminAddUserToGroupCommand } = await getBundle()
      await client.send(
        new AdminAddUserToGroupCommand({
          UserPoolId: userPoolId,
          Username: username,
          GroupName: VERIFIED_SHELTERS_GROUP,
        }),
      )
    },

    async removeUserFromVerifiedSheltersGroup(username: string): Promise<void> {
      const { client, AdminRemoveUserFromGroupCommand } = await getBundle()
      try {
        await client.send(
          new AdminRemoveUserFromGroupCommand({
            UserPoolId: userPoolId,
            Username: username,
            GroupName: VERIFIED_SHELTERS_GROUP,
          }),
        )
      } catch (error) {
        // Rejection must stay idempotent if the user was never added or already removed.
        if (isUserNotFoundError(error)) return
        throw error
      }
    },
  }
}
