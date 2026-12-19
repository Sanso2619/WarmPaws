import type { AnimalCondition, Species } from '@/services/types'

export interface GuidanceItem {
  id: string
  title: string
  steps: string[]
  caution: string
}

const GENERAL_COLD_GUIDANCE: GuidanceItem = {
  id: 'general-cold',
  title: 'Immediate cold-weather care',
  steps: [
    'Approach slowly from the side in a calm voice; frightened or cold animals may defend themselves.',
    'Keep the animal off damp concrete or snow using cardboard, dry straw, or a wool blanket.',
    'Offer small sips of lukewarm (not hot) water only if the animal is alert and able to swallow.',
    'Warm gradually. Avoid placing hot water bottles, heaters, or hairdryers directly on chilled skin.',
  ],
  caution: 'If the animal is unresponsive, bleeding, or unable to stand, wait for a trained rescue team or veterinarian.',
}

const SPECIES_SPECIFIC: Record<Species, GuidanceItem> = {
  dog: {
    id: 'dog-care',
    title: 'Dogs',
    steps: [
      'Check paws and muzzle for wet fur, salt, or ice buildup and pat gently dry with a cloth.',
      'Provide a wind-blocking box lined with dry straw or fleece rather than damp blankets.',
      'Only attempt transport if the dog is calm and safe to handle.',
    ],
    caution: 'Keep a respectful distance if the dog appears stiff, fearful, or growls.',
  },
  cat: {
    id: 'cat-care',
    title: 'Cats & kittens',
    steps: [
      'Look carefully under parked vehicles and inside wheel arches before any engine is started.',
      'Wrap young kittens gently in a dry cloth and keep them inside a small ventilated box.',
      'Leave shelter openings small enough to block direct wind.',
    ],
    caution: 'Never force a startled cat out of an engine area by starting or revving the vehicle.',
  },
  cow: {
    id: 'cow-care',
    title: 'Cattle & livestock',
    steps: [
      'Block north-facing wind with burlap sheets, dry straw, or a tarp where safe to do so.',
      'Do not try to move a downed or injured animal yourself—keep nearby traffic clear.',
    ],
    caution: 'Use hazard lights or a visible warning marker on foggy roads while waiting for help.',
  },
  bird: {
    id: 'bird-care',
    title: 'Birds',
    steps: [
      'Gently place the bird using a soft cloth into a small ventilated box lined with paper towels.',
      'Keep the box quiet, dim, and mildly warm away from pets until trained assistance arrives.',
    ],
    caution: 'Do not force water or food into a bird’s beak.',
  },
  wildlife: {
    id: 'wildlife-care',
    title: 'Wildlife',
    steps: [
      'Keep a quiet, generous distance so the animal is not pushed into traffic or colder ground.',
      'Record exact landmarks and turn off bright headlights or flash photography.',
    ],
    caution: 'Do not attempt to capture or handle wild animals without a licensed responder.',
  },
  other: {
    id: 'other-care',
    title: 'Unsure / other animals',
    steps: [
      'Observe calmly from a safe distance and note visible landmarks for responders.',
      'Shield the animal from crowds or loud traffic noises where possible.',
    ],
    caution: 'Avoid direct handling if you are unsure of the species or risk of injury.',
  },
}

const CONDITION_OVERRIDES: Partial<Record<AnimalCondition, string>> = {
  wet_coat: 'Priority: gently dry wet fur with absorbent cloths before covering—damp coats lose warmth rapidly.',
  under_vehicle: 'Priority: place a visible note on the windshield so the driver checks before starting the engine.',
  injured: 'Priority: keep the animal still and warm where safe; avoid lifting an injured limb.',
  lethargic: 'Priority: urgent shelter or veterinary response needed—do not force water or food.',
  dehydrated: 'Priority: urgent check needed if unresponsive; call for trained assistance.',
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
  const speciesGuide = SPECIES_SPECIFIC[species] ?? SPECIES_SPECIFIC.other
  const conditionAlerts = conditions
    .map((c) => CONDITION_OVERRIDES[c])
    .filter((v): v is string => Boolean(v))

  const spokenParts = [
    `WarmPaws safety guidance for ${speciesGuide.title}.`,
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

export const ALL_SPECIES_GUIDES = SPECIES_SPECIFIC
export const GENERAL_WINTER_GUIDE = GENERAL_COLD_GUIDANCE
