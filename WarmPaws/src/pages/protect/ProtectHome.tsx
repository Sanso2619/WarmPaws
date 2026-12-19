import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Droplets,
  Eye,
  MapPin,
  RefreshCw,
  UtensilsCrossed,
} from 'lucide-react'
import {
  InteractiveMap,
  type MapFocusRequest,
  type MapPin as MapPinData,
} from '@/components/common/InteractiveMap'
import { env } from '@/config/env'
import { useGeolocation } from '@/hooks/useGeolocation'
import { formatClockTime, formatCoords, getFreshnessLabel } from '@/services/geo'
import {
  COMMUNITY_TYPE_LABELS,
  formatPublicApiError,
  type CommunityPublicItemType,
  type CreateCommunityItemResponse,
  type PublicCommunityItemView,
} from '@/services/publicApi'
import { publicApi } from '@/services/publicApiInstance'
import { SPECIES_LABELS, type Coordinates, type Species } from '@/services/types'

const COMMUNITY_TABS: ReadonlyArray<{
  key: CommunityPublicItemType
  label: string
}> = [
  { key: 'sighting', label: 'Sightings' },
  { key: 'winter_hazard', label: 'Winter Hazards' },
  { key: 'feeding_station', label: 'Feeding Stations' },
  { key: 'water_station', label: 'Water Stations' },
]

function pinToneForType(itemType: CommunityPublicItemType): 'ice' | 'rescue' | 'forest' {
  if (itemType === 'winter_hazard') return 'rescue'
  if (itemType === 'sighting') return 'ice'
  return 'forest'
}

