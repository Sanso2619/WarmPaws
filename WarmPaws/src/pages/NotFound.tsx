import { Link } from 'react-router-dom'

export default function NotFound() {
  return (
    <section aria-labelledby="page-title" className="rounded-lg bg-white p-6 ring-1 ring-paw-200">
      <h1 id="page-title" className="m-0 text-2xl font-bold text-paw-900">
        Page not found
      </h1>
      <p className="mt-2 text-slate-700">That page does not exist.</p>
      <Link to="/citizen" className="mt-4 inline-block text-paw-700 underline">
        Go to the citizen home
      </Link>
    </section>
  )
}
