import { useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { ArrowLeft, ArrowRight, CheckCircle2, Eye, EyeOff, RefreshCw } from 'lucide-react'
import { env } from '@/config/env'
import { validateShelterPassword } from '@/services/cognitoAuth'
import { formatShelterApiError, type ShelterProfileResponse } from '@/services/shelterApi'
import { useShelterAuth } from '@/services/shelterAuth'

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
const PHONE_PATTERN = /^[+\d][\d\s()-]{6,23}$/

function ShelterMark() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      className="h-7 w-7 shrink-0"
      aria-hidden="true"
    >
      <rect width="64" height="64" rx="14" fill="#f6f2e9" />
      <g fill="#1f3b32">
        <ellipse cx="32" cy="43" rx="12.5" ry="9.5" />
        <ellipse cx="16.5" cy="30" rx="4.6" ry="6.5" transform="rotate(-22 16.5 30)" />
        <ellipse cx="26.5" cy="21" rx="4.6" ry="7" />
        <ellipse cx="37.5" cy="21" rx="4.6" ry="7" />
        <ellipse cx="47.5" cy="30" rx="4.6" ry="6.5" transform="rotate(22 47.5 30)" />
      </g>
      <circle cx="49" cy="14" r="5" fill="#c44f1e" />
    </svg>
  )
}

function readInitialConfirmEmail(state: unknown): string {
  if (typeof state === 'object' && state !== null && 'confirmEmail' in state) {
    const val = (state as { confirmEmail?: unknown }).confirmEmail
    return typeof val === 'string' ? val.trim().toLowerCase() : ''
  }
  return ''
}

