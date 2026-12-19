import {
  CognitoAuth,
  type AuthTokens,
  type SignInOutput,
} from 'amazon-cognito-identity-js'
import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { env } from '@/config/env'
import {
  buildShelterSessionInfo,
  mapCognitoError,
} from '@/services/cognitoAuth'
import {
  createConfiguredShelterApi,
  type ShelterApi,
} from '@/services/shelterApi'

// Amazon Cognito Shelter Portal authentication provider (amazon-cognito-identity-js v10).
//
// Security guarantees:
// - Uses SRP authentication (ALLOW_USER_SRP_AUTH) and automatic refresh-token renewal
//   managed strictly by the Cognito SDK (never manual localStorage/sessionStorage JWT writes).
// - Zero hardcoded credentials, zero demo logins, zero public shelter self-registration.
// - Enforces `verified_shelters` Cognito group membership for UI access AND relies on
//   server-side API Gateway JWT + Lambda + DynamoDB verification as authoritative truth.

export type ShelterAuthStatus =
  | 'loading'
  | 'not_configured'
  | 'unauthenticated'
  | 'authenticated'
  | 'unverified'
  | 'session_expired'

export interface ShelterSession {
  userId: string
  email: string
  shelterName?: string
}

export type SignInOutcome =
  | { status: 'signed_in' }
  | { status: 'new_password_required' }
  | { status: 'mfa_required' }
  | { status: 'unverified'; message: string }
  | { status: 'error'; message: string }

interface ShelterAuthValue {
  status: ShelterAuthStatus
  session: ShelterSession | null
  isAuthenticated: boolean
  isCognitoConfigured: boolean
  authMessage: string | null
  shelterApi: ShelterApi
  signIn: (email: string, password: string) => Promise<SignInOutcome>
  completeNewPassword: (newPassword: string) => Promise<SignInOutcome>
  submitMfaCode: (code: string) => Promise<SignInOutcome>
  cancelChallenge: () => void
  clearAuthMessage: () => void
  signOut: () => void
}

const ShelterAuthContext = createContext<ShelterAuthValue | null>(null)

function extractJwtStrings(tokens: AuthTokens | undefined): {
  accessToken: string | null
  idToken: string | undefined
} {
  if (!tokens) return { accessToken: null, idToken: undefined }
  return {
    accessToken: tokens.accessToken.toString(),
    idToken: tokens.idToken?.toString(),
  }
}

