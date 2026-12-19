import { Link, Navigate, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { LogOut } from 'lucide-react'
import { useShelterAuth } from '@/services/shelterAuth'

const SHELTER_NAV = [
  { to: '/shelter', label: 'Dashboard', end: true },
  { to: '/shelter/cases', label: 'Rescue Cases', end: false },
  { to: '/shelter/resources', label: 'Resources', end: false },
  { to: '/shelter/insights', label: 'Area Insights', end: false },
] as const

function ShelterMark() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      className="h-6 w-6 shrink-0"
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

export default function ShelterLayout() {
  const { status, session, isAuthenticated, signOut } = useShelterAuth()
  const navigate = useNavigate()
  const { pathname } = useLocation()

  if (status === 'loading') {
    return (
      <div className="flex min-h-svh items-center justify-center bg-ivory-100 px-6 text-sm text-charcoal-600">
        Verifying your shelter session…
      </div>
    )
  }

  if (!isAuthenticated || !session) {
    return <Navigate to="/shelter/login" replace />
  }

  const handleLogout = () => {
    signOut()
    navigate('/')
  }

  return (
    <div className="flex min-h-svh flex-col bg-ivory-100 text-charcoal-900">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:rounded-md focus:bg-ivory-50 focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:shadow"
      >
        Skip to main content
      </a>

      {/* Clean, minimal Shelter Portal header — only operational links */}
      <header className="sticky top-0 z-40 border-b border-ivory-100/12 bg-forest-900 text-ivory-50">
        <div className="mx-auto flex w-full max-w-6xl min-w-0 flex-nowrap items-center justify-between gap-4 px-5 py-3 md:px-8">
          <Link
            to="/shelter"
            className="inline-flex shrink-0 items-center gap-2 text-ivory-50 whitespace-nowrap no-underline"
          >
            <ShelterMark />
            <span className="font-editorial text-xl font-medium tracking-tight">WarmPaws</span>
          </Link>

          <nav
            aria-label="Shelter navigation"
            className="no-scrollbar flex min-w-0 flex-1 flex-nowrap items-center gap-1 overflow-x-auto md:justify-center md:gap-2"
          >
            {SHELTER_NAV.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  [
                    'shrink-0 whitespace-nowrap border-b-2 px-3 py-1.5 text-[13px] font-medium no-underline transition-colors',
                    isActive
                      ? 'border-rescue-500 text-ivory-50'
                      : 'border-transparent text-ivory-100/72 hover:text-ivory-50',
                  ].join(' ')
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>

          <div className="flex shrink-0 items-center gap-3">
            {session.email && (
              <span
                className="hidden max-w-[180px] truncate text-xs text-ivory-100/70 lg:inline"
                title={session.email}
              >
                {session.email}
              </span>
            )}
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex min-h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-ivory-100/22 bg-transparent px-3 py-1 text-xs font-medium whitespace-nowrap text-ivory-50 transition-colors hover:bg-forest-800"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              Logout
            </button>
          </div>
        </div>
      </header>

      <main
        key={pathname}
        id="main"
        className="wp-shelter-enter mx-auto w-full max-w-6xl min-w-0 flex-1 px-5 py-9 md:px-8 md:py-12"
      >
        <Outlet />
      </main>

      <footer className="border-t hairline-rule px-5 py-5 text-xs text-charcoal-500 md:px-8">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2">
          <span>{session.shelterName ?? session.email ?? 'Verified shelter'}</span>
          <span>WarmPaws Shelter Operations</span>
        </div>
      </footer>
    </div>
  )
}