export default function ShelterRegisterPage() {
  const {
    status,
    isAuthenticated,
    isCognitoConfigured,
    shelterApi,
    signUpShelter,
    confirmShelterEmail,
    resendShelterConfirmationCode,
    signIn,
    refreshPendingProfile,
  } = useShelterAuth()
  const location = useLocation()

  const initialConfirmEmail = readInitialConfirmEmail(location.state)
  const [step, setStep] = useState<'register' | 'confirm' | 'pending_created'>(() =>
    initialConfirmEmail ? 'confirm' : 'register',
  )

  const [shelterName, setShelterName] = useState('')
  const [email, setEmail] = useState(initialConfirmEmail)
  const [contactPhone, setContactPhone] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)

  const [verificationCode, setVerificationCode] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [resending, setResending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [createdProfile, setCreatedProfile] = useState<ShelterProfileResponse | null>(null)

  if (status === 'loading') {
    return (
      <div className="flex min-h-svh items-center justify-center bg-ivory-100 px-6 text-sm text-charcoal-600">
        Checking your shelter session…
      </div>
    )
  }

  if (isAuthenticated) {
    return <Navigate to="/shelter" replace />
  }

  const handleRegisterSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    setNotice(null)

    const trimmedName = shelterName.trim()
    const trimmedEmail = email.trim().toLowerCase()
    const trimmedPhone = contactPhone.trim()

    if (trimmedName.length < 2 || trimmedName.length > 120) {
      setError('Enter your shelter or organisation name (2–120 characters).')
      return
    }
    if (!EMAIL_PATTERN.test(trimmedEmail)) {
      setError('Enter a valid official work email address.')
      return
    }
    if (!PHONE_PATTERN.test(trimmedPhone)) {
      setError('Enter a valid contact number (digits, spaces, +, -, or parentheses).')
      return
    }
    const passwordError = validateShelterPassword(password)
    if (passwordError) {
      setError(passwordError)
      return
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.')
      return
    }

    setSubmitting(true)
    const outcome = await signUpShelter({
      shelterName: trimmedName,
      email: trimmedEmail,
      contactPhone: trimmedPhone,
      password,
    })
    setSubmitting(false)

    if (outcome.status === 'error') {
      setError(outcome.message)
      return
    }

    setEmail(outcome.email)
    setConfirmPassword('')
    setNotice(`We sent a 6-digit confirmation code to ${outcome.email}.`)
    setStep('confirm')
  }

  const handleConfirmSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    setNotice(null)

    const trimmedEmail = email.trim().toLowerCase()
    if (!EMAIL_PATTERN.test(trimmedEmail)) {
      setError('Enter the email address used during registration.')
      return
    }
    if (!/^\d{6}$/.test(verificationCode.trim())) {
      setError('Enter the 6-digit verification code sent to your email.')
      return
    }

    setSubmitting(true)
    const confirmResult = await confirmShelterEmail(trimmedEmail, verificationCode)
    if (confirmResult.status === 'error') {
      setSubmitting(false)
      setError(confirmResult.message)
      return
    }

    // Attempt immediate sign-in using in-memory password to persist the pending DynamoDB profile.
    // Wipe password from React state right afterward.
    const inMemoryPassword = password
    setPassword('')
    let profile: ShelterProfileResponse | null = null
    let profileNote: string | null = null

    if (inMemoryPassword) {
      const signInOutcome = await signIn(trimmedEmail, inMemoryPassword)
      if (signInOutcome.status === 'unverified') {
        if (signInOutcome.profile) {
          profile = signInOutcome.profile
        } else if (
          shelterApi.isConfigured &&
          shelterName.trim().length >= 2 &&
          PHONE_PATTERN.test(contactPhone.trim())
        ) {
          const createRes = await shelterApi.registerProfile({
            shelterName: shelterName.trim(),
            contactEmail: trimmedEmail,
            contactPhone: contactPhone.trim(),
          })
          if (createRes.ok) {
            profile = createRes.data
            await refreshPendingProfile()
          } else {
            profileNote = `Your email is confirmed, but saving your shelter profile did not finish yet: ${formatShelterApiError(createRes)} Sign in to complete it.`
          }
        }
      }
    } else {
      profileNote =
        'Your email is confirmed. Sign in with your email and password to complete your pending shelter profile.'
    }

    setSubmitting(false)
    setCreatedProfile(profile)
    setNotice(profileNote)
    setStep('pending_created')
  }

  const handleResend = async () => {
    setError(null)
    setNotice(null)
    const trimmedEmail = email.trim().toLowerCase()
    if (!EMAIL_PATTERN.test(trimmedEmail)) {
      setError('Enter a valid email address before requesting a new code.')
      return
    }
    setResending(true)
    const result = await resendShelterConfirmationCode(trimmedEmail)
    setResending(false)
    if (result.status === 'error') {
      setError(result.message)
      return
    }
    setNotice(`A fresh confirmation code was sent to ${trimmedEmail}.`)
  }

  return (
    <div className="grid min-h-svh w-full bg-ivory-100 text-charcoal-900 lg:grid-cols-12">
      {/* Left Brand Anchor Panel */}
      <aside className="flex flex-col justify-between bg-forest-900 px-8 py-10 text-ivory-50 md:px-12 md:py-12 lg:col-span-5 lg:px-14 lg:py-14">
        <Link
          to="/"
          className="inline-flex w-fit items-center gap-2.5 text-ivory-50 no-underline"
        >
          <ShelterMark />
          <span className="font-editorial text-2xl font-medium tracking-tight">WarmPaws</span>
        </Link>

        <div className="my-10 space-y-5 lg:my-0">
          <p className="m-0 text-xs font-semibold uppercase tracking-[0.16em] text-rescue-200">
            Organisation Onboarding
          </p>
          <h2 className="font-editorial m-0 text-3xl font-normal leading-[1.15] text-ivory-50 md:text-[2.15rem]">
            Register your shelter to help coordinate winter rescues.
          </h2>
          <p className="m-0 max-w-sm text-sm leading-relaxed text-ivory-100/78">
            After confirming your email, your shelter profile is created with pending status.
            WarmPaws verifies every organisation before rescue cases, photographs, and supplies
            become accessible.
          </p>
        </div>

        <p className="m-0 text-xs text-ivory-100/60">
          Email confirmation does not grant automatic shelter verification.
        </p>
      </aside>

      {/* Right Registration Surface */}
      <main className="wp-shelter-enter flex flex-col justify-between gap-6 px-6 py-7 sm:px-12 md:py-8 lg:col-span-7 lg:px-20 lg:py-9">
        <div className="flex items-center justify-between">
          <Link
            to="/shelter/login"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-charcoal-600 no-underline transition-colors hover:text-forest-900"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back to sign in
          </Link>
        </div>

        <div className="mx-auto w-full max-w-md py-2">
          <p className="m-0 text-xs font-semibold uppercase tracking-[0.16em] text-forest-700">
            Shelter Registration
          </p>

          {step === 'register' && (
            <>
              <h1 className="font-editorial m-0 mt-2 text-[clamp(2rem,3.8vw,2.85rem)] font-normal leading-[1.08] text-charcoal-900">
                Create a shelter account
              </h1>
              <p className="mb-0 mt-2.5 text-sm leading-relaxed text-charcoal-600">
                Register your rescue organisation. You will confirm your work email next, and your
                account will start in pending verification status.
              </p>

              {!isCognitoConfigured && (
                <div
                  role="status"
                  className="mt-5 rounded-xl border border-ice-200 bg-ice-50 px-4 py-3 text-sm text-ice-900"
                >
                  {env.cognito.hasInvalidConfig
                    ? 'Cognito authentication settings are invalid. Verify your Cognito environment variables.'
                    : 'Shelter registration is not configured yet. Set VITE_COGNITO_REGION, VITE_COGNITO_USER_POOL_ID, and VITE_COGNITO_APP_CLIENT_ID to continue.'}
                </div>
              )}

              <form onSubmit={handleRegisterSubmit} noValidate className="mt-6 space-y-4">
                <div>
                  <label
                    htmlFor="reg-shelter-name"
                    className="block text-sm font-medium text-charcoal-800"
                  >
                    Shelter / organisation name
                  </label>
                  <input
                    id="reg-shelter-name"
                    type="text"
                    autoComplete="organization"
                    maxLength={120}
                    value={shelterName}
                    onChange={(e) => {
                      setShelterName(e.target.value)
                      if (error) setError(null)
                    }}
                    placeholder="e.g. Green Haven Animal Rescue"
                    className="mt-1.5 min-h-12 w-full rounded-lg border border-charcoal-900/20 bg-ivory-50 px-4 py-3 text-sm text-charcoal-900 placeholder:text-charcoal-400 focus:border-forest-800 focus:outline-none focus:ring-2 focus:ring-forest-800/20"
                  />
                </div>

                <div>
                  <label
                    htmlFor="reg-work-email"
                    className="block text-sm font-medium text-charcoal-800"
                  >
                    Official work email
                  </label>
                  <input
                    id="reg-work-email"
                    type="email"
                    autoComplete="email"
                    maxLength={160}
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value)
                      if (error) setError(null)
                    }}
                    placeholder="coordinator@shelter.org"
                    className="mt-1.5 min-h-12 w-full rounded-lg border border-charcoal-900/20 bg-ivory-50 px-4 py-3 text-sm text-charcoal-900 placeholder:text-charcoal-400 focus:border-forest-800 focus:outline-none focus:ring-2 focus:ring-forest-800/20"
                  />
                </div>

                <div>
                  <label
                    htmlFor="reg-contact-phone"
                    className="block text-sm font-medium text-charcoal-800"
                  >
                    Contact number
                  </label>
                  <input
                    id="reg-contact-phone"
                    type="tel"
                    autoComplete="tel"
                    maxLength={24}
                    value={contactPhone}
                    onChange={(e) => {
                      setContactPhone(e.target.value)
                      if (error) setError(null)
                    }}
                    placeholder="+91 98765 43210"
                    className="mt-1.5 min-h-12 w-full rounded-lg border border-charcoal-900/20 bg-ivory-50 px-4 py-3 text-sm text-charcoal-900 placeholder:text-charcoal-400 focus:border-forest-800 focus:outline-none focus:ring-2 focus:ring-forest-800/20"
                  />
                </div>

                <div>
                  <label
                    htmlFor="reg-password"
                    className="block text-sm font-medium text-charcoal-800"
                  >
                    Password
                  </label>
                  <div className="relative mt-1.5">
                    <input
                      id="reg-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value)
                        if (error) setError(null)
                      }}
                      placeholder="At least 12 characters"
                      className="min-h-12 w-full rounded-lg border border-charcoal-900/20 bg-ivory-50 py-3 pl-4 pr-12 text-sm text-charcoal-900 placeholder:text-charcoal-400 focus:border-forest-800 focus:outline-none focus:ring-2 focus:ring-forest-800/20"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      aria-pressed={showPassword}
                      className="absolute right-2 top-1/2 flex h-9 w-9 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-charcoal-500 transition-colors hover:bg-ivory-200 hover:text-charcoal-900"
                    >
                      {showPassword ? (
                        <EyeOff className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <Eye className="h-4 w-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                  <p className="mb-0 mt-1.5 text-xs text-charcoal-500">
                    Include uppercase, lowercase, a number, and a symbol.
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="reg-confirm-password"
                    className="block text-sm font-medium text-charcoal-800"
                  >
                    Confirm password
                  </label>
                  <input
                    id="reg-confirm-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => {
                      setConfirmPassword(e.target.value)
                      if (error) setError(null)
                    }}
                    placeholder="Re-enter your password"
                    className="mt-1.5 min-h-12 w-full rounded-lg border border-charcoal-900/20 bg-ivory-50 px-4 py-3 text-sm text-charcoal-900 placeholder:text-charcoal-400 focus:border-forest-800 focus:outline-none focus:ring-2 focus:ring-forest-800/20"
                  />
                </div>

                {error && (
                  <p
                    role="alert"
                    className="m-0 border-l-2 border-rescue-600 bg-rescue-50 px-3.5 py-2.5 text-sm font-medium text-rescue-900"
                  >
                    {error}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={submitting || !isCognitoConfigured}
                  className="inline-flex min-h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-forest-800 px-6 py-3 text-sm font-semibold text-ivory-50 transition-colors hover:bg-forest-900 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {submitting ? 'Creating account…' : 'Create shelter account'}
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </form>

              <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t hairline-rule pt-4 text-sm text-charcoal-700">
                <span>
                  Already registered?{' '}
                  <Link
                    to="/shelter/login"
                    className="font-semibold text-forest-800 no-underline hover:underline"
                  >
                    Sign in
                  </Link>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setError(null)
                    setStep('confirm')
                  }}
                  className="cursor-pointer border-0 bg-transparent p-0 text-xs font-medium text-charcoal-600 underline hover:text-charcoal-900"
                >
                  Have a code?
                </button>
              </div>
            </>
          )}

          {step === 'confirm' && (
            <>
              <h1 className="font-editorial m-0 mt-2 text-[clamp(2rem,3.8vw,2.85rem)] font-normal leading-[1.08] text-charcoal-900">
                Confirm your email
              </h1>
              <p className="mb-0 mt-2.5 text-sm leading-relaxed text-charcoal-600">
                Enter the 6-digit verification code sent to your work email. Confirming your email
                activates your login; WarmPaws still reviews every organisation before enabling
                rescue access.
              </p>

              {notice && (
                <p
                  role="status"
                  className="mt-5 rounded-xl border border-forest-200 bg-forest-100/80 px-4 py-3 text-sm text-forest-900"
                >
                  {notice}
                </p>
              )}

              <form onSubmit={handleConfirmSubmit} noValidate className="mt-6 space-y-4">
                <div>
                  <label
                    htmlFor="confirm-email"
                    className="block text-sm font-medium text-charcoal-800"
                  >
                    Official work email
                  </label>
                  <input
                    id="confirm-email"
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value)
                      if (error) setError(null)
                    }}
                    placeholder="coordinator@shelter.org"
                    className="mt-1.5 min-h-12 w-full rounded-lg border border-charcoal-900/20 bg-ivory-50 px-4 py-3 text-sm text-charcoal-900 placeholder:text-charcoal-400 focus:border-forest-800 focus:outline-none focus:ring-2 focus:ring-forest-800/20"
                  />
                </div>

                <div>
                  <label
                    htmlFor="confirm-code"
                    className="block text-sm font-medium text-charcoal-800"
                  >
                    6-digit confirmation code
                  </label>
                  <input
                    id="confirm-code"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    value={verificationCode}
                    onChange={(e) => {
                      setVerificationCode(e.target.value.replace(/\D/g, '').slice(0, 6))
                      if (error) setError(null)
                    }}
                    placeholder="000000"
                    className="mt-1.5 min-h-12 w-full rounded-lg border border-charcoal-900/20 bg-ivory-50 px-4 py-3 font-mono text-base tracking-[0.2em] text-charcoal-900 placeholder:text-charcoal-400 focus:border-forest-800 focus:outline-none focus:ring-2 focus:ring-forest-800/20"
                  />
                </div>

                {error && (
                  <p
                    role="alert"
                    className="m-0 border-l-2 border-rescue-600 bg-rescue-50 px-3.5 py-2.5 text-sm font-medium text-rescue-900"
                  >
                    {error}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={submitting || !isCognitoConfigured}
                  className="inline-flex min-h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-forest-800 px-6 py-3 text-sm font-semibold text-ivory-50 transition-colors hover:bg-forest-900 disabled:opacity-60"
                >
                  {submitting ? 'Confirming email…' : 'Confirm email'}
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </form>

              <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t hairline-rule pt-4 text-xs">
                <button
                  type="button"
                  disabled={resending || !isCognitoConfigured}
                  onClick={() => void handleResend()}
                  className="inline-flex cursor-pointer items-center gap-1.5 border-0 bg-transparent p-0 font-semibold text-forest-800 underline hover:text-rescue-600 disabled:opacity-60"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  {resending ? 'Sending…' : 'Resend confirmation code'}
                </button>
                <Link
                  to="/shelter/login"
                  className="font-medium text-charcoal-600 no-underline hover:underline"
                >
                  Back to sign in
                </Link>
              </div>
            </>
          )}

          {step === 'pending_created' && (
            <div className="mt-2 space-y-5">
              <div className="flex items-center gap-2.5 text-forest-800">
                <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
                <span className="text-xs font-semibold uppercase tracking-[0.12em]">
                  Email confirmed
                </span>
              </div>

              <h1 className="font-editorial m-0 text-[clamp(2rem,3.6vw,2.75rem)] font-normal leading-[1.1] text-charcoal-900">
                Pending shelter verification
              </h1>

              <p className="m-0 text-sm leading-relaxed text-charcoal-700">
                Your work email is confirmed and your shelter account is registered with{' '}
                <strong>pending</strong> status. Rescue queue, case photos, and resource controls
                will unlock only after WarmPaws verifies your organisation.
              </p>

              {createdProfile && (
                <dl className="m-0 space-y-2.5 rounded-xl border hairline-rule bg-ivory-50 p-5 text-sm">
                  <div className="flex justify-between gap-3">
                    <dt className="text-charcoal-500">Organisation</dt>
                    <dd className="m-0 text-right font-medium text-charcoal-900">
                      {createdProfile.shelterName}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-charcoal-500">Reference code</dt>
                    <dd className="m-0 font-mono text-xs font-semibold text-charcoal-900">
                      {createdProfile.organisationCode}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-charcoal-500">Status</dt>
                    <dd className="m-0 rounded-full bg-ivory-200 px-2.5 py-0.5 text-xs font-semibold capitalize text-charcoal-800">
                      {createdProfile.verificationStatus}
                    </dd>
                  </div>
                </dl>
              )}

              {notice && (
                <p
                  role="status"
                  className="m-0 rounded-xl border border-ice-200 bg-ice-50 px-4 py-3 text-xs leading-relaxed text-ice-900"
                >
                  {notice}
                </p>
              )}

              <Link
                to="/shelter/login"
                className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-forest-800 px-6 py-3 text-sm font-semibold text-ivory-50 no-underline transition-colors hover:bg-forest-900"
              >
                Go to Shelter Sign In
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 text-xs text-charcoal-500">
          <span>
            Need to report a vulnerable animal?{' '}
            <Link to="/report" className="font-medium text-forest-800 no-underline hover:underline">
              Submit a report
            </Link>
          </span>
          <span>No public account needed</span>
        </div>
      </main>
    </div>
  )
}