export default function ProtectHome() {
  const geo = useGeolocation()
  const focusSeqRef = useRef(0)
  const [focusRequest, setFocusRequest] = useState<MapFocusRequest | null>(null)

  const [activeTab, setActiveTab] = useState<CommunityPublicItemType>('sighting')
  const [speciesFilter, setSpeciesFilter] = useState<'all' | Species>('all')
  const [areaFilter, setAreaFilter] = useState('')
  const [appliedArea, setAppliedArea] = useState('')

  // Approved items fetched strictly from GET /community/items
  const [reloadSeq, setReloadSeq] = useState(0)
  const queryKey = `${activeTab}|${speciesFilter}|${appliedArea}|${reloadSeq}`
  const [loadedKey, setLoadedKey] = useState<string>('')
  const [items, setItems] = useState<PublicCommunityItemView[]>([])
  const [nextCursor, setNextCursor] = useState<string | undefined>(undefined)
  const [loadingMore, setLoadingMore] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const loading = publicApi.isConfigured && loadedKey !== queryKey

  // Submission form state (POST /community/items — always enters pending moderation)
  const [formType, setFormType] = useState<CommunityPublicItemType>('sighting')
  const [pinCoords, setPinCoords] = useState<Coordinates | null>(null)
  const [locality, setLocality] = useState('')
  const [locationLabel, setLocationLabel] = useState('')
  const [species, setSpecies] = useState<Species>('dog')
  const [description, setDescription] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [submittedPending, setSubmittedPending] = useState<CreateCommunityItemResponse | null>(null)

  const flyTo = (center: Coordinates, zoom: number) => {
    focusSeqRef.current += 1
    setFocusRequest({ center, zoom, seq: focusSeqRef.current })
  }

  const handleLocate = () => {
    if (geo.coords) {
      flyTo(geo.coords, 13)
      return
    }
    geo.requestLocation((coords) => flyTo(coords, 13))
  }

  useEffect(() => {
    if (!publicApi.isConfigured) return
    const controller = new AbortController()
    let active = true

    publicApi
      .listCommunityItems(
        {
          type: activeTab,
          ...(speciesFilter !== 'all' ? { species: speciesFilter } : {}),
          ...(appliedArea ? { area: appliedArea } : {}),
          limit: 50,
        },
        controller.signal,
      )
      .then((result) => {
        if (!active || controller.signal.aborted) return
        if (!result.ok) {
          setItems([])
          setNextCursor(undefined)
          setLoadError(formatPublicApiError(result))
        } else {
          setItems(result.data.items)
          setNextCursor(result.data.nextCursor)
          setLoadError(null)
        }
        setLoadedKey(queryKey)
      })

    return () => {
      active = false
      controller.abort()
    }
  }, [activeTab, speciesFilter, appliedArea, queryKey])

  const loadMoreItems = useCallback(async () => {
    if (!publicApi.isConfigured || !nextCursor) return
    setLoadingMore(true)
    const result = await publicApi.listCommunityItems({
      type: activeTab,
      ...(speciesFilter !== 'all' ? { species: speciesFilter } : {}),
      ...(appliedArea ? { area: appliedArea } : {}),
      limit: 50,
      cursor: nextCursor,
    })
    setLoadingMore(false)

    if (!result.ok) {
      setLoadError(formatPublicApiError(result))
      return
    }

    setItems((prev) => [...prev, ...result.data.items])
    setNextCursor(result.data.nextCursor)
    setLoadError(null)
  }, [activeTab, speciesFilter, appliedArea, nextCursor])

  const retryLoad = () => {
    setLoadError(null)
    setReloadSeq((seq) => seq + 1)
  }

  const pins: MapPinData[] = items.map((item) => ({
    id: item.itemId,
    position: item.approximateCoordinates,
    title: `${COMMUNITY_TYPE_LABELS[item.itemType]}${item.species ? `: ${SPECIES_LABELS[item.species]}` : ''}`,
    subtitle: `${item.neighbourhood} — ${item.locationLabel}`,
    timestampLabel: getFreshnessLabel(item.createdAt).label,
    tone: pinToneForType(item.itemType),
    isSimulated: false,
  }))

  const handleAreaSearch = (e: FormEvent) => {
    e.preventDefault()
    setAppliedArea(areaFilter.trim())
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setFormError(null)
    setSubmittedPending(null)

    if (!pinCoords) {
      setFormError('Click on the map first to mark the approximate spot.')
      return
    }
    const trimmedArea = locality.trim()
    if (trimmedArea.length < 2 || trimmedArea.length > 120) {
      setFormError('Enter an area or neighbourhood name (2 to 120 characters).')
      return
    }
    const trimmedLabel = locationLabel.trim()
    if (trimmedLabel.length < 2 || trimmedLabel.length > 160) {
      setFormError('Enter a helpful landmark (2 to 160 characters).')
      return
    }
    const trimmedDesc = description.trim()
    if (trimmedDesc.length < 5 || trimmedDesc.length > 600) {
      setFormError('Add a short description (5 to 600 characters).')
      return
    }

    if (!publicApi.isConfigured) {
      setFormError(
        env.hasInvalidApiBaseUrl
          ? 'The configured API URL is invalid. Use an HTTPS URL (or localhost) in VITE_API_BASE_URL.'
          : 'Community submissions are not connected yet. Set VITE_API_BASE_URL to submit entries.',
      )
      return
    }

    setSubmitting(true)
    const result = await publicApi.submitCommunityItem({
      itemType: formType,
      neighbourhood: trimmedArea,
      locationLabel: trimmedLabel,
      coordinates: pinCoords,
      ...(formType === 'sighting' ? { species } : {}),
      description: trimmedDesc,
    })
    setSubmitting(false)

    if (!result.ok) {
      setFormError(formatPublicApiError(result))
      return
    }

    // Do NOT insert pending submissions into the approved public list.
    setSubmittedPending(result.data)
    setLocationLabel('')
    setDescription('')
  }

  return (
    <div className="space-y-12">
      <header className="flex flex-col justify-between gap-6 border-b hairline-rule pb-8 md:flex-row md:items-end">
        <div className="max-w-2xl">
          <p className="m-0 text-xs font-semibold uppercase tracking-[0.16em] text-ice-600">
            Community Protection
          </p>
          <h1 className="font-editorial m-0 mt-2 text-[clamp(2.2rem,4.2vw,3.4rem)] font-normal leading-[1.07] text-charcoal-900">
            Explore sightings, hazards &amp; care stations
          </h1>
          <p className="mb-0 mt-3 text-base leading-relaxed text-charcoal-700">
            View approved winter sightings, road hazards, feeding points, and water stations. New
            submissions are reviewed before appearing publicly.
          </p>
        </div>

        <Link
          to="/safety"
          className="inline-flex w-fit items-center gap-1.5 text-sm font-semibold text-forest-800 no-underline hover:text-rescue-600 hover:underline"
        >
          Morning vehicle checklist
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </header>

      {!publicApi.isConfigured && (
        <div
          role="status"
          className="rounded-xl border border-ice-200 bg-ice-50 px-5 py-3.5 text-sm text-ice-900"
        >
          {env.hasInvalidApiBaseUrl
            ? 'The configured API URL is invalid. Use an HTTPS URL (or localhost for local development) in VITE_API_BASE_URL.'
            : 'Community data is not connected yet. Set VITE_API_BASE_URL to load approved community items and submit new entries.'}
        </div>
      )}

      {submittedPending && (
        <div
          role="status"
          className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-forest-200 bg-forest-100/80 px-5 py-4 text-sm text-forest-900"
        >
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-forest-700" aria-hidden="true" />
            <div className="space-y-1">
              <div className="font-semibold">
                {COMMUNITY_TYPE_LABELS[submittedPending.itemType]} received — pending review
              </div>
              <p className="m-0 text-xs leading-relaxed text-forest-800">
                {submittedPending.message} Reference:{' '}
                <span className="font-mono font-semibold">{submittedPending.itemId}</span>. It will
                not appear on the public map until approved.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSubmittedPending(null)}
            className="cursor-pointer border-0 bg-transparent text-xs font-semibold text-forest-800 underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Map & Add Entry Side-by-Side */}
      <div className="grid gap-8 lg:grid-cols-12">
        <div className="space-y-3 lg:col-span-7">
          <InteractiveMap
            initialCenter={geo.coords ?? env.map.defaultCenter}
            initialZoom={geo.coords ? 12 : env.map.defaultZoom}
            focusRequest={focusRequest}
            heightClass="h-[480px]"
            pins={pins}
            userLocation={geo.coords}
            selectedPosition={pinCoords}
            selectedLabel="Approximate location for new entry"
            onSelectPosition={(c) => {
              setPinCoords(c)
              setFormError(null)
            }}
            onRequestRecenter={handleLocate}
            recenterLoading={geo.status === 'loading'}
            caption="Approved items only · locations are approximate"
          />
          {geo.message && <p className="m-0 text-xs text-charcoal-600">{geo.message}</p>}
        </div>

        <section className="rounded-2xl border hairline-rule bg-ivory-50 p-6 lg:col-span-5">
          <h2 className="font-editorial m-0 mb-3 text-2xl font-normal text-charcoal-900">
            Share a community entry
          </h2>

          <div className="mb-4 grid grid-cols-2 gap-1.5 rounded-xl bg-ivory-200 p-1">
            {(
              [
                ['sighting', 'Sighting', Eye],
                ['winter_hazard', 'Hazard', AlertTriangle],
                ['feeding_station', 'Feeding', UtensilsCrossed],
                ['water_station', 'Water', Droplets],
              ] as const
            ).map(([key, label, Icon]) => (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setFormType(key)
                  setFormError(null)
                }}
                className={[
                  'inline-flex min-h-9 cursor-pointer items-center justify-center gap-1.5 rounded-lg border-0 px-2 text-xs font-semibold transition-colors',
                  formType === key
                    ? 'bg-forest-800 text-ivory-50'
                    : 'bg-transparent text-charcoal-700',
                ].join(' ')}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                {label}
              </button>
            ))}
          </div>

          <p className="m-0 mb-4 rounded-lg bg-ivory-200/70 px-3 py-2 text-xs text-charcoal-700">
            {pinCoords ? (
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="h-3.5 w-3.5 text-rescue-600" aria-hidden="true" />
                Pin set near <strong className="font-mono">{formatCoords(pinCoords)}</strong>{' '}
                (rounded publicly for privacy)
              </span>
            ) : (
              'Click anywhere on the map first to place the approximate spot.'
            )}
          </p>

          <form onSubmit={handleSubmit} className="space-y-3.5">
            {formType === 'sighting' && (
              <label className="flex flex-col gap-1 text-xs font-medium text-charcoal-700">
                Animal type
                <select
                  value={species}
                  onChange={(e) => setSpecies(e.target.value as Species)}
                  className="rounded-lg border hairline-rule bg-ivory-100 px-3 py-2 text-sm text-charcoal-900"
                >
                  {(Object.keys(SPECIES_LABELS) as Species[]).map((sp) => (
                    <option key={sp} value={sp}>
                      {SPECIES_LABELS[sp]}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <label className="flex flex-col gap-1 text-xs font-medium text-charcoal-700">
              <span>
                Area or neighbourhood <span className="text-rescue-700">*</span>
              </span>
              <input
                type="text"
                maxLength={120}
                value={locality}
                onChange={(e) => setLocality(e.target.value)}
                placeholder="e.g. Lodhi Colony"
                className="rounded-lg border hairline-rule bg-ivory-100 px-3 py-2 text-sm text-charcoal-900"
              />
            </label>

            <label className="flex flex-col gap-1 text-xs font-medium text-charcoal-700">
              <span>
                Landmark <span className="text-rescue-700">*</span>
              </span>
              <input
                type="text"
                maxLength={160}
                value={locationLabel}
                onChange={(e) => setLocationLabel(e.target.value)}
                placeholder="Park entrance, market lane…"
                className="rounded-lg border hairline-rule bg-ivory-100 px-3 py-2 text-sm text-charcoal-900"
              />
            </label>

            <label className="flex flex-col gap-1 text-xs font-medium text-charcoal-700">
              <span>
                Description <span className="text-rescue-700">*</span>
              </span>
              <textarea
                rows={3}
                maxLength={600}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={
                  formType === 'sighting'
                    ? 'What did you observe?'
                    : formType === 'winter_hazard'
                      ? 'Peak times or what drivers/pedestrians should watch for…'
                      : 'Supplies available or what is helpful to know…'
                }
                className="rounded-lg border hairline-rule bg-ivory-100 px-3 py-2 text-sm text-charcoal-900"
              />
            </label>

            {formError && (
              <p role="alert" className="m-0 text-xs font-medium text-rescue-700">
                {formError}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting}
              className={[
                'min-h-11 w-full cursor-pointer rounded-full px-4 py-2.5 text-sm font-semibold text-ivory-50 disabled:opacity-60',
                formType === 'winter_hazard'
                  ? 'bg-rescue-600 hover:bg-rescue-700'
                  : 'bg-forest-800 hover:bg-forest-900',
              ].join(' ')}
            >
              {submitting
                ? 'Submitting for review…'
                : `Submit ${COMMUNITY_TYPE_LABELS[formType].toLowerCase()}`}
            </button>

            <p className="m-0 text-[11px] leading-relaxed text-charcoal-500">
              All community submissions enter review before appearing publicly. Exact coordinates
              are rounded to protect animals and reporters.
            </p>
          </form>
        </section>
      </div>

      {/* Tabbed Approved Community Lists */}
      <section className="space-y-6 border-t hairline-rule pt-10">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap gap-2" role="tablist" aria-label="Community entry types">
            {COMMUNITY_TABS.map((tab) => (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.key}
                onClick={() => setActiveTab(tab.key)}
                className={[
                  'min-h-10 cursor-pointer rounded-full border px-4 py-2 text-sm font-medium transition-colors',
                  activeTab === tab.key
                    ? 'border-forest-800 bg-forest-800 text-ivory-50'
                    : 'border-charcoal-900/15 bg-ivory-50 text-charcoal-700 hover:bg-ivory-200',
                ].join(' ')}
              >
                {tab.label}
                {activeTab === tab.key && !loading ? ` (${items.length})` : ''}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <form onSubmit={handleAreaSearch} className="flex items-center gap-1.5">
              <label htmlFor="community-area-filter" className="sr-only">
                Filter by area
              </label>
              <input
                id="community-area-filter"
                type="text"
                value={areaFilter}
                onChange={(e) => setAreaFilter(e.target.value)}
                placeholder="Filter by area"
                className="min-h-9 w-40 rounded-full border hairline-rule bg-ivory-50 px-3 py-1 text-xs text-charcoal-900"
              />
              <button
                type="submit"
                className="min-h-9 cursor-pointer rounded-full border hairline-rule bg-ivory-50 px-3 py-1 text-xs font-semibold text-charcoal-800 hover:bg-ivory-200"
              >
                Apply
              </button>
            </form>

            {activeTab === 'sighting' && (
              <label className="flex items-center gap-2 text-xs font-medium text-charcoal-600">
                <span>Animal:</span>
                <select
                  value={speciesFilter}
                  onChange={(e) => setSpeciesFilter(e.target.value as 'all' | Species)}
                  className="min-h-9 rounded-full border hairline-rule bg-ivory-50 px-3 py-1 text-xs text-charcoal-900"
                >
                  <option value="all">All types</option>
                  {(Object.keys(SPECIES_LABELS) as Species[]).map((sp) => (
                    <option key={sp} value={sp}>
                      {SPECIES_LABELS[sp]}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        </div>

        <p className="m-0 text-xs text-charcoal-500">
          {activeTab === 'sighting'
            ? 'Sightings show when an animal was observed—they do not confirm current live presence.'
            : 'Showing approved community entries only. Locations are rounded for privacy.'}
        </p>

        {loading && (
          <p role="status" className="rounded-xl border hairline-rule bg-ivory-50 p-6 text-sm text-charcoal-600">
            Loading approved {COMMUNITY_TYPE_LABELS[activeTab].toLowerCase()} entries…
          </p>
        )}

        {!loading && loadError && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rescue-200 bg-rescue-50 p-6 text-sm text-rescue-900"
          >
            <span>{loadError}</span>
            <button
              type="button"
              onClick={retryLoad}
              className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full border border-rescue-300 bg-ivory-50 px-4 py-1.5 text-xs font-semibold text-rescue-800 hover:bg-ivory-100"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Retry
            </button>
          </div>
        )}

        {!loading && !loadError && items.length === 0 && (
          <p className="rounded-xl border hairline-rule bg-ivory-50 p-6 text-sm text-charcoal-600">
            {publicApi.isConfigured
              ? `No approved ${COMMUNITY_TYPE_LABELS[activeTab].toLowerCase()} entries found${appliedArea ? ` for "${appliedArea}"` : ''}.`
              : 'Connect VITE_API_BASE_URL to view approved community entries.'}
          </p>
        )}

        {!loading && !loadError && items.length > 0 && (
          <div className="space-y-4">
            <ul className="m-0 list-none divide-y divide-charcoal-900/12 p-0">
              {items.map((item) => (
                <li
                  key={item.itemId}
                  className="grid gap-2 py-5 md:grid-cols-12 md:items-baseline"
                >
                  <div className="md:col-span-3">
                    <span className="font-editorial text-xl text-charcoal-900">
                      {item.species
                        ? SPECIES_LABELS[item.species]
                        : COMMUNITY_TYPE_LABELS[item.itemType]}
                    </span>
                  </div>
                  <div className="md:col-span-6">
                    <p className="m-0 text-sm font-medium text-charcoal-900">
                      {item.neighbourhood} — {item.locationLabel}
                    </p>
                    <p className="m-0 mt-0.5 text-sm text-charcoal-600">{item.description}</p>
                  </div>
                  <div className="text-xs text-charcoal-500 md:col-span-3 md:text-right">
                    <div>{getFreshnessLabel(item.createdAt).label}</div>
                    <div className="mt-0.5">{formatClockTime(item.createdAt)}</div>
                  </div>
                </li>
              ))}
            </ul>

            {nextCursor && (
              <div className="pt-2">
                <button
                  type="button"
                  disabled={loadingMore}
                  onClick={() => void loadMoreItems()}
                  className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-full border hairline-rule bg-ivory-50 px-5 py-2 text-xs font-semibold text-charcoal-800 hover:bg-ivory-200 disabled:opacity-60"
                >
                  {loadingMore ? 'Loading more…' : 'Load more entries'}
                </button>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  )
}
