/** Secondary editorial footer — primary navigation lives in PublicHeader. */
export default function PublicFooter() {
  return (
    <footer className="border-t hairline-rule bg-forest-900 px-5 py-12 text-ivory-100 md:px-8">
      <div className="mx-auto grid max-w-6xl gap-8 md:grid-cols-12 md:items-start">
        <div className="md:col-span-5">
          <div className="font-editorial text-3xl font-normal text-ivory-50">WarmPaws</div>
          <p className="mb-0 mt-2 max-w-sm text-sm leading-relaxed text-ivory-100/80">
            Community-powered winter animal rescue and protection.
          </p>
        </div>

        <div className="space-y-1.5 text-sm md:col-span-3">
          <h2 className="m-0 text-xs font-semibold uppercase tracking-[0.14em] text-ivory-100/65">
            About
          </h2>
          <p className="m-0 leading-relaxed text-ivory-100/80">
            Helping residents report vulnerable animals quickly and helping local shelters respond
            with care during winter.
          </p>
        </div>

        <div className="space-y-1.5 text-sm md:col-span-4">
          <h2 className="m-0 text-xs font-semibold uppercase tracking-[0.14em] text-ivory-100/65">
            Privacy &amp; Safety
          </h2>
          <p className="m-0 leading-relaxed text-ivory-100/80">
            Optional callback notes and internal shelter notes stay private and are never shown on
            public tracking pages.
          </p>
        </div>
      </div>

      <div className="mx-auto mt-10 flex max-w-6xl flex-wrap items-center justify-between gap-2 border-t border-ivory-100/15 pt-5 text-xs text-ivory-100/65">
        <span>© {new Date().getFullYear()} WarmPaws</span>
        <span>Community-powered winter animal rescue and protection</span>
      </div>
    </footer>
  )
}
