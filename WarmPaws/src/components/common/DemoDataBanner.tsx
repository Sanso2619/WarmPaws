import { useWarmPawsStore } from '@/services/dataStore'

interface DemoDataBannerProps {
  demoCount: number
  label: string
  onViewSampleArea?: () => void
}

/**
 * Quiet control allowing visitors to show or hide seeded sample entries
 * without confusing them with newly submitted reports.
 */
export function DemoDataBanner({ demoCount, label, onViewSampleArea }: DemoDataBannerProps) {
  const { showSampleData, setShowSampleData } = useWarmPawsStore()

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-charcoal-900/10 bg-ivory-50/90 px-4 py-2.5 text-xs text-charcoal-600">
      <p className="m-0">
        {demoCount} sample {label} (New Delhi / NCR) are kept visually distinct from submitted
        entries.
      </p>

      <div className="flex flex-wrap items-center gap-4">
        {showSampleData && onViewSampleArea && (
          <button
            type="button"
            onClick={onViewSampleArea}
            className="cursor-pointer border-0 bg-transparent p-0 text-xs font-medium text-forest-800 underline underline-offset-2 hover:text-rescue-600"
          >
            View sample area
          </button>
        )}
        <label className="inline-flex cursor-pointer items-center gap-2 font-medium text-charcoal-800">
          <input
            type="checkbox"
            checked={showSampleData}
            onChange={(e) => setShowSampleData(e.target.checked)}
            className="h-3.5 w-3.5 accent-forest-800"
          />
          <span>Show sample entries</span>
        </label>
      </div>
    </div>
  )
}
