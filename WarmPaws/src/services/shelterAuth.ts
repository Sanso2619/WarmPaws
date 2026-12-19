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
  normalizePhoneE164,
  validateShelterPassword,
} from '@/services/cognitoAuth'
import {
  createConfiguredShelterApi,
  type ShelterApi,
  type ShelterProfileResponse,
} from '@/services/shelterApi'

// Amazon Cognito Shelter Portal authentication provider (amazon-cognito-identity-js v10).
//
// Security guarantees:
// - Uses SRP authentication (ALLOW_USER_SRP_AUTH) and automatic refresh-token renewal
//   managed strictly by the Cognito SDK (never manual localStorage/sessionStorage JWT writes).
// - Self-service registration creates an email-unverified Cognito user and, after
//   confirmation, a `verificationStatus = 'pending'` DynamoDB profile.
// - Pending shelters NEVER receive `verified_shelters` group membership or access
//   to protected shelter operational routes (/shelter, /cases, /resources, /insights).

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

export interface ShelterSignUpInput {
  shelterName: string
  email: string
  contactPhone: string
  password: string
}

export type SignInOutcome =
  | { status: 'signed_in' }
  | { status: 'new_password_required' }
  | { status: 'mfa_required' }
  | { status: 'email_not_confirmed'; email: string; message: string }
  | { status: 'unverified'; message: string; profile?: ShelterProfileResponse | null }
  | { status: 'error'; message: string }

export type SignUpOutcome =
  | { status: 'confirmation_required'; email: string }
  | { status: 'error'; message: string }

export type ConfirmOutcome =
  | { status: 'confirmed' }
  | { status: 'error'; message: string }

interface ShelterAuthValue {
  status: ShelterAuthStatus
  session: ShelterSession | null
  pendingProfile: ShelterProfileResponse | null
  isAuthenticated: boolean
  isCognitoConfigured: boolean
  authMessage: string | null
  shelterApi: ShelterApi
  signIn: (email: string, password: string) => Promise<SignInOutcome>
  signUpShelter: (input: ShelterSignUpInput) => Promise<SignUpOutcome>
  confirmShelterEmail: (email: string, code: string) => Promise<ConfirmOutcome>
  resendShelterConfirmationCode: (email: string) => Promise<ConfirmOutcome>
  refreshPendingProfile: () => Promise<ShelterProfileResponse | null>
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
  const [pendingProfile, setPendingProfile] = useState<ShelterProfileResponse | null>(null)
  const [authMessage, setAuthMessage] = useState<string | null>(null)

  const clearSessionState = useCallback(
    (nextStatus: ShelterAuthStatus, message: string | null) => {
      if (cognito) {
        void cognito.signOut().catch(() => {})
      }
      setSession(null)
      setPendingProfile(null)
      setStatus(nextStatus)
      setAuthMessage(message)
    },
    [cognito],
  )

  const getAccessToken = useCallback(async (): Promise<string | null> => {
    if (!cognito) return null
    try {
      const authSession = await cognito.fetchAuthSession()
      return authSession.tokens?.accessToken.toString() ?? null
    } catch {
      return null
    }
  }, [cognito])

  const getIdToken = useCallback(async (): Promise<string | null> => {
    if (!cognito) return null
    try {
      const authSession = await cognito.fetchAuthSession()
      return authSession.tokens?.idToken?.toString() ?? null
    } catch {
      return null
    }
  }, [cognito])

  const handleUnauthorized = useCallback(() => {
    clearSessionState('session_expired', 'Your session has expired. Please sign in again.')
  }, [clearSessionState])

  const handleForbidden = useCallback(
    (message: string) => {
      setSession(null)
      setStatus('unverified')
      setAuthMessage(
        message ||
          'Your shelter organisation is pending verification or currently suspended.',
      )
    },
    [],
  )

  const shelterApi = useMemo(
    () =>
      createConfiguredShelterApi(
        env.apiBaseUrl,
        {
          getAccessToken,
          getIdToken,
          onUnauthorized: handleUnauthorized,
          onForbidden: handleForbidden,
        },
        env.apiTimeoutMs,
      ),
    [getAccessToken, getIdToken, handleUnauthorized, handleForbidden],
  )

