import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { DemoDataBanner } from '@/components/common/DemoDataBanner'
import {
  InteractiveMap,
  type MapFocusRequest,
  type MapPin,
  type MapRiskCircle,
} from '@/components/common/InteractiveMap'
import { UrgencyBadge } from '@/components/common/UrgencyBadge'
import { env } from '@/config/env'
import { useGeolocation } from '@/hooks/useGeolocation'
import { useWarmPawsStore } from '@/services/dataStore'
import { getFreshnessLabel } from '@/services/geo'
import { SAMPLE_AREA_CENTER } from '@/services/mockData'
import { RESOURCE_LABELS, SPECIES_LABELS, type Coordinates } from '@/services/types'

export default function AdminHome() {
  const {
    realReports,
    sampleReports,
    realSightings,
    sampleSightings,
    realStations,
    sampleStations,
    showSampleData,
    neighbourhoodRisks,
  } = useWarmPawsStore()
  const geo = useGeolocation()
  const focusSeqRef = useRef(0)
  const [focusRequest, setFocusRequest] = useState<MapFocusRequest | null>(null)
  const [selectedId, setSelectedId] = useState<string>(neighbourhoodRisks[0]?.id ?? '')

  const flyTo = (center: Coordinates, zoom: number) => {
    focusSeqRef.current += 1
    setFocusRequest({ center, zoom, seq: focusSeqRef.current })
  }

  const handleLocate = () => {
    if (geo.coords) {
      flyTo(geo.coords, 11)
      return
    }
    geo.requestLocation((coords) => flyTo(coords, 11))
  }

  const selectedArea =
    neighbourhoodRisks.find((n) => n.id === selectedId) ?? neighbourhoodRisks[0]

  const allReports = showSampleData ? [...realReports, ...sampleReports] : realReports
  const allSightings = showSampleData ? [...realSightings, ...sampleSightings] : realSightings
  const allStations = showSampleData ? [...realStations, ...sampleStations] : realStations

  const unassignedCases = allReports.filter(
    (r) => r.status === 'submitted' || r.status === 'under_review',
  )
  const stationsNeedingAttention = allStations.filter((st) => Boolean(st.unmetNeed))
  const totalUnmetItems = neighbourhoodRisks.reduce(
    (sum, n) => sum + n.unmetNeeds.reduce((acc, u) => acc + u.deficit, 0),
    0,
  )

  const circles: MapRiskCircle[] = showSampleData
    ? neighbourhoodRisks.map((area) => ({
        id: area.id,
        center: area.coordinates,
        radiusM: area.radiusM,
        level: area.level,
        label: area.name,
        score: area.overallScore,
        isSimulated: true,
      }))
    : []

  const pins: MapPin[] = [
    ...unassignedCases.map((r) => ({
      id: r.id,
      position: r.coordinates,
      title: `${r.id} · Unassigned ${SPECIES_LABELS[r.species]}`,
      subtitle: `${r.neighbourhood} · priority ${r.urgency.score}`,
      timestampLabel: getFreshnessLabel(r.createdAt).label,
      tone: 'rescue' as const,
      isSimulated: r.isSimulated,
    })),
    ...allSightings.map((s) => ({
      id: s.id,
      position: s.coordinates,
      title: `Hotspot sighting: ${s.count} × ${SPECIES_LABELS[s.species]}`,
      subtitle: s.locationLabel,
      timestampLabel: getFreshnessLabel(s.createdAt).label,
      tone: 'ice' as const,
      isSimulated: s.isSimulated,
    })),
  ]

  return (
    <div className="space-y-12">
      <header className="max-w-3xl border-b hairline-rule pb-8">
        <p className="m-0 text-xs font-semibold uppercase tracking-[0.16em] text-forest-700">
          Area Risk &amp; Needs
        </p>
        <h1 className="font-editorial m-0 mt-2 text-[clamp(2.1rem,4vw,3.15rem)] font-normal leading-[1.08] text-charcoal-900">
          Where winter support matters most
        </h1>
        <p className="mb-0 mt-3 text-base leading-relaxed text-charcoal-700">
          An explainable prioritisation aid combining cold exposure, wind chill, open reports,
          sighting hotspots, and shelter capacity.
        </p>
      </header>

      <DemoDataBanner
        demoCount={neighbourhoodRisks.length}
        label="sample risk areas"
        onViewSampleArea={() => flyTo(SAMPLE_AREA_CENTER, 11)}
      />

      <section className="grid grid-cols-2 gap-6 border-b hairline-rule pb-8 md:grid-cols-4">
        <div>
          <div className="font-editorial text-4xl font-normal tabular-nums text-rescue-600">
            {unassignedCases.length}
          </div>
          <p className="mb-0 mt-1 text-xs text-charcoal-600">Unassigned rescue cases</p>
        </div>
        <div>
          <div className="font-editorial text-4xl font-normal tabular-nums text-ice-600">
            {allSightings.length}
          </div>
          <p className="mb-0 mt-1 text-xs text-charcoal-600">Recorded sightings</p>
        </div>
        <div>
          <div className="font-editorial text-4xl font-normal tabular-nums text-charcoal-900">
            {stationsNeedingAttention.length}
          </div>
          <p className="mb-0 mt-1 text-xs text-charcoal-600">Stations needing restock</p>
        </div>
        <div>
          <div className="font-editorial text-4xl font-normal tabular-nums text-forest-800">
            {showSampleData ? totalUnmetItems : '—'}
          </div>
          <p className="mb-0 mt-1 text-xs text-charcoal-600">Estimated supply shortfall</p>
        </div>
      </section>

      {/* Risk Map + Explainable Breakdown */}
      <div className="grid gap-8 lg:grid-cols-12">
        <div className="space-y-3 lg:col-span-7">
          <InteractiveMap
            initialCenter={geo.coords ?? env.map.defaultCenter}
            initialZoom={geo.coords ? 11 : env.map.defaultZoom}
            focusRequest={focusRequest}
            heightClass="h-[440px]"
            circles={circles}
            pins={pins}
            userLocation={geo.coords}
            onRequestRecenter={handleLocate}
            recenterLoading={geo.status === 'loading'}
            onViewSampleArea={
              showSampleData ? () => flyTo(SAMPLE_AREA_CENTER, 11) : undefined
            }
            showSampleLegend={showSampleData}
            caption="Orange: unassigned cases · Blue: sighting hotspots"
          />
          {geo.message && <p className="m-0 text-xs text-charcoal-600">{geo.message}</p>}
        </div>

        <section className="rounded-2xl border hairline-rule bg-ivory-50 p-6 lg:col-span-5">
          {showSampleData && selectedArea ? (
            <>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="m-0 text-xs font-medium text-charcoal-500">Explainable factors</p>
                  <h2 className="font-editorial m-0 mt-1 text-2xl font-normal text-charcoal-900">
                    {selectedArea.name}
                  </h2>
                </div>
                <UrgencyBadge level={selectedArea.level} score={selectedArea.overallScore} />
              </div>

              <div className="mt-6 space-y-4">
                {selectedArea.factors.map((factor) => (
                  <div key={factor.name} className="space-y-1.5">
                    <div className="flex items-baseline justify-between gap-2 text-xs">
                      <span className="font-medium text-charcoal-900">
                        {factor.name}{' '}
                        <span className="text-charcoal-500">
                          ({Math.round(factor.weight * 100)}%)
                        </span>
                      </span>
                      <span className="font-mono font-semibold text-forest-800">
                        +{factor.weightedPoints}
                      </span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-ivory-200">
                      <div
                        className="h-full rounded-full bg-forest-800"
                        style={{ width: `${factor.rawScore}%` }}
                      />
                    </div>
                    <p className="m-0 text-xs text-charcoal-600">{factor.explanation}</p>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <div className="space-y-2 py-8">
              <h2 className="font-editorial m-0 text-2xl font-normal text-charcoal-900">
                Sample areas hidden
              </h2>
              <p className="m-0 text-sm text-charcoal-600">
                Toggle <strong>Show sample entries</strong> above to view sample neighbourhood risk
                breakdowns.
              </p>
            </div>
          )}

          <p className="mb-0 mt-6 border-t hairline-rule pt-3 text-xs leading-relaxed text-charcoal-500">
            Heuristic prioritisation aid only—not a clinically validated veterinary forecast or
            live weather feed.
          </p>
        </section>
      </div>

      {/* Neighbourhood ranking + Unmet needs */}
      {showSampleData && (
        <section className="grid gap-10 border-t hairline-rule pt-10 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-7">
            <h2 className="font-editorial m-0 text-2xl font-normal text-charcoal-900">
              Priority areas
            </h2>
            <div className="mt-4 overflow-x-auto rounded-2xl border hairline-rule bg-ivory-50 px-4">
              <table className="w-full min-w-[460px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b hairline-rule text-xs font-medium text-charcoal-500">
                    <th className="py-3 pr-3">Area</th>
                    <th className="py-3 pr-3">Estimate</th>
                    <th className="py-3 pr-3">Open / Cap.</th>
                    <th className="py-3">Priority</th>
                  </tr>
                </thead>
                <tbody>
                  {neighbourhoodRisks.map((area) => (
                    <tr
                      key={area.id}
                      onClick={() => {
                        setSelectedId(area.id)
                        flyTo(area.coordinates, 13)
                      }}
                      className={[
                        'cursor-pointer border-b hairline-rule text-xs transition-colors last:border-b-0',
                        area.id === selectedArea?.id
                          ? 'bg-forest-100/70'
                          : 'hover:bg-ivory-200/50',
                      ].join(' ')}
                    >
                      <td className="py-3.5 pr-3 font-medium text-charcoal-900">{area.name}</td>
                      <td className="py-3.5 pr-3 text-charcoal-700">
                        {area.tempC}°C · {area.windKph} km/h
                      </td>
                      <td className="py-3.5 pr-3 font-mono text-charcoal-700">
                        {area.openReports} / {area.shelterCapacity}
                      </td>
                      <td className="py-3.5">
                        <UrgencyBadge level={area.level} score={area.overallScore} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="min-w-0 space-y-6 lg:col-span-5">
            <div>
              <h2 className="font-editorial m-0 text-2xl font-normal text-charcoal-900">
                Unmet supply needs
              </h2>
              <ul className="m-0 mt-4 list-none divide-y divide-charcoal-900/12 p-0">
                {neighbourhoodRisks.slice(0, 3).flatMap((area) =>
                  area.unmetNeeds.map((need) => (
                    <li
                      key={`${area.id}-${need.item}`}
                      className="flex items-center justify-between gap-3 py-3 text-sm"
                    >
                      <div>
                        <div className="font-medium text-charcoal-900">
                          {RESOURCE_LABELS[need.item]}
                        </div>
                        <div className="text-xs text-charcoal-500">{area.name}</div>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-semibold">−{need.deficit}</span>
                        <UrgencyBadge level={need.priority} />
                      </div>
                    </li>
                  )),
                )}
              </ul>
            </div>

            {unassignedCases.length > 0 && (
              <Link
                to="/shelter"
                className="inline-flex items-center gap-1.5 text-sm font-semibold text-forest-800 no-underline hover:text-rescue-600 hover:underline"
              >
                Review {unassignedCases.length} unassigned case(s) in queue
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            )}
          </div>
        </section>
      )}
    </div>
  )
}