export function ShelterAuthProvider({ children }: { children: ReactNode }) {
  const cognito = useMemo(() => {
    if (!env.cognito.isConfigured) return null
    return new CognitoAuth({
      userPoolId: env.cognito.userPoolId,
      clientId: env.cognito.appClientId,
      region: env.cognito.region,
    })
  }, [])

  const [status, setStatus] = useState<ShelterAuthStatus>(() =>
    env.cognito.isConfigured ? 'loading' : 'not_configured',
  )
  const [session, setSession] = useState<ShelterSession | null>(null)
  const [authMessage, setAuthMessage] = useState<string | null>(null)

  const clearSessionState = useCallback(
    (nextStatus: ShelterAuthStatus, message: string | null) => {
      if (cognito) {
        void cognito.signOut().catch(() => {})
      }
      setSession(null)
      setStatus(nextStatus)
      setAuthMessage(message)
    },
    [cognito],
  )

  const applyTokens = useCallback(
    (tokens: AuthTokens | undefined, fallbackEmail?: string): SignInOutcome => {
      const { accessToken, idToken } = extractJwtStrings(tokens)
      if (!accessToken) {
        clearSessionState(
          'unauthenticated',
          'Unable to establish a valid shelter session. Please sign in again.',
        )
        return {
          status: 'error',
          message: 'Unable to establish a valid shelter session. Please sign in again.',
        }
      }

      const info = buildShelterSessionInfo({ accessToken, idToken, fallbackEmail })
      if (!info) {
        clearSessionState(
          'unauthenticated',
          'Unable to read your session identity. Please sign in again.',
        )
        return {
          status: 'error',
          message: 'Unable to read your session identity. Please sign in again.',
        }
      }

      if (!info.isVerifiedGroupMember) {
        const message =
          'Your account is not assigned to a verified shelter organisation yet. Contact WarmPaws if you believe this is an error.'
        clearSessionState('unverified', message)
        return { status: 'unverified', message }
      }

      setSession({ userId: info.userId, email: info.email })
      setAuthMessage(null)
      setStatus('authenticated')
      return { status: 'signed_in' }
    },
    [clearSessionState],
  )

  const resolveSignInOutput = useCallback(
    async (output: SignInOutput, fallbackEmail?: string): Promise<SignInOutcome> => {
      if (!cognito) {
        return {
          status: 'error',
          message: 'Shelter authentication is not configured yet.',
        }
      }

      if (output.isSignedIn) {
        const authSession = await cognito.fetchAuthSession()
        return applyTokens(authSession.tokens, fallbackEmail)
      }

      const step = output.nextStep.signInStep
      if (step === 'CONFIRM_SIGN_IN_WITH_NEW_PASSWORD_REQUIRED') {
        return { status: 'new_password_required' }
      }
      if (step === 'CONFIRM_SIGN_IN_WITH_TOTP_CODE') {
        return { status: 'mfa_required' }
      }
      if (step === 'CONFIRM_SIGN_UP') {
        return {
          status: 'error',
          message: 'Your email address is not verified yet. Contact WarmPaws for activation.',
        }
      }
      if (step === 'RESET_PASSWORD') {
        return {
          status: 'error',
          message: 'A password reset is required before signing in. Contact your coordinator.',
        }
      }
      return {
        status: 'error',
        message: 'Additional verification is required that this portal does not support yet.',
      }
    },
    [cognito, applyTokens],
  )

  // Restore and refresh existing SDK-managed session on mount.
  useEffect(() => {
    if (!cognito) return
    let active = true

    cognito
      .fetchAuthSession()
      .then((authSession) => {
        if (!active) return
        if (!authSession.tokens) {
          setStatus('unauthenticated')
          return
        }
        applyTokens(authSession.tokens)
      })
      .catch(() => {
        if (!active) return
        void cognito.signOut().catch(() => {})
        setSession(null)
        setAuthMessage('Your previous session expired. Please sign in again.')
        setStatus('session_expired')
      })

    return () => {
      active = false
    }
  }, [cognito, applyTokens])

  const getAccessToken = useCallback(async (): Promise<string | null> => {
    if (!cognito) return null
    try {
      // CognitoAuth.fetchAuthSession automatically refreshes expired access tokens.
      const authSession = await cognito.fetchAuthSession()
      return authSession.tokens?.accessToken.toString() ?? null
    } catch {
      return null
    }
  }, [cognito])

  const handleUnauthorized = useCallback(() => {
    clearSessionState('session_expired', 'Your session has expired. Please sign in again.')
  }, [clearSessionState])

  const handleForbidden = useCallback(
    (message: string) => {
      clearSessionState(
        'unverified',
        message ||
          'Your shelter organisation is pending verification or currently suspended.',
      )
    },
    [clearSessionState],
  )

  const shelterApi = useMemo(
    () =>
      createConfiguredShelterApi(
        env.apiBaseUrl,
        {
          getAccessToken,
          onUnauthorized: handleUnauthorized,
          onForbidden: handleForbidden,
        },
        env.apiTimeoutMs,
      ),
    [getAccessToken, handleUnauthorized, handleForbidden],
  )

  const signIn = useCallback(
    async (email: string, password: string): Promise<SignInOutcome> => {
      if (!cognito) {
        return {
          status: 'error',
          message: env.cognito.hasInvalidConfig
            ? 'Cognito configuration is invalid. Check VITE_COGNITO_REGION, VITE_COGNITO_USER_POOL_ID, and VITE_COGNITO_APP_CLIENT_ID.'
            : 'Shelter authentication is not configured yet. Set the Cognito environment variables to sign in.',
        }
      }

      const trimmedEmail = email.trim().toLowerCase()
      if (!trimmedEmail || !password) {
        return { status: 'error', message: 'Enter both your email address and password.' }
      }

      setAuthMessage(null)
      try {
        const output = await cognito.signIn({
          username: trimmedEmail,
          password,
        })
        return await resolveSignInOutput(output, trimmedEmail)
      } catch (error) {
        return { status: 'error', message: mapCognitoError(error) }
      }
    },
    [cognito, resolveSignInOutput],
  )

  const completeNewPassword = useCallback(
    async (newPassword: string): Promise<SignInOutcome> => {
      if (!cognito) {
        return { status: 'error', message: 'Please start sign-in again.' }
      }
      if (newPassword.length < 12) {
        return {
          status: 'error',
          message:
            'New password must be at least 12 characters with uppercase, lowercase, a number, and a symbol.',
        }
      }
      try {
        const output = await cognito.confirmSignIn({ challengeResponse: newPassword })
        return await resolveSignInOutput(output)
      } catch (error) {
        return { status: 'error', message: mapCognitoError(error) }
      }
    },
    [cognito, resolveSignInOutput],
  )

  const submitMfaCode = useCallback(
    async (code: string): Promise<SignInOutcome> => {
      if (!cognito) {
        return { status: 'error', message: 'Please start sign-in again.' }
      }
      const trimmed = code.trim()
      if (!/^\d{6}$/.test(trimmed)) {
        return { status: 'error', message: 'Enter the 6-digit code from your authenticator app.' }
      }
      try {
        const output = await cognito.confirmSignIn({ challengeResponse: trimmed })
        return await resolveSignInOutput(output)
      } catch (error) {
        return { status: 'error', message: mapCognitoError(error) }
      }
    },
    [cognito, resolveSignInOutput],
  )

  const cancelChallenge = useCallback(() => {
    setAuthMessage(null)
  }, [])

  const clearAuthMessage = useCallback(() => {
    setAuthMessage(null)
  }, [])

  const signOut = useCallback(() => {
    clearSessionState('unauthenticated', null)
  }, [clearSessionState])

  const value: ShelterAuthValue = {
    status,
    session,
    isAuthenticated: status === 'authenticated' && session !== null,
    isCognitoConfigured: env.cognito.isConfigured,
    authMessage,
    shelterApi,
    signIn,
    completeNewPassword,
    submitMfaCode,
    cancelChallenge,
    clearAuthMessage,
    signOut,
  }

  return createElement(ShelterAuthContext.Provider, { value }, children)
}

export function useShelterAuth(): ShelterAuthValue {
  const ctx = useContext(ShelterAuthContext)
  if (!ctx) {
    throw new Error('useShelterAuth must be used inside ShelterAuthProvider')
  }
  return ctx
}
