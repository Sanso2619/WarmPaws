import { Link } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'

const STEPS = [
  {
    number: '01',
    title: 'Find an animal that needs help',
    body: 'Pause at a calm distance and check whether the animal appears cold, wet, injured, unable to stand, or sheltering in an unsafe spot like underneath a vehicle.',
  },
  {
    number: '02',
    title: 'Share a photograph and exact location',
    body: 'No account is needed. Take or upload a clear photo, pick what you observe, and place the pin directly where the animal was found so responders know where to look.',
  },
  {
    number: '03',
    title: 'WarmPaws creates a rescue case',
    body: 'Your report receives a unique tracking ID right away. While you wait, clear safety guidance helps you keep yourself and the animal calm without causing harm.',
  },
  {
    number: '04',
    title: 'An authorised shelter reviews and responds',
    body: 'Shelter teams see the photograph, location, and urgency notes in their incoming queue. They can accept the case, assign a team, and bring blankets, water, or transport.',
  },
  {
    number: '05',
    title: 'Follow progress with your tracking ID',
    body: 'Enter your case ID at any time to see updates from submission through rescue and closure—without ever needing to sign up or share private details publicly.',
  },
] as const

export default function HowItWorksPage() {
  return (
    <div className="space-y-16">
      <header className="max-w-3xl border-b hairline-rule pb-10">
        <p className="m-0 text-xs font-semibold uppercase tracking-[0.16em] text-forest-700">
          How It Works
        </p>
        <h1 className="font-editorial m-0 mt-3 text-[clamp(2.3rem,4.5vw,3.75rem)] font-normal leading-[1.06] text-charcoal-900">
          Calm, clear help in five simple steps.
        </h1>
        <p className="mb-0 mt-4 text-base leading-relaxed text-charcoal-700 md:text-lg">
          WarmPaws is designed so anyone—standing outside in cold weather, on any phone—can report
          a vulnerable animal quickly and follow its path to safety.
        </p>
      </header>

      <ol className="m-0 list-none divide-y divide-charcoal-900/12 p-0">
        {STEPS.map((step) => (
          <li
            key={step.number}
            className="grid gap-4 py-10 md:grid-cols-12 md:items-baseline md:gap-8"
          >
            <span className="font-editorial text-2xl text-rescue-600 md:col-span-2">
              {step.number}
            </span>
            <h2 className="font-editorial m-0 text-2xl font-normal text-charcoal-900 md:col-span-4 md:text-3xl">
              {step.title}
            </h2>
            <p className="m-0 text-base leading-relaxed text-charcoal-700 md:col-span-6">
              {step.body}
            </p>
          </li>
        ))}
      </ol>

      <section className="grid gap-8 border-t hairline-rule pt-12 md:grid-cols-12 md:items-center">
        <div className="md:col-span-8">
          <h2 className="font-editorial m-0 text-3xl font-normal text-forest-900">
            Ready to help an animal tonight?
          </h2>
          <p className="mb-0 mt-2 text-base text-charcoal-700">
            Reporting takes under two minutes and never requires registration.
          </p>
        </div>
        <div className="flex flex-wrap gap-3 md:col-span-4 md:justify-end">
          <Link
            to="/report"
            className="inline-flex min-h-12 items-center gap-2 rounded-full bg-rescue-600 px-6 py-3 text-sm font-semibold text-ivory-50 no-underline transition-colors hover:bg-rescue-700"
          >
            Report an Animal
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
          <Link
            to="/track"
            className="inline-flex min-h-12 items-center rounded-full border border-charcoal-900/18 bg-ivory-50 px-5 py-3 text-sm font-medium text-charcoal-900 no-underline hover:bg-ivory-200"
          >
            Track a Report
          </Link>
        </div>
      </section>
    </div>
  )
}
