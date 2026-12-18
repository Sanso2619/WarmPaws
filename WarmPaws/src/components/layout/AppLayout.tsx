import { useState } from 'react'
import { Link, Outlet } from 'react-router-dom'
import { ArrowRight, Menu, X } from 'lucide-react'
import DemoRoleSwitcher from '@/components/layout/DemoRoleSwitcher'

export default function AppLayout() {
  const [menuOpen, setMenuOpen] = useState(false)

  return (
    <div className="flex min-h-svh flex-col bg-ivory-100 text-charcoal-900">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:rounded-md focus:bg-ivory-50 focus:px-3.5 py-2 focus:text-sm focus:font-medium focus:shadow"
      >
        Skip to main content
      </a>

      <header className="sticky top-0 z-30 border-b hairline-rule bg-ivory-100/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-3.5 md:px-8">
          <div className="flex items-center gap-3">
            <Link
              to="/"
              onClick={() => setMenuOpen(false)}
              className="flex items-baseline gap-2 no-underline"
            >
              <span className="font-editorial text-2xl font-medium tracking-tight text-forest-900">
                WarmPaws
              </span>
            </Link>
            <span className="hidden rounded-full border border-charcoal-900/15 bg-ivory-50 px-2.5 py-0.5 text-[11px] font-medium text-charcoal-700 sm:inline-block">
              Demo preview
            </span>
          </div>

          {/* Desktop navigation */}
          <div className="hidden items-center gap-4 md:flex">
            <DemoRoleSwitcher />
            <span className="h-5 w-px bg-charcoal-900/15" aria-hidden="true" />
            <Link
              to="/"
              className="text-[13px] font-medium text-charcoal-500 no-underline transition-colors hover:text-forest-800"
            >
              Story
            </Link>
            <Link
              to="/citizen"
              className="inline-flex items-center gap-1.5 rounded-full bg-rescue-600 px-4 py-2 text-[13px] font-semibold text-ivory-50 no-underline transition-colors hover:bg-rescue-700"
            >
              Report animal
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>

          {/* Mobile actions */}
          <div className="flex items-center gap-2 md:hidden">
            <Link
              to="/citizen"
              onClick={() => setMenuOpen(false)}
              className="inline-flex items-center rounded-full bg-rescue-600 px-3.5 py-1.5 text-xs font-semibold text-ivory-50 no-underline hover:bg-rescue-700"
            >
              Report
            </Link>
            <button
              type="button"
              onClick={() => setMenuOpen((prev) => !prev)}
              aria-expanded={menuOpen}
              aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border hairline-rule bg-ivory-50 text-charcoal-900"
            >
              {menuOpen ? <X className="h-4 w-4" aria-hidden="true" /> : <Menu className="h-4 w-4" aria-hidden="true" />}
            </button>
          </div>
        </div>

        {/* Mobile navigation drawer */}
        {menuOpen && (
          <div className="border-t hairline-rule bg-ivory-50 px-5 py-4 md:hidden">
            <DemoRoleSwitcher orientation="column" onNavigate={() => setMenuOpen(false)} />
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t hairline-rule pt-3 text-sm">
              <Link
                to="/"
                onClick={() => setMenuOpen(false)}
                className="font-medium text-charcoal-700 no-underline hover:text-forest-800"
              >
                Winter story
              </Link>
              <Link
                to="/status"
                onClick={() => setMenuOpen(false)}
                className="text-charcoal-500 no-underline hover:text-forest-800"
              >
                System status
              </Link>
            </div>
          </div>
        )}
      </header>

      <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-5 py-8 md:px-8 md:py-12">
        <Outlet />
      </main>

      <footer className="border-t hairline-rule bg-ivory-200/60">
        <div className="mx-auto flex max-w-6xl flex-col justify-between gap-4 px-5 py-6 text-xs leading-relaxed text-charcoal-600 sm:flex-row sm:items-center md:px-8">
          <p className="m-0 max-w-xl">
            WarmPaws runs in demo mode with browser-local storage. No real rescue teams, NGOs, or
            emergency alerts are dispatched.
          </p>
          <div className="flex flex-wrap items-center gap-5">
            <Link to="/" className="font-medium text-charcoal-700 no-underline hover:text-forest-800 hover:underline">
              Winter story
            </Link>
            <Link to="/status" className="font-medium text-charcoal-700 no-underline hover:text-forest-800 hover:underline">
              System status
            </Link>
          </div>
        </div>
      </footer>
    </div>
  )
}
