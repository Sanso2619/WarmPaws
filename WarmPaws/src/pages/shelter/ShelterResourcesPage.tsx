import { useEffect, useState, type FormEvent } from 'react'
import { Minus, Plus, RefreshCw, Trash2 } from 'lucide-react'
import {
  formatShelterApiError,
  RESOURCE_CATEGORY_LABELS,
  type ShelterResourceCategory,
  type ShelterResourceView,
} from '@/services/shelterApi'
import { useShelterAuth } from '@/services/shelterAuth'

export default function ShelterResourcesPage() {
  const { shelterApi } = useShelterAuth()

  const [reloadSeq, setReloadSeq] = useState(0)
  const [loadedSeq, setLoadedSeq] = useState(-1)
  const [resources, setResources] = useState<ShelterResourceView[]>([])
  const [loadError, setLoadError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const loading = shelterApi.isConfigured && loadedSeq !== reloadSeq

  // Create resource form
  const [showCreate, setShowCreate] = useState(false)
  const [newLabel, setNewLabel] = useState('')
  const [newCategory, setNewCategory] = useState<ShelterResourceCategory>('warmth')
  const [newQty, setNewQty] = useState('0')
  const [newTarget, setNewTarget] = useState('10')
  const [newUnit, setNewUnit] = useState('units')
  const [newNote, setNewNote] = useState('')
  const [creating, setCreating] = useState(false)

  useEffect(() => {
    if (!shelterApi.isConfigured) return
    const controller = new AbortController()
    let active = true

    shelterApi.listResources(controller.signal).then((result) => {
      if (!active || controller.signal.aborted) return
      if (!result.ok) {
        setResources([])
        setLoadError(formatShelterApiError(result))
      } else {
        setResources(result.data.items)
        setLoadError(null)
      }
      setLoadedSeq(reloadSeq)
    })

    return () => {
      active = false
      controller.abort()
    }
  }, [shelterApi, reloadSeq])

  const handleAdjust = async (item: ShelterResourceView, delta: number) => {
    if (delta < 0 && item.quantity + delta < 0) return
    setBusyId(item.resourceId)
    setActionError(null)
    setFeedback(null)

    const result = await shelterApi.updateResource(item.resourceId, {
      quantityDelta: delta,
      expectedVersion: item.version,
    })
    setBusyId(null)

    if (!result.ok) {
      setActionError(formatShelterApiError(result))
      if (result.status === 409) {
        setReloadSeq((s) => s + 1)
      }
      return
    }

    setResources((prev) =>
      prev.map((r) => (r.resourceId === result.data.resourceId ? result.data : r)),
    )
  }

  const handleDelete = async (item: ShelterResourceView) => {
    setBusyId(item.resourceId)
    setActionError(null)
    setFeedback(null)

    const result = await shelterApi.deleteResource(item.resourceId, item.version)
    setBusyId(null)

    if (!result.ok) {
      setActionError(formatShelterApiError(result))
      if (result.status === 409) {
        setReloadSeq((s) => s + 1)
      }
      return
    }

    setResources((prev) => prev.filter((r) => r.resourceId !== item.resourceId))
    setFeedback(`Removed "${item.label}".`)
  }

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault()
    setActionError(null)
    setFeedback(null)

    const parsedQty = Number(newQty)
    const parsedTarget = Number(newTarget)
    if (newLabel.trim().length < 2) {
      setActionError('Enter a resource name (at least 2 characters).')
      return
    }
    if (!Number.isInteger(parsedQty) || parsedQty < 0) {
      setActionError('Current quantity must be a whole number of 0 or greater.')
      return
    }
    if (!Number.isInteger(parsedTarget) || parsedTarget < 0) {
      setActionError('Winter target must be a whole number of 0 or greater.')
      return
    }

    setCreating(true)
    const result = await shelterApi.createResource({
      label: newLabel.trim(),
      category: newCategory,
      quantity: parsedQty,
      target: parsedTarget,
      unit: newUnit.trim(),
      ...(newNote.trim() ? { note: newNote.trim() } : {}),
    })
    setCreating(false)

    if (!result.ok) {
      setActionError(formatShelterApiError(result))
      return
    }

    setResources((prev) => [...prev, result.data])
    setNewLabel('')
    setNewQty('0')
    setNewTarget('10')
    setNewUnit('units')
    setNewNote('')
    setShowCreate(false)
    setFeedback(`Added "${result.data.label}".`)
  }

  const shortages = resources.filter((r) => r.isShortage)

  return (
    <div className="space-y-10">
      <header className="flex flex-col justify-between gap-4 border-b hairline-rule pb-7 md:flex-row md:items-end">
        <div className="max-w-2xl">
          <p className="m-0 text-xs font-semibold uppercase tracking-[0.14em] text-forest-700">
            Resources
          </p>
          <h1 className="font-editorial m-0 mt-1.5 text-[clamp(2rem,3.6vw,2.9rem)] font-normal leading-[1.08] text-charcoal-900">
            Supplies &amp; readiness
          </h1>
          <p className="mb-0 mt-2 text-sm leading-relaxed text-charcoal-600">
            Track blankets, shelter boxes, food, water, transport, and first-aid kits belonging to
            your verified shelter.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {shortages.length > 0 && (
            <p className="m-0 border-l-2 border-rescue-600 pl-3 text-xs font-medium text-rescue-800">
              {shortages.length} item{shortages.length === 1 ? '' : 's'} below target
            </p>
          )}
          <button
            type="button"
            onClick={() => setShowCreate((prev) => !prev)}
            className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full bg-forest-800 px-4 py-1.5 text-xs font-semibold text-ivory-50 hover:bg-forest-900"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            {showCreate ? 'Cancel' : 'Add supply item'}
          </button>
          <button
            type="button"
            onClick={() => setReloadSeq((s) => s + 1)}
            disabled={loading}
            className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full border hairline-rule bg-ivory-50 px-3.5 py-1.5 text-xs font-semibold text-charcoal-800 hover:bg-ivory-200 disabled:opacity-60"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Refresh
          </button>
        </div>
      </header>

      {!shelterApi.isConfigured && (
        <div
          role="status"
          className="rounded-xl border border-ice-200 bg-ice-50 px-5 py-3.5 text-sm text-ice-900"
        >
          API endpoint not configured. Set <code>VITE_API_BASE_URL</code> to manage live shelter
          inventory.
        </div>
      )}

      {feedback && (
        <p
          role="status"
          className="m-0 rounded-xl border border-forest-200 bg-forest-100/80 px-5 py-3 text-sm text-forest-900"
        >
          {feedback}
        </p>
      )}

      {actionError && (
        <p
          role="alert"
          className="m-0 rounded-xl border border-rescue-200 bg-rescue-50 px-5 py-3 text-sm text-rescue-900"
        >
          {actionError}
        </p>
      )}

      {showCreate && (
        <form
          onSubmit={handleCreate}
          className="grid gap-4 rounded-2xl border hairline-rule bg-ivory-50 p-6 sm:grid-cols-2 lg:grid-cols-6"
        >
          <label className="flex flex-col gap-1 text-xs font-medium text-charcoal-700 sm:col-span-2">
            Supply name
            <input
              type="text"
              maxLength={100}
              value={newLabel}
              onChange={(e) => setNewLabel(e.target.value)}
              placeholder="e.g. Wool blankets"
              className="rounded-lg border hairline-rule bg-ivory-100 px-3 py-2 text-sm text-charcoal-900"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-charcoal-700">
            Category
            <select
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value as ShelterResourceCategory)}
              className="rounded-lg border hairline-rule bg-ivory-100 px-3 py-2 text-sm text-charcoal-900"
            >
              {(Object.keys(RESOURCE_CATEGORY_LABELS) as ShelterResourceCategory[]).map((cat) => (
                <option key={cat} value={cat}>
                  {RESOURCE_CATEGORY_LABELS[cat]}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-charcoal-700">
            Current qty
            <input
              type="number"
              min={0}
              value={newQty}
              onChange={(e) => setNewQty(e.target.value)}
              className="rounded-lg border hairline-rule bg-ivory-100 px-3 py-2 text-sm text-charcoal-900"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-charcoal-700">
            Target qty
            <input
              type="number"
              min={0}
              value={newTarget}
              onChange={(e) => setNewTarget(e.target.value)}
              className="rounded-lg border hairline-rule bg-ivory-100 px-3 py-2 text-sm text-charcoal-900"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-charcoal-700">
            Unit
            <input
              type="text"
              maxLength={32}
              value={newUnit}
              onChange={(e) => setNewUnit(e.target.value)}
              placeholder="pieces"
              className="rounded-lg border hairline-rule bg-ivory-100 px-3 py-2 text-sm text-charcoal-900"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-charcoal-700 sm:col-span-2 lg:col-span-4">
            Optional note
            <input
              type="text"
              maxLength={300}
              value={newNote}
              onChange={(e) => setNewNote(e.target.value)}
              placeholder="Storage shelf or restock note"
              className="rounded-lg border hairline-rule bg-ivory-100 px-3 py-2 text-sm text-charcoal-900"
            />
          </label>
          <div className="flex items-end sm:col-span-2 lg:col-span-2">
            <button
              type="submit"
              disabled={creating || !shelterApi.isConfigured}
              className="min-h-10 w-full cursor-pointer rounded-full bg-forest-800 px-5 py-2 text-xs font-semibold text-ivory-50 hover:bg-forest-900 disabled:opacity-60"
            >
              {creating ? 'Saving…' : 'Save supply item'}
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <p role="status" className="py-12 text-center text-sm text-charcoal-600">
          Loading shelter supplies…
        </p>
      ) : loadError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rescue-200 bg-rescue-50 p-6 text-sm text-rescue-900"
        >
          <span>{loadError}</span>
          <button
            type="button"
            onClick={() => setReloadSeq((s) => s + 1)}
            className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full border border-rescue-300 bg-ivory-50 px-4 py-1.5 text-xs font-semibold text-rescue-800"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Retry
          </button>
        </div>
      ) : resources.length === 0 ? (
        <p className="rounded-xl border hairline-rule bg-ivory-50 p-8 text-center text-sm text-charcoal-600">
          No supply items recorded yet. Use <strong>Add supply item</strong> to start tracking your
          shelter&rsquo;s winter inventory.
        </p>
      ) : (
        <ul className="m-0 list-none border-t border-charcoal-900/12 p-0">
          {resources.map((item) => {
            const pct = Math.min(100, Math.round((item.quantity / Math.max(1, item.target)) * 100))
            const isBusy = busyId === item.resourceId

            return (
              <li
                key={item.resourceId}
                className={[
                  'grid gap-4 border-b border-b-charcoal-900/12 py-6 md:grid-cols-12 md:items-center md:gap-6',
                  item.isShortage
                    ? 'border-l-[3px] border-l-rescue-600 pl-4'
                    : 'border-l-[3px] border-l-transparent pl-4',
                ].join(' ')}
              >
                <div className="md:col-span-5">
                  <div className="flex flex-wrap items-baseline gap-2.5">
                    <h2 className="font-editorial m-0 text-2xl font-normal text-charcoal-900">
                      {item.label}
                    </h2>
                    {item.isShortage && (
                      <span className="text-xs font-semibold text-rescue-700">
                        Short {item.shortfall} {item.unit}
                      </span>
                    )}
                  </div>
                  <p className="mb-0 mt-1 text-xs text-charcoal-500">
                    {RESOURCE_CATEGORY_LABELS[item.category]}
                    {item.note ? ` · ${item.note}` : ''}
                  </p>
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
                        item.isShortage ? 'bg-rescue-600' : 'bg-forest-800',
                      ].join(' ')}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>

                <div className="flex items-center justify-start gap-2 md:col-span-3 md:justify-end">
                  <button
                    type="button"
                    disabled={isBusy || item.quantity <= 0}
                    aria-label={`Decrease ${item.label}`}
                    onClick={() => void handleAdjust(item, -1)}
                    className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border hairline-rule bg-ivory-50 text-charcoal-800 transition-colors hover:bg-ivory-200 disabled:opacity-40"
                  >
                    <Minus className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <span className="w-10 text-center font-mono text-base font-semibold tabular-nums text-charcoal-900">
                    {item.quantity}
                  </span>
                  <button
                    type="button"
                    disabled={isBusy}
                    aria-label={`Increase ${item.label}`}
                    onClick={() => void handleAdjust(item, 1)}
                    className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border hairline-rule bg-ivory-50 text-charcoal-800 transition-colors hover:bg-ivory-200 disabled:opacity-40"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    aria-label={`Remove ${item.label}`}
                    onClick={() => void handleDelete(item)}
                    className="ml-1 flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border hairline-rule bg-ivory-50 text-charcoal-500 transition-colors hover:border-rescue-200 hover:bg-rescue-50 hover:text-rescue-700 disabled:opacity-40"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
