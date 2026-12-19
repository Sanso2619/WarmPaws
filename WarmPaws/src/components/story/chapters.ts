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
    id: 'quiet-winter',
    numeral: 'I',
    eyebrow: 'A quiet winter',
    title: 'When the streets grow still, the frost settles in.',
    body: 'Soft snow covers the pavements and familiar lanes fall quiet. Fresh pawprints lead away from the open road toward the nearest sheltered corner.',
    metricLabel: 'Nightfall conditions',
    metricValue: 'Cold ground drains warmth fast',
    align: 'left',
    start: 0.0,
    end: 0.21,
  },
  {
    id: 'discovery',
    numeral: 'II',
    eyebrow: 'The discovery',
    title: 'Someone notices a breath hanging in the cold air.',
    body: 'Curled close beside concrete steps, a vulnerable animal stays still to conserve heat. Even a quiet glance is the first step toward keeping them safe.',
    metricLabel: 'First sign',
    metricValue: 'Shivering, stillness, exposed coat',
    align: 'right',
    start: 0.21,
    end: 0.44,
  },
  {
    id: 'danger',
    numeral: 'III',
    eyebrow: 'The danger',
    title: 'Wind chill, wet fur, and hidden warmth under vehicles.',
    body: 'Damp coats lose insulation quickly. Looking for shelter, small animals slip beneath parked cars and inside wheel arches before morning traffic begins.',
    metricLabel: 'Greatest winter risks',
    metricValue: 'Exposure, traffic, and engine starts',
    align: 'left',
    start: 0.44,
    end: 0.67,
  },
  {
    id: 'rescue-begins',
    numeral: 'IV',
    eyebrow: 'The rescue begins',
    title: 'One photograph. One clear pin. Help moves closer.',
    body: 'With no account needed, anyone can share what they see and where the animal is waiting. Local shelters review the report and send the right supplies.',
    metricLabel: 'What you share',
    metricValue: 'Photo, condition, and exact location',
    align: 'right',
    start: 0.67,
    end: 0.85,
  },
  {
    id: 'warmth',
    numeral: 'V',
    eyebrow: 'Warmth and protection',
    title: 'Every cold night can end inside reach.',
    body: 'Dry wool, blocked wind, calm hands, and a neighbourhood paying attention. Report an animal in minutes or explore how to protect the ones near you.',
    align: 'center',
    start: 0.85,
    end: 1.0,
    cta: {
      primaryLabel: 'Report an Animal',
      primaryTo: '/report',
      secondaryLabel: 'Track a Report',
      secondaryTo: '/track',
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
