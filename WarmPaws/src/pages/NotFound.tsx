import { Link } from 'react-router-dom'

export default function NotFound() {
  return (
    <section
      aria-labelledby="page-title"
      className="mx-auto max-w-lg rounded-2xl border hairline-rule bg-ivory-50 p-10 text-center"
    >
      <p className="m-0 text-xs font-semibold uppercase tracking-[0.18em] text-rescue-600">
        404
      </p>
      <h1 id="page-title" className="font-editorial m-0 mt-2 text-3xl font-normal text-charcoal-900">
        Page not found
      </h1>
      <p className="mt-3 text-sm leading-relaxed text-charcoal-600">
        That page does not exist. You can return home or report an animal directly.
      </p>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        <Link
          to="/"
          className="inline-flex min-h-11 items-center rounded-full bg-forest-800 px-5 py-2.5 text-sm font-semibold text-ivory-50 no-underline hover:bg-forest-900"
        >
          Go Home
        </Link>
        <Link
          to="/report"
          className="inline-flex min-h-11 items-center rounded-full border hairline-rule bg-ivory-100 px-5 py-2.5 text-sm font-medium text-charcoal-800 no-underline hover:bg-ivory-200"
        >
          Report an Animal
        </Link>
      </div>
    </section>
  )
}
