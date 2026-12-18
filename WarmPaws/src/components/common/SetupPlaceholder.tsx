interface SetupPlaceholderProps {
  title: string
  description: string
}

// Temporary stand-in used by route pages until their real UI is built.
export default function SetupPlaceholder({
  title,
  description,
}: SetupPlaceholderProps) {
  return (
    <section aria-labelledby="page-title" className="rounded-lg bg-white p-6 ring-1 ring-paw-200">
      <h1 id="page-title" className="m-0 text-2xl font-bold text-paw-900">
        {title}
      </h1>
      <p className="mt-2 text-slate-700">{description}</p>
      <p className="mt-4 inline-block rounded-md bg-paw-100 px-3 py-1 text-sm text-paw-900">
        Placeholder: this screen is not implemented yet.
      </p>
    </section>
  )
}
