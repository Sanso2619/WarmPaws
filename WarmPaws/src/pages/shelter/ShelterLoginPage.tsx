import { useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Eye, EyeOff } from 'lucide-react'
import { useWarmPawsStore } from '@/services/dataStore'
import { DEMO_SHELTER_ACCESS, useShelterAuth } from '@/services/shelterAuth'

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
  const { isAuthenticated, registeredSheltersCount, signIn, signUp } = useShelterAuth()
  const { showSampleData } = useWarmPawsStore()
  const navigate = useNavigate()

  // When sample data is hidden and no shelter account has been created yet,
  // default straight to Shelter Sign Up so the team isn't blocked on a blank login.
  const [mode, setMode] = useState<'signin' | 'signup'>(() =>
    !showSampleData && registeredSheltersCount === 0 ? 'signup' : 'signin',
  )

  const [shelterName, setShelterName] = useState('')
  const [code, setCode] = useState('')
  const [passphrase, setPassphrase] = useState('')
  const [confirmPassphrase, setConfirmPassphrase] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (isAuthenticated) {
    return <Navigate to="/shelter" replace />
  }

  const switchMode = (nextMode: 'signin' | 'signup') => {
    setMode(nextMode)
    setError(null)
  }

  const handleSignIn = (e: FormEvent) => {
    e.preventDefault()
    if (!code.trim() || !passphrase.trim()) {
      setError('Please enter both your organisation code and passphrase.')
      return
    }
    const result = signIn(code, passphrase)
    if (!result.ok) {
      setError(result.error ?? 'Unable to sign in.')
      return
    }
    navigate('/shelter')
  }

  const handleSignUp = (e: FormEvent) => {
    e.preventDefault()
    if (passphrase !== confirmPassphrase) {
      setError('Passphrases do not match.')
      return
    }
    const result = signUp({ shelterName, code, passphrase })
    if (!result.ok) {
      setError(result.error ?? 'Unable to register shelter.')
      return
    }
    navigate('/shelter')
  }

  const handleFillSampleAccess = () => {
    setMode('signin')
    setCode(DEMO_SHELTER_ACCESS.code)
    setPassphrase(DEMO_SHELTER_ACCESS.passphrase)
    setError(null)
  }

  const isSignUp = mode === 'signup'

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
              Review incoming rescue reports, inspect submitted photographs, update progress, and
              manage winter supplies from one focused workspace.
            </p>
          </div>
        </div>

        <p className="m-0 text-xs text-ivory-100/60">Authorised rescue organisation access</p>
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
            {isSignUp ? 'Register your shelter' : 'Sign in to your team'}
          </h1>
          <p className="mb-0 mt-2.5 text-sm leading-relaxed text-charcoal-600">
            {isSignUp
              ? 'Create a shelter account to start reviewing incoming rescue reports and managing supplies.'
              : 'Use your organisation code and passphrase to open the rescue queue and case details.'}
          </p>

          {/* Subtle underline mode toggle */}
          <div
            role="tablist"
            aria-label="Shelter access mode"
            className="mt-6 flex gap-6 border-b hairline-rule"
          >
            <button
              type="button"
              role="tab"
              aria-selected={!isSignUp}
              onClick={() => switchMode('signin')}
              className={[
                'cursor-pointer border-0 border-b-2 bg-transparent pb-2.5 text-sm font-semibold transition-colors',
                !isSignUp
                  ? 'border-forest-800 text-forest-900'
                  : 'border-transparent text-charcoal-500 hover:text-charcoal-900',
              ].join(' ')}
            >
              Sign in
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={isSignUp}
              onClick={() => switchMode('signup')}
              className={[
                'cursor-pointer border-0 border-b-2 bg-transparent pb-2.5 text-sm font-semibold transition-colors',
                isSignUp
                  ? 'border-forest-800 text-forest-900'
                  : 'border-transparent text-charcoal-500 hover:text-charcoal-900',
              ].join(' ')}
            >
              Register shelter
            </button>
          </div>

          <form
            onSubmit={isSignUp ? handleSignUp : handleSignIn}
            noValidate
            className="mt-5 space-y-4"
          >
            {isSignUp && (
              <div>
                <label
                  htmlFor="shelter-name"
                  className="block text-sm font-medium text-charcoal-800"
                >
                  Shelter / organisation name
                </label>
                <input
                  id="shelter-name"
                  type="text"
                  autoComplete="organization"
                  value={shelterName}
                  onChange={(e) => {
                    setShelterName(e.target.value)
                    if (error) setError(null)
                  }}
                  placeholder="e.g. Green Haven Animal Rescue"
                  className="mt-1.5 min-h-12 w-full rounded-lg border border-charcoal-900/20 bg-ivory-50 px-4 py-3 text-sm text-charcoal-900 placeholder:text-charcoal-400 focus:border-forest-800 focus:outline-none focus:ring-2 focus:ring-forest-800/20"
                />
              </div>
            )}

            <div>
              <label
                htmlFor="shelter-code"
                className="block text-sm font-medium text-charcoal-800"
              >
                Organisation code
              </label>
              <input
                id="shelter-code"
                type="text"
                autoComplete="username"
                value={code}
                onChange={(e) => {
                  setCode(e.target.value)
                  if (error) setError(null)
                }}
                placeholder={isSignUp ? 'e.g. GREEN-HAVEN-01' : 'e.g. WP-SHELTER-01'}
                className="mt-1.5 min-h-12 w-full rounded-lg border border-charcoal-900/20 bg-ivory-50 px-4 py-3 font-mono text-sm uppercase text-charcoal-900 placeholder:font-sans placeholder:normal-case placeholder:text-charcoal-400 focus:border-forest-800 focus:outline-none focus:ring-2 focus:ring-forest-800/20"
              />
            </div>

            <div>
              <label
                htmlFor="shelter-passphrase"
                className="block text-sm font-medium text-charcoal-800"
              >
                Passphrase
              </label>
              <div className="relative mt-1.5">
                <input
                  id="shelter-passphrase"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={isSignUp ? 'new-password' : 'current-password'}
                  value={passphrase}
                  onChange={(e) => {
                    setPassphrase(e.target.value)
                    if (error) setError(null)
                  }}
                  placeholder={isSignUp ? 'At least 4 characters' : 'Enter your passphrase'}
                  className="min-h-12 w-full rounded-lg border border-charcoal-900/20 bg-ivory-50 py-3 pl-4 pr-12 text-sm text-charcoal-900 placeholder:text-charcoal-400 focus:border-forest-800 focus:outline-none focus:ring-2 focus:ring-forest-800/20"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide passphrase' : 'Show passphrase'}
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

            {isSignUp && (
              <div>
                <label
                  htmlFor="shelter-confirm-passphrase"
                  className="block text-sm font-medium text-charcoal-800"
                >
                  Confirm passphrase
                </label>
                <input
                  id="shelter-confirm-passphrase"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={confirmPassphrase}
                  onChange={(e) => {
                    setConfirmPassphrase(e.target.value)
                    if (error) setError(null)
                  }}
                  placeholder="Re-enter your passphrase"
                  className="mt-1.5 min-h-12 w-full rounded-lg border border-charcoal-900/20 bg-ivory-50 px-4 py-3 text-sm text-charcoal-900 placeholder:text-charcoal-400 focus:border-forest-800 focus:outline-none focus:ring-2 focus:ring-forest-800/20"
                />
              </div>
            )}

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
              className="inline-flex min-h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-forest-800 px-6 py-3 text-sm font-semibold text-ivory-50 transition-colors hover:bg-forest-900"
            >
              {isSignUp ? 'Create shelter account' : 'Sign in to Shelter Portal'}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </form>

          {showSampleData && (
            <div className="mt-7 flex flex-wrap items-center justify-between gap-2 border-t hairline-rule pt-4 text-xs text-charcoal-600">
              <span>
                Sample login:{' '}
                <code className="font-mono text-charcoal-900">{DEMO_SHELTER_ACCESS.code}</code> /{' '}
                <code className="font-mono text-charcoal-900">{DEMO_SHELTER_ACCESS.passphrase}</code>
              </span>
              <button
                type="button"
                onClick={handleFillSampleAccess}
                className="cursor-pointer border-0 bg-transparent p-0 font-semibold text-forest-800 underline underline-offset-2 hover:text-rescue-600"
              >
                Use sample login
              </button>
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
