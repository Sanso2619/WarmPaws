export interface StoryChapter {
  id: string
  numeral: string
  eyebrow: string
  title: string
  body: string
  metricLabel?: string
  metricValue?: string
  align: 'left' | 'right' | 'center'
  start: number
  end: number
  cta?: {
    primaryLabel: string
    primaryTo: string
    secondaryLabel: string
    secondaryTo: string
  }
}

export const STORY_CHAPTERS: StoryChapter[] = [
  {
    id: 'cold',
    numeral: 'I',
    eyebrow: 'Dusk · 4°C Ambient',
    title: 'When the city turns quiet, the cold begins.',
    body: 'Each winter night, street animals shelter on damp concrete and open curbs. Visible breath hangs in the air while heat drains rapidly into freezing ground.',
    metricLabel: 'Critical threshold',
    metricValue: '≤ 8°C exposed',
    align: 'left',
    start: 0.0,
    end: 0.21,
  },
  {
    id: 'risk',
    numeral: 'II',
    eyebrow: 'Nightfall · Compounding Hazards',
    title: 'Wind chill, wet coats, and warm engines.',
    body: 'A damp coat loses nearly all insulation. Searching for warmth, kittens crawl into wheel arches and under hoods while gusts cut across unguarded crossings.',
    metricLabel: 'Survival window',
    metricValue: 'Hours without dry cover',
    align: 'right',
    start: 0.21,
    end: 0.44,
  },
  {
    id: 'intervention',
    numeral: 'III',
    eyebrow: 'Dispatch · Human Confirmation',
    title: 'One photograph. One pin. A warm light moving closer.',
    body: 'Citizens log location, condition, and a photo. WarmPaws suggests the species for human confirmation, ranks urgency transparently, and guides the nearest responder.',
    metricLabel: 'Prioritisation',
    metricValue: 'Explainable 0–100 score',
    align: 'left',
    start: 0.44,
    end: 0.67,
  },
  {
    id: 'shelter',
    numeral: 'IV',
    eyebrow: 'Shelter · Coordinated Care',
    title: 'Dry wool, blocked wind, calm hands.',
    body: 'Volunteers accept cases matched to their distance and stocked supplies—blankets, insulated boxes, warm water flasks—tracking every transition until sheltered.',
    metricLabel: 'Lifecycle',
    metricValue: 'Pending → En route → Sheltered',
    align: 'right',
    start: 0.67,
    end: 0.85,
  },
  {
    id: 'hope',
    numeral: 'V',
    eyebrow: 'Dawn · Predictive Protection',
    title: 'Every cold night can end inside reach.',
    body: 'By turning sightings, weather exposure, and unmet supply gaps into clear neighbourhood priorities, communities can act before the frost settles.',
    align: 'center',
    start: 0.85,
    end: 1.0,
    cta: {
      primaryLabel: 'Report an animal',
      primaryTo: '/citizen',
      secondaryLabel: 'Explore the platform',
      secondaryTo: '/admin',
    },
  },
]

export function getActiveChapterIndex(progress: number): number {
  const clamped = Math.min(1, Math.max(0, progress))
  for (let i = STORY_CHAPTERS.length - 1; i >= 0; i--) {
    if (clamped >= STORY_CHAPTERS[i].start) return i
  }
  return 0
}
