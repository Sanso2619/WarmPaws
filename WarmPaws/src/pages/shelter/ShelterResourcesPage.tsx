import { Minus, Plus } from 'lucide-react'
import { useWarmPawsStore } from '@/services/dataStore'

export default function ShelterResourcesPage() {
  const { shelterResources, updateShelterResource } = useWarmPawsStore()
  const shortages = shelterResources.filter((r) => r.quantity < r.target)

  return (
    <div className="space-y-10">
      <header className="flex flex-col justify-between gap-3 border-b hairline-rule pb-7 md:flex-row md:items-end">
        <div className="max-w-2xl">
          <p className="m-0 text-xs font-semibold uppercase tracking-[0.14em] text-forest-700">
            Resources
          </p>
          <h1 className="font-editorial m-0 mt-1.5 text-[clamp(2rem,3.6vw,2.9rem)] font-normal leading-[1.08] text-charcoal-900">
            Supplies &amp; readiness
          </h1>
          <p className="mb-0 mt-2 text-sm leading-relaxed text-charcoal-600">
            Adjust blankets, shelter boxes, food, water, transport, and first-aid kits in real
            time so dispatch stays prepared.
          </p>
        </div>

        {shortages.length > 0 && (
          <p className="m-0 border-l-2 border-rescue-600 pl-3 text-xs font-medium text-rescue-800">
            {shortages.length} item{shortages.length === 1 ? '' : 's'} below winter target
          </p>
        )}
      </header>

      {/* Open editorial supply ledger — flat hairline rows directly on warm ivory */}
      <ul className="m-0 list-none border-t border-charcoal-900/12 p-0">
        {shelterResources.map((item) => {
          const pct = Math.min(100, Math.round((item.quantity / Math.max(1, item.target)) * 100))
          const isLow = item.quantity < item.target * 0.6
          const deficit = Math.max(0, item.target - item.quantity)

          return (
            <li
              key={item.id}
              className={[
                'grid gap-4 border-b border-b-charcoal-900/12 py-6 md:grid-cols-12 md:items-center md:gap-6',
                isLow
                  ? 'border-l-[3px] border-l-rescue-600 pl-4'
                  : 'border-l-[3px] border-l-transparent pl-4',
              ].join(' ')}
            >
              <div className="md:col-span-5">
                <div className="flex flex-wrap items-baseline gap-2.5">
                  <h2 className="font-editorial m-0 text-2xl font-normal text-charcoal-900">
                    {item.label}
                  </h2>
                  {isLow && (
                    <span className="text-xs font-semibold text-rescue-700">
                      Short {deficit} {item.unit}
                    </span>
                  )}
                </div>
                {item.note && <p className="mb-0 mt-1 text-xs text-charcoal-500">{item.note}</p>}
              </div>

              <div className="space-y-1.5 md:col-span-4">
                <div className="flex justify-between text-xs text-charcoal-600">
                  <span>
                    {item.quantity} of {item.target} {item.unit}
                  </span>
                  <span className="font-mono">{pct}%</span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-ivory-300/70">
                  <div
                    className={[
                      'h-full rounded-full transition-all',
                      isLow ? 'bg-rescue-600' : 'bg-forest-800',
                    ].join(' ')}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>

              <div className="flex items-center justify-start gap-2 md:col-span-3 md:justify-end">
                <button
                  type="button"
                  aria-label={`Decrease ${item.label}`}
                  onClick={() => updateShelterResource(item.id, item.quantity - 1)}
                  className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border hairline-rule bg-ivory-50 text-charcoal-800 transition-colors hover:bg-ivory-200"
                >
                  <Minus className="h-4 w-4" aria-hidden="true" />
                </button>
                <span className="w-10 text-center font-mono text-base font-semibold tabular-nums text-charcoal-900">
                  {item.quantity}
                </span>
                <button
                  type="button"
                  aria-label={`Increase ${item.label}`}
                  onClick={() => updateShelterResource(item.id, item.quantity + 1)}
                  className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border hairline-rule bg-ivory-50 text-charcoal-800 transition-colors hover:bg-ivory-200"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
