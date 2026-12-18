import { Link, Outlet } from 'react-router-dom'
import DemoRoleSwitcher from '@/components/layout/DemoRoleSwitcher'
import { describeDataSource } from '@/config/env'

export default function AppLayout() {
  return (
    <div className="flex min-h-svh flex-col">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-md focus:bg-white focus:px-3 focus:py-2"
      >
        Skip to main content
      </a>

      <header className="border-b border-paw-200 bg-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-4 py-3">
          <Link to="/" className="flex flex-col no-underline">
            <span className="text-xl font-bold text-paw-700">WarmPaws</span>
            <span className="text-xs text-slate-600">
              Predictive, Community-Powered Winter Animal Protection
            </span>
          </Link>
          <DemoRoleSwitcher />
        </div>
      </header>

      <main id="main" className="mx-auto w-full max-w-5xl flex-1 px-4 py-6">
        <Outlet />
      </main>

      <footer className="border-t border-paw-200 bg-white">
        <p className="mx-auto max-w-5xl px-4 py-3 text-xs text-slate-600">
          Data source: {describeDataSource()}. Demo build: no real rescue
          partners, volunteers or alerts are connected.
        </p>
      </footer>
    </div>
  )
}
