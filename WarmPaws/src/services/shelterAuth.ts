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
  formatShelterApiError,
  type ShelterApi,
  type ShelterProfileResponse,
} from '@/services/shelterApi'

// Amazon Cognito Shelter Portal authentication provider (amazon-cognito-identity-js v10).
//
// Security guarantees:
// - Uses SRP authentication (ALLOW_USER_SRP_AUTH) and SDK-managed token refresh.
// - Self-service registration requires Cognito OTP email verification.
// - Immediately after email confirmation, POST /shelter/register activates the
//   shelter profile in DynamoDB (`verificationStatus = 'verified'`) and adds the
//   user to `verified_shelters`. No manual admin approval is required.
// - Suspended accounts and unverified emails remain strictly blocked by backend auth.

export type ShelterAuthStatus =
  | 'loading'
  | 'not_configured'
  | 'unauthenticated'
  | 'authenticated'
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

export interface ActivateProfileInput {
  shelterName?: string
  contactPhone?: string
}

export type SignInOutcome =
  | { status: 'signed_in' }
  | { status: 'new_password_required' }
  | { status: 'mfa_required' }
  | { status: 'email_not_confirmed'; email: string; message: string }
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
  isAuthenticated: boolean
  isCognitoConfigured: boolean
  authMessage: string | null
  shelterApi: ShelterApi
  signIn: (
    email: string,
    password: string,
    profileDetails?: ActivateProfileInput,
  ) => Promise<SignInOutcome>
  signUpShelter: (input: ShelterSignUpInput) => Promise<SignUpOutcome>
  confirmShelterEmail: (email: string, code: string) => Promise<ConfirmOutcome>
  resendShelterConfirmationCode: (email: string) => Promise<ConfirmOutcome>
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
      clearSessionState(
        'unauthenticated',
        message || 'This shelter account is not active or has been suspended.',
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
          getIdToken,
          onUnauthorized: handleUnauthorized,
          onForbidden: handleForbidden,
        },
        env.apiTimeoutMs,
      ),
    [getAccessToken, getIdToken, handleUnauthorized, handleForbidden],
  )

  const applyTokens = useCallback(
    async (
      tokens: AuthTokens | undefined,
      fallbackEmail?: string,
      profileDetails?: ActivateProfileInput,
    ): Promise<SignInOutcome> => {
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

      if (!info.emailVerified) {
        const message = 'Please verify your email address using the confirmation code before signing in.'
        clearSessionState('unauthenticated', message)
        return { status: 'email_not_confirmed', email: info.email, message }
      }

      let activeProfile: ShelterProfileResponse | null = null

      // Automatically activate email-verified shelter users not yet in `verified_shelters`.
      if (!info.isVerifiedGroupMember) {
        if (!cognito || !shelterApi.isConfigured) {
          const message =
            'Shelter activation service is not configured yet. Set VITE_API_BASE_URL to continue.'
          clearSessionState('unauthenticated', message)
          return { status: 'error', message }
        }

        const shelterName =
          profileDetails?.shelterName?.trim() ||
          info.requestedOrg?.trim() ||
          (info.email ? info.email.split('@')[0] : 'Shelter Account')
        const contactPhone =
          profileDetails?.contactPhone?.trim() || info.phoneNumber?.trim() || '0000000'

        const activationRes = await shelterApi.registerProfile({
          shelterName: shelterName.length >= 2 ? shelterName : 'Shelter Account',
          contactPhone,
          ...(info.email ? { contactEmail: info.email } : {}),
        })

        if (!activationRes.ok) {
          const message = formatShelterApiError(activationRes)
          clearSessionState('unauthenticated', message)
          return { status: 'error', message }
        }

        activeProfile = activationRes.data

        // Refresh tokens so the newly added `verified_shelters` group claim is present in the JWT.
        try {
          const refreshed = await cognito.fetchAuthSession({ forceRefresh: true })
          const refreshedStrings = extractJwtStrings(refreshed.tokens)
          if (!refreshedStrings.accessToken) {
            throw new Error('missing_refreshed_token')
          }
          const refreshedInfo = buildShelterSessionInfo({
            accessToken: refreshedStrings.accessToken,
            idToken: refreshedStrings.idToken,
            fallbackEmail: info.email,
          })
          if (!refreshedInfo || !refreshedInfo.isVerifiedGroupMember) {
            const message =
              'Your account was activated, but your session did not refresh yet. Please sign in again.'
            clearSessionState('unauthenticated', message)
            return { status: 'error', message }
          }
        } catch {
          const message =
            'Your account is active. Please sign in once more to load your shelter session.'
          clearSessionState('unauthenticated', message)
          return { status: 'error', message }
        }
      }

      setSession({
        userId: info.userId,
        email: info.email,
        ...(activeProfile?.shelterName ? { shelterName: activeProfile.shelterName } : {}),
      })
      setAuthMessage(null)
      setStatus('authenticated')
      return { status: 'signed_in' }
    },
    [clearSessionState, cognito, shelterApi],
  )

  const resolveSignInOutput = useCallback(
    async (
      output: SignInOutput,
      fallbackEmail?: string,
      profileDetails?: ActivateProfileInput,
    ): Promise<SignInOutcome> => {
      if (!cognito) {
        return {
          status: 'error',
          message: 'Shelter authentication is not configured yet.',
        }
      }

      if (output.isSignedIn) {
        const authSession = await cognito.fetchAuthSession()
        return await applyTokens(authSession.tokens, fallbackEmail, profileDetails)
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
          message: 'Please verify your email address with the confirmation code sent to your inbox.',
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
        setAuthMessage('Your previous session expired. Please sign in again.')
        setStatus('session_expired')
      })

    return () => {
      active = false
    }
  }, [cognito, applyTokens])

  const signIn = useCallback(
    async (
      email: string,
      password: string,
      profileDetails?: ActivateProfileInput,
    ): Promise<SignInOutcome> => {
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
        return await resolveSignInOutput(output, trimmedEmail, profileDetails)
      } catch (error) {
        const code =
          typeof error === 'object' && error !== null && 'code' in error
            ? String((error as { code?: unknown }).code ?? '')
            : ''
        if (code === 'UserNotConfirmedException') {
          return {
            status: 'email_not_confirmed',
            email: trimmedEmail,
            message: 'Please verify your email address with the confirmation code sent to your inbox.',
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
    isAuthenticated: status === 'authenticated' && session !== null,
    isCognitoConfigured: env.cognito.isConfigured,
    authMessage,
    shelterApi,
    signIn,
    signUpShelter,
    confirmShelterEmail,
    resendShelterConfirmationCode,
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
