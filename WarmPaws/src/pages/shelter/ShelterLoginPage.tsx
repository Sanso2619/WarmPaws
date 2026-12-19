import { useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Eye, EyeOff } from 'lucide-react'
import { env } from '@/config/env'
import { useShelterAuth } from '@/services/shelterAuth'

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

/** Quiet architectural line illustration of a winter shelter roof and warm lantern. */
function QuietShelterIllustration() {
  return (
    <svg
      viewBox="0 0 360 180"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="w-full max-w-sm"
      aria-hidden="true"
    >
      <path
        d="M12 146C74 134 148 150 226 141C276 135 318 140 348 146"
        stroke="#f6f2e9"
        strokeOpacity="0.28"
        strokeWidth="1.25"
        strokeLinecap="round"
      />
      <path
        d="M68 88L142 54L216 88"
        stroke="#f6f2e9"
        strokeOpacity="0.72"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="wp-trail-step"
        style={{ animationDelay: '60ms' }}
      />
      <path
        d="M84 82V141M200 82V141M84 141H200"
        stroke="#f6f2e9"
        strokeOpacity="0.45"
        strokeWidth="1.35"
        strokeLinecap="round"
        className="wp-trail-step"
        style={{ animationDelay: '120ms' }}
      />
      <rect
        x="104"
        y="128"
        width="56"
        height="7"
        rx="2"
        fill="#f6f2e9"
        fillOpacity="0.16"
        stroke="#f6f2e9"
        strokeOpacity="0.35"
        strokeWidth="1"
        className="wp-trail-step"
        style={{ animationDelay: '180ms' }}
      />
      <line
        x1="184"
        y1="74"
        x2="184"
        y2="92"
        stroke="#f6f2e9"
        strokeOpacity="0.5"
        strokeWidth="1.1"
      />
      <circle
        cx="184"
        cy="97"
        r="5.5"
        fill="#c44f1e"
        className="wp-trail-step"
        style={{ animationDelay: '220ms' }}
      />
      {[
        { cx: 298, cy: 156, delay: '140ms' },
        { cx: 274, cy: 149, delay: '220ms' },
        { cx: 252, cy: 153, delay: '300ms' },
        { cx: 229, cy: 146, delay: '380ms' },
      ].map((step, i) => (
        <g
          key={i}
          className="wp-trail-step"
          style={{ animationDelay: step.delay }}
          fill="#f6f2e9"
          fillOpacity={0.28 + i * 0.1}
        >
          <ellipse cx={step.cx} cy={step.cy} rx="3.4" ry="2.4" />
          <circle cx={step.cx - 3.2} cy={step.cy - 2.6} r="1.1" />
          <circle cx={step.cx - 0.6} cy={step.cy - 3.6} r="1.1" />
          <circle cx={step.cx + 2.2} cy={step.cy - 2.8} r="1.1" />
        </g>
      ))}
    </svg>
  )
}

