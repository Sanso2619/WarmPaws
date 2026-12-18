import { useMemo, useState } from 'react'
import { Car, Check, Minus, Plus, X } from 'lucide-react'
import { InteractiveMap, type MapPin } from '@/components/common/InteractiveMap'
import { StatusBadge, UrgencyBadge } from '@/components/common/UrgencyBadge'
import { useWarmPawsStore } from '@/services/dataStore'
import { formatDistance, haversineKm, timeAgo } from '@/services/geo'
import {
  CONDITION_LABELS,
  RESOURCE_LABELS,
  SPECIES_LABELS,
  type ResourceItem,
  type VolunteerProfile,
} from '@/services/types'

const RESOURCE_KEYS: ResourceItem[] = [
  'blankets',
  'insulated_boxes',
  'warm_water',
  'thermal_mat',
  'carrier',
  'first_aid_kit',
  'dry_food',
]

const AVAILABILITY_STYLES: Record<VolunteerProfile['availability'], string> = {
  available: 'bg-forest-800 text-ivory-50 border-forest-900',
  busy: 'bg-rescue-100 text-rescue-900 border-rescue-200',
  offline: 'bg-ivory-200 text-charcoal-600 border-charcoal-900/15',
}

export default function VolunteerHome() {
  const {
    reports,
    volunteers,
    activeVolunteer,
    setActiveVolunteerId,
    updateReportStatus,
    toggleVolunteerAvailability,
    updateVolunteerResource,
  } = useWarmPawsStore()
  const [filter, setFilter] = useState<'active' | 'mine' | 'all'>('active')

  // Sort rescue queue by priority score first, then proximity to active volunteer
  const rankedReports = useMemo(() => {
    return reports
      .map((report) => ({
        report,
        distanceKm: haversineKm(activeVolunteer.coordinates, report.coordinates),
      }))
      .filter(({ report }) => {
        if (filter === 'mine') return report.assignedVolunteerId === activeVolunteer.id
        if (filter === 'active') return report.status !== 'closed'
        return true
      })
      .sort((a, b) => {
        const scoreDiff = b.report.urgency.score - a.report.urgency.score
        if (Math.abs(scoreDiff) > 6) return scoreDiff
        return a.distanceKm - b.distanceKm
      })
  }, [reports, activeVolunteer, filter])

  const mapPins: MapPin[] = [
    {
      id: activeVolunteer.id,
      position: activeVolunteer.coordinates,
      title: `${activeVolunteer.name} (you)`,
      subtitle: `${activeVolunteer.neighbourhood} · ${activeVolunteer.radiusKm} km radius`,
      tone: 'forest',
    },
    ...rankedReports.map(({ report, distanceKm }) => ({
      id: report.id,
      position: report.coordinates,
      title: `${report.id} · ${SPECIES_LABELS[report.species]} (${report.urgency.score})`,
      subtitle: `${formatDistance(distanceKm)} away · ${report.status}`,
      tone: (report.assignedVolunteerId === activeVolunteer.id ? 'charcoal' : 'rescue') as MapPin['tone'],
    })),
  ]

  return (
    <div className="space-y-10">
      <header className="border-b hairline-rule pb-8">
        <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-forest-700">
          02 · Shelter
        </p>
        <div className="mt-3 flex flex-col justify-between gap-4 md:flex-row md:items-end">
          <h1 className="font-editorial m-0 text-[clamp(2rem,4vw,3.1rem)] font-normal leading-[1.08] text-charcoal-900">
            Volunteer matching &amp; care tracking
          </h1>
          <label className="flex items-center gap-2 text-xs text-charcoal-700">
            <span>Demo profile:</span>
            <select
              value={activeVolunteer.id}
              onChange={(e) => setActiveVolunteerId(e.target.value)}
              className="rounded-full border hairline-rule bg-ivory-50 px-3.5 py-1.5 text-xs font-medium text-charcoal-900"
            >
              {volunteers.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name} — {v.neighbourhood}
                </option>
              ))}
            </select>
          </label>
        </div>
      </header>

      {/* Top row: volunteer profile & resources + matching map */}
      <div className="grid gap-8 lg:grid-cols-12">
        <section className="space-y-6 rounded-lg border hairline-rule bg-ivory-50 p-6 lg:col-span-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="font-editorial m-0 text-2xl font-normal text-charcoal-900">
                {activeVolunteer.name}
              </h2>
              <p className="m-0 mt-1 text-xs text-charcoal-500">
                {activeVolunteer.neighbourhood} · {activeVolunteer.radiusKm} km service radius
              </p>
            </div>
            {activeVolunteer.hasVehicle && (
              <span className="inline-flex items-center gap-1 rounded-full bg-ice-100 px-2.5 py-1 text-[11px] font-medium text-ice-900">
                <Car className="h-3.5 w-3.5" aria-hidden="true" />
                Vehicle
              </span>
            )}
          </div>

          <div>
            <p className="m-0 mb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-charcoal-500">
              Availability
            </p>
            <div className="flex flex-wrap gap-2">
              {(['available', 'busy', 'offline'] as const).map((status) => (
                <button
                  key={status}
                  type="button"
                  onClick={() => toggleVolunteerAvailability(activeVolunteer.id, status)}
                  className={[
                    'cursor-pointer rounded-full border px-3.5 py-1.5 text-xs font-medium capitalize transition-colors',
                    activeVolunteer.availability === status
                      ? AVAILABILITY_STYLES[status]
                      : 'border-charcoal-900/15 bg-ivory-100 text-charcoal-700 hover:bg-ivory-200',
                  ].join(' ')}
                >
                  {status}
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="m-0 mb-3 text-[11px] font-semibold uppercase tracking-[0.14em] text-charcoal-500">
              Available winter resources
            </p>
            <ul className="m-0 list-none space-y-2 p-0">
              {RESOURCE_KEYS.map((item) => {
                const qty = activeVolunteer.resources[item] ?? 0
                return (
                  <li
                    key={item}
                    className="flex items-center justify-between border-t hairline-rule pt-2 text-xs"
                  >
                    <span className="text-charcoal-800">{RESOURCE_LABELS[item]}</span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        aria-label={`Decrease ${RESOURCE_LABELS[item]}`}
                        onClick={() => updateVolunteerResource(activeVolunteer.id, item, qty - 1)}
                        className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-full border hairline-rule bg-ivory-100 text-charcoal-700 hover:bg-ivory-200"
                      >
                        <Minus className="h-3 w-3" aria-hidden="true" />
                      </button>
                      <span className="w-5 text-center font-mono font-semibold text-charcoal-900 tabular-nums">
                        {qty}
                      </span>
                      <button
                        type="button"
                        aria-label={`Increase ${RESOURCE_LABELS[item]}`}
                        onClick={() => updateVolunteerResource(activeVolunteer.id, item, qty + 1)}
                        className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-full border hairline-rule bg-ivory-100 text-charcoal-700 hover:bg-ivory-200"
                      >
                        <Plus className="h-3 w-3" aria-hidden="true" />
                      </button>
                    </div>
                  </li>
                )
              })}
            </ul>
          </div>
        </section>

        <section className="lg:col-span-7">
          <InteractiveMap
            center={activeVolunteer.coordinates}
            zoom={12}
            heightClass="h-[430px]"
            pins={mapPins}
            caption="Forest pin: active volunteer · Orange pins: open cases · Charcoal pins: assigned to you"
          />
        </section>
      </div>

      {/* Nearby Matching & Status Tracking Queue */}
      <section className="border-t hairline-rule pt-10">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-editorial m-0 text-2xl font-normal text-charcoal-900">
              Nearby matched cases
            </h2>
            <p className="m-0 mt-1 text-xs text-charcoal-500">
              Ranked by explainable urgency score and haversine distance from {activeVolunteer.neighbourhood}.
            </p>
          </div>
          <div className="flex gap-1.5">
            {(
              [
                ['active', 'Active queue'],
                ['mine', 'Assigned to me'],
                ['all', 'All cases'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={[
                  'cursor-pointer rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors',
                  filter === key
                    ? 'border-forest-800 bg-forest-800 text-ivory-50'
                    : 'border-charcoal-900/15 bg-ivory-50 text-charcoal-700 hover:bg-ivory-200',
                ].join(' ')}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-6 space-y-4">
          {rankedReports.length === 0 ? (
            <p className="rounded-lg border hairline-rule bg-ivory-50 p-6 text-sm text-charcoal-500">
              No cases match this filter yet.
            </p>
          ) : (
            rankedReports.map(({ report, distanceKm }) => {
              const withinRadius = distanceKm <= activeVolunteer.radiusKm
              const isMine = report.assignedVolunteerId === activeVolunteer.id
              const assignedVol = volunteers.find((v) => v.id === report.assignedVolunteerId)

              return (
                <article
                  key={report.id}
                  className="rounded-lg border hairline-rule bg-ivory-50 p-5 md:p-6"
                >
                  <div className="flex flex-col justify-between gap-4 md:flex-row md:items-start">
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span className="font-mono text-xs font-semibold text-charcoal-900">
                          {report.id}
                        </span>
                        <UrgencyBadge level={report.urgency.level} score={report.urgency.score} />
                        <StatusBadge status={report.status} />
                        <span
                          className={[
                            'rounded-full px-2.5 py-0.5 text-[11px] font-medium',
                            withinRadius
                              ? 'bg-forest-100 text-forest-800'
                              : 'bg-ivory-200 text-charcoal-600',
                          ].join(' ')}
                        >
                          {formatDistance(distanceKm)} away
                          {withinRadius ? ' · in radius' : ' · outside radius'}
                        </span>
                      </div>

                      <h3 className="font-editorial m-0 text-xl font-normal text-charcoal-900">
                        {SPECIES_LABELS[report.species]} — {report.neighbourhood}
                      </h3>
                      <p className="m-0 text-xs text-charcoal-700">{report.locationLabel}</p>
                      <p className="m-0 max-w-2xl text-xs leading-relaxed text-charcoal-500">
                        {report.notes}
                      </p>

                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {report.conditions.map((cond) => (
                          <span
                            key={cond}
                            className="rounded-full bg-ivory-200/80 px-2.5 py-0.5 text-[10px] font-medium text-charcoal-700"
                          >
                            {CONDITION_LABELS[cond]}
                          </span>
                        ))}
                      </div>

                      <p className="m-0 pt-1 text-[11px] text-charcoal-500">
                        Logged {timeAgo(report.createdAt)} · {report.ambientTempC}°C / {report.windKph} km/h wind
                        {assignedVol && ` · Assigned to ${assignedVol.name}`}
                      </p>
                    </div>

                    {/* Lifecycle Actions */}
                    <div className="flex shrink-0 flex-wrap gap-2">
                      {(report.status === 'pending' || report.status === 'declined') && (
                        <button
                          type="button"
                          onClick={() => updateReportStatus(report.id, 'accepted', activeVolunteer.id)}
                          className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-forest-800 px-4 py-2 text-xs font-semibold text-ivory-50 transition-colors hover:bg-forest-900"
                        >
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          Accept task
                        </button>
                      )}

                      {isMine && report.status === 'accepted' && (
                        <>
                          <button
                            type="button"
                            onClick={() => updateReportStatus(report.id, 'en_route', activeVolunteer.id)}
                            className="cursor-pointer rounded-full bg-rescue-600 px-4 py-2 text-xs font-semibold text-ivory-50 hover:bg-rescue-700"
                          >
                            Mark en route
                          </button>
                          <button
                            type="button"
                            onClick={() => updateReportStatus(report.id, 'declined')}
                            className="inline-flex cursor-pointer items-center gap-1 rounded-full border hairline-rule bg-ivory-100 px-3 py-2 text-xs font-medium text-charcoal-700 hover:bg-ivory-200"
                          >
                            <X className="h-3.5 w-3.5" aria-hidden="true" />
                            Release
                          </button>
                        </>
                      )}

                      {isMine && report.status === 'en_route' && (
                        <button
                          type="button"
                          onClick={() => updateReportStatus(report.id, 'sheltered', activeVolunteer.id)}
                          className="cursor-pointer rounded-full bg-forest-800 px-4 py-2 text-xs font-semibold text-ivory-50 hover:bg-forest-900"
                        >
                          Mark sheltered
                        </button>
                      )}

                      {report.status === 'sheltered' && (
                        <button
                          type="button"
                          onClick={() => updateReportStatus(report.id, 'closed', report.assignedVolunteerId)}
                          className="cursor-pointer rounded-full border hairline-rule bg-ivory-100 px-4 py-2 text-xs font-medium text-charcoal-700 hover:bg-ivory-200"
                        >
                          Close case
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              )
            })
          )}
        </div>
      </section>
    </div>
  )
}