  const applyTokens = useCallback(
    async (tokens: AuthTokens | undefined, fallbackEmail?: string): Promise<SignInOutcome> => {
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
        // Keep the email-verified Cognito session alive in `unverified` state so the
        // user can inspect/create ONLY their own pending shelter profile — never granting
        // access to protected operational routes (/shelter, /cases, /resources, /insights).
        let profile: ShelterProfileResponse | null = null
        if (shelterApi.isConfigured) {
          const profileRes = await shelterApi.getProfile()
          if (profileRes.ok) {
            profile = profileRes.data
          }
        }
        setSession({ userId: info.userId, email: info.email })
        setPendingProfile(profile)
        const message =
          profile?.verificationStatus === 'suspended'
            ? 'Your shelter organisation is currently suspended or was not approved. Contact WarmPaws for more information.'
            : 'Your shelter account is awaiting verification. Once approved by WarmPaws, rescue queue access will unlock.'
        setStatus('unverified')
        setAuthMessage(message)
        return { status: 'unverified', message, profile }
      }

      setPendingProfile(null)
      setSession({ userId: info.userId, email: info.email })
      setAuthMessage(null)
      setStatus('authenticated')
      return { status: 'signed_in' }
    },
    [clearSessionState, shelterApi],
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
        return await applyTokens(authSession.tokens, fallbackEmail)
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
          status: 'email_not_confirmed',
          email: fallbackEmail ?? '',
          message: 'Please confirm your email address with the verification code sent to your inbox.',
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
        void applyTokens(authSession.tokens)
      })
      .catch(() => {
        if (!active) return
        void cognito.signOut().catch(() => {})
        setSession(null)
        setPendingProfile(null)
        setAuthMessage('Your previous session expired. Please sign in again.')
        setStatus('session_expired')
      })

    return () => {
      active = false
    }
  }, [cognito, applyTokens])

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
        const code =
          typeof error === 'object' && error !== null && 'code' in error
            ? String((error as { code?: unknown }).code ?? '')
            : ''
        if (code === 'UserNotConfirmedException') {
          return {
            status: 'email_not_confirmed',
            email: trimmedEmail,
            message: 'Please confirm your email address with the verification code sent to your inbox.',
          }
        }
        return { status: 'error', message: mapCognitoError(error) }
      }
    },
    [cognito, resolveSignInOutput],
  )

  const signUpShelter = useCallback(
    async (input: ShelterSignUpInput): Promise<SignUpOutcome> => {
      if (!cognito) {
        return {
          status: 'error',
          message: env.cognito.hasInvalidConfig
            ? 'Cognito configuration is invalid. Check your Cognito environment settings.'
            : 'Shelter registration is not configured yet. Set the Cognito environment variables to continue.',
        }
      }

      const shelterName = input.shelterName.trim()
      const email = input.email.trim().toLowerCase()
      const passwordError = validateShelterPassword(input.password)
      if (shelterName.length < 2 || shelterName.length > 120) {
        return { status: 'error', message: 'Enter your shelter or organisation name (2–120 characters).' }
      }
      if (!email) {
        return { status: 'error', message: 'Enter your official work email address.' }
      }
      if (passwordError) {
        return { status: 'error', message: passwordError }
      }

      const e164Phone = normalizePhoneE164(input.contactPhone)
      try {
        await cognito.signUp({
          username: email,
          password: input.password,
          options: {
            userAttributes: {
              email,
              'custom:requestedOrg': shelterName,
              ...(e164Phone ? { phone_number: e164Phone } : {}),
            },
          },
        })
        return { status: 'confirmation_required', email }
      } catch (error) {
        return { status: 'error', message: mapCognitoError(error) }
      }
    },
    [cognito],
  )

  const confirmShelterEmail = useCallback(
    async (email: string, code: string): Promise<ConfirmOutcome> => {
      if (!cognito) {
        return { status: 'error', message: 'Shelter registration is not configured yet.' }
      }
      const trimmedEmail = email.trim().toLowerCase()
      const trimmedCode = code.trim()
      if (!trimmedEmail || !/^\d{6}$/.test(trimmedCode)) {
        return { status: 'error', message: 'Enter the 6-digit verification code sent to your email.' }
      }
      try {
        await cognito.confirmSignUp({
          username: trimmedEmail,
          confirmationCode: trimmedCode,
        })
        return { status: 'confirmed' }
      } catch (error) {
        return { status: 'error', message: mapCognitoError(error) }
      }
    },
    [cognito],
  )

  const resendShelterConfirmationCode = useCallback(
    async (email: string): Promise<ConfirmOutcome> => {
      if (!cognito) {
        return { status: 'error', message: 'Shelter registration is not configured yet.' }
      }
      const trimmedEmail = email.trim().toLowerCase()
      if (!trimmedEmail) {
        return { status: 'error', message: 'Enter your email address to resend the verification code.' }
      }
      try {
        await cognito.resendSignUpCode({ username: trimmedEmail })
        return { status: 'confirmed' }
      } catch (error) {
        return { status: 'error', message: mapCognitoError(error) }
      }
    },
    [cognito],
  )

  const refreshPendingProfile = useCallback(async (): Promise<ShelterProfileResponse | null> => {
    if (!cognito) return null
    try {
      const authSession = await cognito.fetchAuthSession({ forceRefresh: true })
      const outcome = await applyTokens(authSession.tokens, session?.email)
      if (outcome.status === 'unverified') {
        return outcome.profile ?? null
      }
      return null
    } catch {
      clearSessionState('session_expired', 'Your session has expired. Please sign in again.')
      return null
    }
  }, [cognito, applyTokens, session, clearSessionState])

  const completeNewPassword = useCallback(
    async (newPassword: string): Promise<SignInOutcome> => {
      if (!cognito) {
        return { status: 'error', message: 'Please start sign-in again.' }
      }
      const passwordError = validateShelterPassword(newPassword)
      if (passwordError) {
        return { status: 'error', message: passwordError }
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
    pendingProfile,
    isAuthenticated: status === 'authenticated' && session !== null,
    isCognitoConfigured: env.cognito.isConfigured,
    authMessage,
    shelterApi,
    signIn,
    signUpShelter,
    confirmShelterEmail,
    resendShelterConfirmationCode,
    refreshPendingProfile,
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