export default function ShelterLoginPage() {
  const {
    status,
    isAuthenticated,
    isCognitoConfigured,
    authMessage,
    signIn,
    completeNewPassword,
    submitMfaCode,
    cancelChallenge,
    clearAuthMessage,
  } = useShelterAuth()
  const navigate = useNavigate()

  const [step, setStep] = useState<'credentials' | 'new_password' | 'mfa'>('credentials')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmNewPassword, setConfirmNewPassword] = useState('')
  const [mfaCode, setMfaCode] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [unconfirmedEmail, setUnconfirmedEmail] = useState<string | null>(null)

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

  const handleOutcome = (outcome: Awaited<ReturnType<typeof signIn>>) => {
    setUnconfirmedEmail(null)
    if (outcome.status === 'signed_in') {
      navigate('/shelter')
      return
    }
    if (outcome.status === 'new_password_required') {
      setStep('new_password')
      setPassword('')
      setError(null)
      return
    }
    if (outcome.status === 'mfa_required') {
      setStep('mfa')
      setPassword('')
      setError(null)
      return
    }
    if (outcome.status === 'email_not_confirmed') {
      setUnconfirmedEmail(outcome.email)
      setError(outcome.message)
      return
    }
    setError(outcome.message)
  }

  const handleCredentialsSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    setUnconfirmedEmail(null)
    clearAuthMessage()
    if (!email.trim() || !password) {
      setError('Enter both your email address and password.')
      return
    }
    setSubmitting(true)
    const outcome = await signIn(email, password)
    setSubmitting(false)
    handleOutcome(outcome)
  }

  const handleNewPasswordSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    if (newPassword !== confirmNewPassword) {
      setError('New passwords do not match.')
      return
    }
    setSubmitting(true)
    const outcome = await completeNewPassword(newPassword)
    setSubmitting(false)
    handleOutcome(outcome)
  }

  const handleMfaSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    setSubmitting(true)
    const outcome = await submitMfaCode(mfaCode)
    setSubmitting(false)
    handleOutcome(outcome)
  }

  const handleBackToSignIn = () => {
    cancelChallenge()
    setStep('credentials')
    setNewPassword('')
    setConfirmNewPassword('')
    setMfaCode('')
    setError(null)
  }

  const displayError = error ?? authMessage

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

        <div className="my-10 space-y-8 lg:my-0">
          <QuietShelterIllustration />
          <div className="max-w-sm space-y-3">
            <h2 className="font-editorial m-0 text-3xl font-normal leading-[1.15] text-ivory-50 md:text-[2.15rem]">
              Calm coordination for every animal brought in from the cold.
            </h2>
            <p className="m-0 text-sm leading-relaxed text-ivory-100/78">
              Review incoming rescue reports, inspect sanitised photographs, update progress, and
              manage winter supplies from one focused workspace.
            </p>
          </div>
        </div>

        <p className="m-0 text-xs text-ivory-100/60">Email-verified shelter account access</p>
      </aside>

      {/* Right Auth Surface */}
      <main className="wp-shelter-enter flex flex-col justify-between gap-6 px-6 py-7 sm:px-12 md:py-8 lg:col-span-7 lg:px-20 lg:py-9">
        <div className="flex items-center justify-between">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-charcoal-600 no-underline transition-colors hover:text-forest-900"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Return to WarmPaws
          </Link>
        </div>

        <div className="mx-auto w-full max-w-md py-2">
          <p className="m-0 text-xs font-semibold uppercase tracking-[0.16em] text-forest-700">
            Shelter Portal
          </p>

          <h1 className="font-editorial m-0 mt-2 text-[clamp(2.1rem,4vw,3rem)] font-normal leading-[1.08] text-charcoal-900">
            {step === 'new_password'
              ? 'Set your new password'
              : step === 'mfa'
                ? 'Verify sign-in code'
                : 'Sign in to your shelter account'}
          </h1>
          <p className="mb-0 mt-2.5 text-sm leading-relaxed text-charcoal-600">
            {step === 'new_password'
              ? 'Choose a permanent password to activate your account and continue.'
              : step === 'mfa'
                ? 'Enter the 6-digit verification code from your authenticator app.'
                : 'Access your rescue queue, manage animal cases and update your shelter resources.'}
          </p>

          {!isCognitoConfigured && (
            <div
              role="status"
              className="mt-5 rounded-xl border border-ice-200 bg-ice-50 px-4 py-3 text-sm text-ice-900"
            >
              {env.cognito.hasInvalidConfig
                ? 'Cognito authentication settings are invalid. Verify VITE_COGNITO_REGION, VITE_COGNITO_USER_POOL_ID, and VITE_COGNITO_APP_CLIENT_ID.'
                : 'Shelter authentication is not configured yet. Set VITE_COGNITO_REGION, VITE_COGNITO_USER_POOL_ID, and VITE_COGNITO_APP_CLIENT_ID to connect.'}
            </div>
          )}

          {step === 'credentials' && (
            <form onSubmit={handleCredentialsSubmit} noValidate className="mt-6 space-y-4">
              <div>
                <label
                  htmlFor="shelter-email"
                  className="block text-sm font-medium text-charcoal-800"
                >
                  Work email
                </label>
                <input
                  id="shelter-email"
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
                  htmlFor="shelter-password"
                  className="block text-sm font-medium text-charcoal-800"
                >
                  Password
                </label>
                <div className="relative mt-1.5">
                  <input
                    id="shelter-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value)
                      if (error) setError(null)
                    }}
                    placeholder="Enter your password"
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
              </div>

              {displayError && (
                <div
                  role="alert"
                  className="space-y-2 border-l-2 border-rescue-600 bg-rescue-50 px-3.5 py-2.5 text-sm font-medium text-rescue-900"
                >
                  <p className="m-0">{displayError}</p>
                  {unconfirmedEmail && (
                    <Link
                      to="/shelter/register"
                      state={{ confirmEmail: unconfirmedEmail }}
                      className="inline-block text-xs font-semibold text-forest-800 underline"
                    >
                      Enter confirmation code or resend email
                    </Link>
                  )}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting || !isCognitoConfigured}
                className="inline-flex min-h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-forest-800 px-6 py-3 text-sm font-semibold text-ivory-50 transition-colors hover:bg-forest-900 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {submitting ? 'Signing in…' : 'Sign in to Shelter Portal'}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </form>
          )}

          {step === 'new_password' && (
            <form onSubmit={handleNewPasswordSubmit} noValidate className="mt-6 space-y-4">
              <div>
                <label
                  htmlFor="new-shelter-password"
                  className="block text-sm font-medium text-charcoal-800"
                >
                  New password
                </label>
                <div className="relative mt-1.5">
                  <input
                    id="new-shelter-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={newPassword}
                    onChange={(e) => {
                      setNewPassword(e.target.value)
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
                  Must include uppercase, lowercase, a number, and a symbol.
                </p>
              </div>

              <div>
                <label
                  htmlFor="confirm-new-password"
                  className="block text-sm font-medium text-charcoal-800"
                >
                  Confirm new password
                </label>
                <input
                  id="confirm-new-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={confirmNewPassword}
                  onChange={(e) => {
                    setConfirmNewPassword(e.target.value)
                    if (error) setError(null)
                  }}
                  placeholder="Re-enter your new password"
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
                disabled={submitting}
                className="inline-flex min-h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-forest-800 px-6 py-3 text-sm font-semibold text-ivory-50 transition-colors hover:bg-forest-900 disabled:opacity-60"
              >
                {submitting ? 'Updating password…' : 'Save password and continue'}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={handleBackToSignIn}
                className="w-full cursor-pointer border-0 bg-transparent py-2 text-xs font-medium text-charcoal-600 underline hover:text-charcoal-900"
              >
                Back to sign in
              </button>
            </form>
          )}

          {step === 'mfa' && (
            <form onSubmit={handleMfaSubmit} noValidate className="mt-6 space-y-4">
              <div>
                <label
                  htmlFor="shelter-mfa-code"
                  className="block text-sm font-medium text-charcoal-800"
                >
                  Authenticator code
                </label>
                <input
                  id="shelter-mfa-code"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={mfaCode}
                  onChange={(e) => {
                    setMfaCode(e.target.value.replace(/\D/g, '').slice(0, 6))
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
                disabled={submitting}
                className="inline-flex min-h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-forest-800 px-6 py-3 text-sm font-semibold text-ivory-50 transition-colors hover:bg-forest-900 disabled:opacity-60"
              >
                {submitting ? 'Verifying…' : 'Verify and sign in'}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={handleBackToSignIn}
                className="w-full cursor-pointer border-0 bg-transparent py-2 text-xs font-medium text-charcoal-600 underline hover:text-charcoal-900"
              >
                Back to sign in
              </button>
            </form>
          )}

          <div className="mt-7 border-t hairline-rule pt-5 text-sm text-charcoal-700">
            New to WarmPaws?{' '}
            <Link
              to="/shelter/register"
              className="font-semibold text-forest-800 no-underline hover:text-rescue-600 hover:underline"
            >
              Create a shelter account
            </Link>
          </div>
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
