import type { AnimalCondition, Species } from '@/services/types'

export interface GuidanceItem {
  id: string
  title: string
  steps: string[]
  caution: string
}

const GENERAL_COLD_GUIDANCE: GuidanceItem = {
  id: 'general-cold',
  title: 'Immediate cold-weather stabilisation',
  steps: [
    'Approach slowly from the side in a calm voice; frightened, cold animals may bite defensively.',
    'Move the animal off bare concrete or damp ground onto cardboard, a dry wool blanket, or straw.',
    'Offer small sips of lukewarm (not hot) water only if the animal is alert and able to swallow.',
    'Rewarm gradually. Never use direct boiling-hot pads, hairdryers, or open heaters on chilled skin.',
  ],
  caution: 'If the animal is unconscious, bleeding, or breathing very slowly, contact a licensed veterinarian immediately.',
}

const SPECIES_SPECIFIC: Record<Species, GuidanceItem> = {
  dog: {
    id: 'dog-care',
    title: 'Street dog cold-exposure notes',
    steps: [
      'Check paws and muzzle for frostbite, cracked pads, or road salt residue; pat gently dry with a cloth.',
      'Place a wind-blocking box lined with dry straw or fleece—avoid wet newspapers or damp towels.',
      'Use a loose muzzle or towel wrap only if transporting an injured dog and safe to do so.',
    ],
    caution: 'Keep distance if the dog shows rigid posture or growls; coordinate with a trained volunteer.',
  },
  cat: {
    id: 'cat-care',
    title: 'Cat & kitten cold-exposure notes',
    steps: [
      'Always check under parked vehicles and inside wheel arches before starting any engine.',
      'Kittens lose body heat rapidly—wrap gently in a dry, pre-warmed cloth and place inside a ventilated carrier.',
      'Offer a sheltered entrance just large enough for one cat so wind cannot enter.',
    ],
    caution: 'Never force a feral cat out of an engine bay by revving or poking sharply; tap firmly and wait 2 minutes.',
  },
  cow: {
    id: 'cow-care',
    title: 'Cattle & calf winter notes',
    steps: [
      'Shield calves from direct north winds with burlap sacks, dry tarpaulin, or a dry straw bedding layer.',
      'Avoid moving an injured or downed animal yourself; clear nearby traffic and request a large-animal rescue team.',
    ],
    caution: 'Maintain a safe perimeter on foggy roads using hazard lights or reflective cones.',
  },
  bird: {
    id: 'bird-care',
    title: 'Grounded bird cold-exposure notes',
    steps: [
      'Lift gently with a soft cloth into a small ventilated cardboard box lined with paper towels.',
      'Place the box in a quiet, dim, moderately warm room away from pets until a wildlife rehabilitator arrives.',
    ],
    caution: 'Do not force water or milk into a bird’s beak; this can cause fatal aspiration.',
  },
  other: {
    id: 'other-care',
    title: 'General wildlife safety notes',
    steps: [
      'Observe from a respectful distance and document landmarks without handling unfamiliar wildlife.',
      'Prevent crowds or vehicle headlights from stressing the animal while a trained responder is en route.',
    ],
    caution: 'Do not attempt to feed or trap wild animals without guidance from a licensed wildlife officer.',
  },
}

const CONDITION_OVERRIDES: Partial<Record<AnimalCondition, string>> = {
  wet_coat: 'Priority: dry the coat immediately with absorbent dry towels before insulating—wet fur accelerates hypothermia.',
  under_vehicle: 'Priority: place a visible note on the windshield and warn the driver before any ignition attempt.',
  injured: 'Priority: minimise movement; use a rigid flat board or blanket sling only if immediate danger exists.',
  lethargic: 'Priority: urgent veterinary assessment required—gradual core warming during safe transport.',
}

export function getReviewedSafetyGuidance(
  species: Species,
  conditions: AnimalCondition[],
): {
  general: GuidanceItem
  speciesGuide: GuidanceItem
  conditionAlerts: string[]
  spokenScript: string
} {
  const speciesGuide = SPECIES_SPECIFIC[species]
  const conditionAlerts = conditions
    .map((c) => CONDITION_OVERRIDES[c])
    .filter((v): v is string => Boolean(v))

  const spokenParts = [
    `WarmPaws reviewed safety guidance for a ${species}.`,
    ...conditionAlerts,
    ...GENERAL_COLD_GUIDANCE.steps.slice(0, 3),
    speciesGuide.caution,
  ]

  return {
    general: GENERAL_COLD_GUIDANCE,
    speciesGuide,
    conditionAlerts,
    spokenScript: spokenParts.join(' '),
  }
}
