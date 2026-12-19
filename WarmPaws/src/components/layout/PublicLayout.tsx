import { Outlet } from 'react-router-dom'
import PublicHeader from '@/components/layout/PublicHeader'
import PublicFooter from '@/components/layout/PublicFooter'

export default function PublicLayout() {
  return (
    <div className="flex min-h-svh flex-col bg-ivory-100 text-charcoal-900">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:rounded-md focus:bg-ivory-50 focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:shadow"
      >
        Skip to main content
      </a>

      <PublicHeader variant="solid" />

      <main id="main" className="mx-auto w-full max-w-6xl min-w-0 flex-1 px-5 py-10 md:px-8 md:py-14">
        <Outlet />
      </main>

      <PublicFooter />
    </div>
  )
}
