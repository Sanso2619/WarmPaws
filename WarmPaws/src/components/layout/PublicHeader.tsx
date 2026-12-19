import { Link, NavLink } from 'react-router-dom'
import { ArrowRight, Lock } from 'lucide-react'

const PRIMARY_LINKS = [
  { to: '/', label: 'Home' },
  { to: '/how-it-works', label: 'How It Works' },
  { to: '/explore', label: 'Explore' },
  { to: '/safety', label: 'Winter Safety' },
] as const

interface PublicHeaderProps {
  /** Use 'overlay' on the cinematic landing page before scrolling past the story. */
  variant?: 'solid' | 'overlay'
  /** Whether the overlay header has scrolled into the warm-ivory content area. */
  scrolled?: boolean
}

function WarmPawsMark() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      className="h-7 w-7 shrink-0"
      aria-hidden="true"
    >
      <rect width="64" height="64" rx="14" fill="#1f3b32" />
      <g fill="#f6f2e9">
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

export default function PublicHeader({
  variant = 'solid',
  scrolled = false,
}: PublicHeaderProps) {
  const isOverlayDark = variant === 'overlay' && !scrolled

  const linkClass = ({ isActive }: { isActive: boolean }) =>
    [
      'shrink-0 rounded-full px-2.5 py-1.5 text-[13px] font-medium whitespace-nowrap no-underline transition-colors xl:px-3',
      isOverlayDark
        ? isActive
          ? 'bg-ivory-50/20 text-ivory-50 ring-1 ring-ivory-50/25'
          : 'text-ivory-100/90 hover:bg-ivory-50/12 hover:text-ivory-50'
        : isActive
          ? 'bg-forest-100 text-forest-900 ring-1 ring-forest-200'
          : 'text-charcoal-700 hover:bg-ivory-200 hover:text-charcoal-900',
    ].join(' ')

  return (
    <header
      style={{
        transform: 'translate3d(0, 0, 0)',
        WebkitTransform: 'translate3d(0, 0, 0)',
        zIndex: 9999,
      }}
      className={[
        variant === 'overlay' ? 'fixed inset-x-0 top-0' : 'sticky top-0',
        'isolate w-full border-b transition-colors duration-300',
        isOverlayDark
          ? 'border-ivory-100/18 bg-[#0f1a22]/90 text-ivory-50 backdrop-blur-md'
          : 'border-charcoal-900/12 bg-ivory-50/98 text-charcoal-900 shadow-[0_1px_12px_rgba(18,21,20,0.06)] backdrop-blur-md',
      ].join(' ')}
    >
      <div className="mx-auto flex w-full max-w-7xl min-w-0 flex-nowrap items-center justify-between gap-3 px-4 py-3 md:px-6 lg:gap-4 lg:px-8">
        {/* WarmPaws Logo */}
        <Link
          to="/"
          className={[
            'inline-flex shrink-0 items-center gap-2 whitespace-nowrap no-underline',
            isOverlayDark ? 'text-ivory-50' : 'text-forest-900',
          ].join(' ')}
        >
          <WarmPawsMark />
          <span className="font-editorial text-xl font-medium tracking-tight sm:text-2xl">
            WarmPaws
          </span>
        </Link>

        {/* All navigation links directly inline beside WarmPaws — no hamburger toggle bar */}
        <nav
          aria-label="Primary navigation"
          className="no-scrollbar flex min-w-0 flex-1 flex-nowrap items-center justify-start gap-1 overflow-x-auto lg:justify-end xl:gap-1.5"
        >
          {PRIMARY_LINKS.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              title={item.to === '/explore' ? 'Explore / Community Protection' : undefined}
              className={linkClass}
            >
              {item.label}
            </NavLink>
          ))}

          <Link
            to="/report"
            className="mx-0.5 inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full bg-rescue-600 px-3.5 py-1.5 text-[13px] font-semibold whitespace-nowrap text-ivory-50 no-underline shadow-[0_2px_10px_rgba(196,79,30,0.28)] transition-colors hover:bg-rescue-700 xl:mx-1 xl:px-4"
          >
            Report an Animal
            <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          </Link>

          <NavLink to="/track" className={linkClass}>
            Track a Report
          </NavLink>

          <span
            aria-hidden="true"
            className={[
              'mx-0.5 h-4 w-px shrink-0 xl:mx-1',
              isOverlayDark ? 'bg-ivory-100/25' : 'bg-charcoal-900/15',
            ].join(' ')}
          />

          <NavLink
            to="/shelter/login"
            className={({ isActive }) =>
              [
                'inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px] font-semibold whitespace-nowrap no-underline transition-colors xl:px-3.5',
                isOverlayDark
                  ? isActive
                    ? 'border-ivory-50 bg-ivory-50 text-forest-900'
                    : 'border-ivory-100/40 bg-ivory-50/10 text-ivory-50 hover:bg-ivory-50/20'
                  : isActive
                    ? 'border-forest-800 bg-forest-800 text-ivory-50'
                    : 'border-forest-800/30 bg-ivory-100 text-forest-900 hover:bg-forest-100',
              ].join(' ')
            }
          >
            <Lock className="h-3.5 w-3.5 shrink-0 opacity-85" aria-hidden="true" />
            Shelter Login
          </NavLink>
        </nav>
      </div>
    </header>
  )
}
