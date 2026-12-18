import { Link } from 'react-router-dom'

export default function NotFound() {
  return (
    <section
      aria-labelledby="page-title"
      className="mx-auto max-w-lg rounded-lg border hairline-rule bg-ivory-50 p-8 text-center"
    >
      <p className="m-0 text-[11px] font-semibold uppercase tracking-[0.2em] text-rescue-600">
        404
      </p>
      <h1 id="page-title" className="font-editorial m-0 mt-2 text-3xl font-normal text-charcoal-900">
        Page not found
      </h1>
      <p className="mt-3 text-sm text-charcoal-600">
        That route does not exist in WarmPaws.
      </p>
      <div className="mt-6 flex justify-center gap-3">
        <Link
          to="/"
          className="rounded-full bg-forest-800 px-5 py-2 text-xs font-semibold text-ivory-50 no-underline hover:bg-forest-900"
        >
          Back to story
        </Link>
        <Link
          to="/citizen"
          className="rounded-full border hairline-rule bg-ivory-100 px-5 py-2 text-xs font-medium text-charcoal-800 no-underline hover:bg-ivory-200"
        >
          Open Rescue
        </Link>
      </div>
    </section>
  )
}
