import { useState } from 'react'
import { CloudOff, CloudUpload, CheckCircle2 } from 'lucide-react'
import {
  InteractiveMap,
  type MapPin,
  type MapRiskCircle,
} from '@/components/common/InteractiveMap'
import { UrgencyBadge } from '@/components/common/UrgencyBadge'
import { getAwsIntegrationStatuses } from '@/services/apiClient'
import { useWarmPawsStore } from '@/services/dataStore'
import { DEMO_CITY_CENTER } from '@/services/mockData'
import { RESOURCE_LABELS, SPECIES_LABELS } from '@/services/types'

export default function AdminHome() {
  const { reports, volunteers, neighbourhoodRisks } = useWarmPawsStore()
  const [selectedId, setSelectedId] = useState<string>(neighbourhoodRisks[0]?.id ?? '')
  const awsStatuses = getAwsIntegrationStatuses()

  const selectedArea =
    neighbourhoodRisks.find((n) => n.id === selectedId) ?? neighbourhoodRisks[0]

  const openReportsCount = reports.filter(
    (r) => r.status !== 'sheltered' && r.status !== 'closed',
  ).length
  const totalUnmetItems = neighbourhoodRisks.reduce(
    (sum, n) => sum + n.unmetNeeds.reduce((acc, u) => acc + u.deficit, 0),
    0,
  )

  const circles: MapRiskCircle[] = neighbourhoodRisks.map((area) => ({
    id: area.id,
    center: area.coordinates,
    radiusM: area.radiusM,
    level: area.level,
    label: area.name,
    score: area.overallScore,
  }))

  const pins: MapPin[] = reports
    .filter((r) => r.status !== 'closed')
    .map((r) => ({
      id: r.id,
      position: r.coordinates,
      title: `${r.id} · ${SPECIES_LABELS[r.species]}`,
      subtitle: `${r.neighbourhood} · urgency ${r.urgency.score}`,
      tone: r.urgency.level === 'critical' ? 'rescue' : 'charcoal',
    }))

  return (
    <div className="space-y-12">
      <header className="border-b hairline-rule pb-8">
        <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-forest-700">
          04 · Predict
        </p>
        <div className="mt-3 flex flex-col justify-between gap-4 md:flex-row md:items-end">
          <h1 className="font-editorial m-0 text-[clamp(2rem,4vw,3.1rem)] font-normal leading-[1.08] text-charcoal-900">
            Explainable winter-risk &amp; needs
          </h1>
          <span className="w-fit rounded-full border border-rescue-200 bg-rescue-50 px-3 py-1 text-[11px] font-medium text-rescue-800">
            Simulated demo data · deterministic formula
          </span>
        </div>
      </header>

      {/* Restrained editorial summary row */}
      <section className="grid grid-cols-2 gap-8 border-b hairline-rule pb-8 md:grid-cols-4">
        <div>
          <div className="font-editorial text-4xl font-normal tabular-nums text-rescue-600">
            {selectedArea?.overallScore ?? 0}
          </div>
          <p className="m-0 mt-1 text-xs uppercase tracking-[0.12em] text-charcoal-500">
            Selected area risk
          </p>
        </div>
        <div>
          <div className="font-editorial text-4xl font-normal tabular-nums text-charcoal-900">
            {openReportsCount}
          </div>
          <p className="m-0 mt-1 text-xs uppercase tracking-[0.12em] text-charcoal-500">
            Open rescue cases
          </p>
        </div>
        <div>
          <div className="font-editorial text-4xl font-normal tabular-nums text-forest-800">
            {volunteers.filter((v) => v.availability === 'available').length}
          </div>
          <p className="m-0 mt-1 text-xs uppercase tracking-[0.12em] text-charcoal-500">
            Volunteers available
          </p>
        </div>
        <div>
          <div className="font-editorial text-4xl font-normal tabular-nums text-charcoal-900">
            {totalUnmetItems}
          </div>
          <p className="m-0 mt-1 text-xs uppercase tracking-[0.12em] text-charcoal-500">
            Unmet supply units
          </p>
        </div>
      </section>

      {/* Risk Map + Explainable Breakdown */}
      <div className="grid gap-8 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <InteractiveMap
            center={DEMO_CITY_CENTER}
            zoom={11}
            heightClass="h-[420px]"
            circles={circles}
            pins={pins}
            caption="Shaded rings show neighbourhood cold-risk priority (orange = critical/high, blue = moderate, green = low)"
          />
        </div>

        {selectedArea && (
          <section className="rounded-lg border hairline-rule bg-ivory-50 p-6 lg:col-span-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="m-0 text-[10px] font-semibold uppercase tracking-[0.16em] text-charcoal-500">
                  Factor Breakdown
                </p>
                <h2 className="font-editorial m-0 mt-1 text-2xl font-normal text-charcoal-900">
                  {selectedArea.name}
                </h2>
              </div>
              <UrgencyBadge level={selectedArea.level} score={selectedArea.overallScore} />
            </div>

            <p className="m-0 mt-3 text-xs text-charcoal-500">
              {selectedArea.tempC}°C forecast · {selectedArea.windKph} km/h wind ·{' '}
              {selectedArea.openReports} open reports · {selectedArea.shelterCapacity} shelter slots
            </p>

            <div className="mt-6 space-y-4">
              {selectedArea.factors.map((factor) => (
                <div key={factor.name} className="space-y-1.5">
                  <div className="flex items-baseline justify-between gap-2 text-xs">
                    <span className="font-medium text-charcoal-900">
                      {factor.name}{' '}
                      <span className="text-charcoal-400">({Math.round(factor.weight * 100)}%)</span>
                    </span>
                    <span className="font-mono font-semibold text-forest-800">
                      +{factor.weightedPoints} pts
                    </span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-ivory-200">
                    <div
                      className="h-full rounded-full bg-forest-800 transition-all duration-300"
                      style={{ width: `${factor.rawScore}%` }}
                    />
                  </div>
                  <p className="m-0 text-[11px] text-charcoal-500">{factor.explanation}</p>
                </div>
              ))}
            </div>

            <p className="m-0 mt-6 border-t hairline-rule pt-3 text-[11px] leading-relaxed text-charcoal-500">
              Formula source: <code className="text-[10px]">src/services/riskEngine.ts</code>. Pure
              weighted model with no hidden black-box ML claims. Ready to run on AWS EventBridge +
              Lambda once deployed.
            </p>
          </section>
        )}
      </div>

      {/* Neighbourhood Risk Ranking + Unmet Needs */}
      <section className="grid gap-10 border-t hairline-rule pt-10 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <h2 className="font-editorial m-0 text-2xl font-normal text-charcoal-900">
            Neighbourhood priority ranking
          </h2>
          <p className="m-0 mt-1 text-xs text-charcoal-500">
            Select a row to inspect its exact weighted factor breakdown above.
          </p>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[480px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b hairline-rule text-[10px] uppercase tracking-[0.14em] text-charcoal-500">
                  <th className="py-2.5 pr-3 font-medium">Neighbourhood</th>
                  <th className="py-2.5 pr-3 font-medium">Weather</th>
                  <th className="py-2.5 pr-3 font-medium">Open / Cap.</th>
                  <th className="py-2.5 font-medium">Score</th>
                </tr>
              </thead>
              <tbody>
                {neighbourhoodRisks.map((area) => {
                  const isSelected = area.id === selectedArea?.id
                  return (
                    <tr
                      key={area.id}
                      onClick={() => setSelectedId(area.id)}
                      className={[
                        'cursor-pointer border-b hairline-rule transition-colors',
                        isSelected ? 'bg-forest-100/60' : 'hover:bg-ivory-200/50',
                      ].join(' ')}
                    >
                      <td className="py-3 pr-3 font-medium text-charcoal-900">{area.name}</td>
                      <td className="py-3 pr-3 text-charcoal-700">
                        {area.tempC}°C · {area.windKph} km/h
                      </td>
                      <td className="py-3 pr-3 font-mono text-charcoal-700">
                        {area.openReports} / {area.shelterCapacity}
                      </td>
                      <td className="py-3">
                        <UrgencyBadge level={area.level} score={area.overallScore} />
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>

        <div className="lg:col-span-5">
          <h2 className="font-editorial m-0 text-2xl font-normal text-charcoal-900">
            Unmet resource needs
          </h2>
          <p className="m-0 mt-1 text-xs text-charcoal-500">
            Estimated supply deficits across priority corridors (simulated demo figures).
          </p>

          <ul className="m-0 mt-4 list-none divide-y divide-charcoal-900/12 p-0">
            {neighbourhoodRisks.flatMap((area) =>
              area.unmetNeeds.map((need) => (
                <li
                  key={`${area.id}-${need.item}`}
                  className="flex items-center justify-between gap-3 py-3 text-xs"
                >
                  <div>
                    <div className="font-medium text-charcoal-900">
                      {RESOURCE_LABELS[need.item]}
                    </div>
                    <div className="text-charcoal-500">{area.name}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-semibold text-charcoal-900">
                      −{need.deficit}
                    </span>
                    <UrgencyBadge level={need.priority} />
                  </div>
                </li>
              )),
            )}
          </ul>
        </div>
      </section>

      {/* Honest AWS Integration Status Table */}
      <section className="border-t hairline-rule pt-10">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <div>
            <h2 className="font-editorial m-0 text-2xl font-normal text-charcoal-900">
              AWS integration status
            </h2>
            <p className="m-0 mt-1 text-xs text-charcoal-500">
              Honest runtime audit. Services are never marked connected unless actually configured.
            </p>
          </div>
          <span className="text-[11px] font-medium text-charcoal-500">
            See <code>docs/AWS_SETUP.md</code> for provisioning steps
          </span>
        </div>

        <div className="mt-5 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {awsStatuses.map((item) => {
            const Icon =
              item.mode === 'configured_unverified'
                ? CheckCircle2
                : item.mode === 'adapter_ready'
                  ? CloudUpload
                  : CloudOff

            const badgeClass =
              item.mode === 'configured_unverified'
                ? 'bg-forest-100 text-forest-800'
                : item.mode === 'adapter_ready'
                  ? 'bg-ice-100 text-ice-900'
                  : 'bg-ivory-200 text-charcoal-600'

            const badgeLabel =
              item.mode === 'configured_unverified'
                ? 'Configured (unverified)'
                : item.mode === 'adapter_ready'
                  ? 'Adapter ready'
                  : 'Not connected'

            return (
              <article
                key={item.id}
                className="flex flex-col rounded-lg border hairline-rule bg-ivory-50 p-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Icon className="h-4 w-4 text-charcoal-500" aria-hidden="true" />
                    <h3 className="m-0 text-sm font-semibold text-charcoal-900">{item.service}</h3>
                  </div>
                </div>
                <span className={`mt-2 w-fit rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] ${badgeClass}`}>
                  {badgeLabel}
                </span>
                <p className="m-0 mt-2.5 flex-1 text-xs leading-relaxed text-charcoal-700">
                  {item.detail}
                </p>
                {item.envHint && (
                  <p className="m-0 mt-2 font-mono text-[10px] text-charcoal-500">
                    Env: {item.envHint}
                  </p>
                )}
              </article>
            )
          })}
        </div>
      </section>
    </div>
  )
}
