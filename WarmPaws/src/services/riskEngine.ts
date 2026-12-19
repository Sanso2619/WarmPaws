import type {
  AnimalCondition,
  NeighbourhoodRisk,
  NeighbourhoodRiskFactor,
  ResourceItem,
  Species,
  SpeciesSuggestion,
  UrgencyBreakdown,
  UrgencyFactor,
  UrgencyLevel,
} from '@/services/types'

/**
 * Transparent, explainable urgency scoring (0–100).
 * Every contributing factor is returned for plain-language review.
 * Not a veterinary diagnosis or clinically validated predictor.
 */
export function calculateUrgency(input: {
  conditions: AnimalCondition[]
  ambientTempC: number
  windKph: number
  species: Species
}): UrgencyBreakdown {
  const factors: UrgencyFactor[] = []

  if (input.ambientTempC <= 4) {
    factors.push({
      label: 'Severe cold exposure',
      points: 28,
      detail: `${input.ambientTempC}°C outside temperature`,
    })
  } else if (input.ambientTempC <= 8) {
    factors.push({
      label: 'Low temperature',
      points: 20,
      detail: `${input.ambientTempC}°C outside temperature`,
    })
  } else if (input.ambientTempC <= 13) {
    factors.push({
      label: 'Chilly conditions',
      points: 10,
      detail: `${input.ambientTempC}°C outside temperature`,
    })
  }

  if (input.windKph >= 18) {
    factors.push({
      label: 'Strong wind chill',
      points: 10,
      detail: `${input.windKph} km/h wind increases heat loss`,
    })
  } else if (input.windKph >= 10) {
    factors.push({
      label: 'Moderate wind',
      points: 5,
      detail: `${input.windKph} km/h breeze speeds up cooling`,
    })
  }

  const conditionWeights: Record<AnimalCondition, { points: number; label: string; detail: string }> = {
    moving_normally: { points: 0, label: 'Moving normally', detail: 'Animal is mobile and responsive' },
    lethargic: { points: 24, label: 'Weak or unable to stand', detail: 'Needs prompt shelter assessment' },
    injured: { points: 22, label: 'Visible injury', detail: 'Reduced mobility limits seeking warmth' },
    dehydrated: { points: 22, label: 'Unresponsive / dehydrated', detail: 'Requires immediate responder attention' },
    wet_coat: { points: 18, label: 'Wet or exposed coat', detail: 'Wet fur loses insulating warmth rapidly' },
    under_vehicle: { points: 16, label: 'Under vehicle', detail: 'Immediate risk if the vehicle starts' },
    young_or_senior: { points: 15, label: 'Very young or alone', detail: 'Younger animals lose heat fastest' },
    shivering: { points: 14, label: 'Visible shivering', detail: 'Active sign of cold discomfort' },
    no_shelter: { points: 9, label: 'No shelter nearby', detail: 'Exposed to open air and frost' },
    other: { points: 6, label: 'Other concern', detail: 'Marked for closer review' },
  }

  for (const cond of input.conditions) {
    const meta = conditionWeights[cond]
    if (meta && meta.points > 0) {
      factors.push({ label: meta.label, points: meta.points, detail: meta.detail })
    }
  }

  if (input.species === 'bird' || input.species === 'cat') {
    factors.push({
      label: 'Small body size',
      points: 6,
      detail: 'Smaller animals cool down faster in winter wind',
    })
  }

  const rawTotal = factors.reduce((sum, f) => sum + f.points, 0)
  const score = Math.min(100, Math.max(0, Math.round(rawTotal)))

  const level: UrgencyLevel =
    score >= 72 ? 'critical' : score >= 48 ? 'high' : score >= 25 ? 'moderate' : 'low'

  return { score, level, factors }
}

/**
 * Explainable neighbourhood winter-risk prioritisation (0–100).
 * Combines temperature, shelter/volunteer gaps, recent sightings, and wind.
 */
export function calculateNeighbourhoodRisk(input: {
  id: string
  name: string
  coordinates: { lat: number; lng: number }
  radiusM: number
  tempC: number
  windKph: number
  openReports: number
  shelterCapacity: number
  activeVolunteers: number
  recentSightings: number
  unmetNeeds: Array<{ item: ResourceItem; deficit: number; priority: UrgencyLevel }>
}): NeighbourhoodRisk {
  const coldRaw = Math.min(100, Math.max(0, Math.round(((15 - input.tempC) / 13) * 100)))
  const windRaw = Math.min(100, Math.max(0, Math.round((input.windKph / 28) * 100)))
  const demandRatio =
    input.shelterCapacity > 0
      ? input.openReports / Math.max(1, input.shelterCapacity)
      : input.openReports
  const shelterGapRaw = Math.min(
    100,
    Math.round(demandRatio * 42 + Math.max(0, 4 - input.activeVolunteers) * 12),
  )
  const sightingRaw = Math.min(100, Math.round((input.recentSightings / 16) * 100))

  const factors: NeighbourhoodRiskFactor[] = [
    {
      name: 'Cold exposure',
      weight: 0.35,
      rawScore: coldRaw,
      weightedPoints: Math.round(coldRaw * 0.35),
      explanation: `${input.tempC}°C low temperature increases overnight risk below 8°C.`,
    },
    {
      name: 'Shelter & team capacity gap',
      weight: 0.3,
      rawScore: shelterGapRaw,
      weightedPoints: Math.round(shelterGapRaw * 0.3),
      explanation: `${input.openReports} open cases against ${input.shelterCapacity} shelter spots.`,
    },
    {
      name: 'Recent sighting density',
      weight: 0.2,
      rawScore: sightingRaw,
      weightedPoints: Math.round(sightingRaw * 0.2),
      explanation: `${input.recentSightings} community sightings recorded recently.`,
    },
    {
      name: 'Wind chill',
      weight: 0.15,
      rawScore: windRaw,
      weightedPoints: Math.round(windRaw * 0.15),
      explanation: `${input.windKph} km/h wind across exposed lanes.`,
    },
  ]

  const overallScore = Math.min(
    100,
    factors.reduce((sum, f) => sum + f.weightedPoints, 0),
  )

  const level: UrgencyLevel =
    overallScore >= 72
      ? 'critical'
      : overallScore >= 52
        ? 'high'
        : overallScore >= 32
          ? 'moderate'
          : 'low'

  return {
    ...input,
    overallScore,
    level,
    factors,
    isSimulated: true,
  }
}

/**
 * Simple local keyword suggestion used when no visual classification service
 * is attached. Always requires explicit human confirmation.
 */
export function suggestSpeciesLocally(
  fileName: string,
  notes: string,
): SpeciesSuggestion {
  const haystack = `${fileName} ${notes}`.toLowerCase()

  if (/\b(cat|kitten|feline|meow|wheel|bonnet|engine)\b/.test(haystack)) {
    return {
      species: 'cat',
      confidence: 0.76,
      source: 'local_heuristic',
      rationale: 'Matched description cues for a cat or kitten. Please confirm visually.',
    }
  }
  if (/\b(cow|calf|cattle|bovine|bull)\b/.test(haystack)) {
    return {
      species: 'cow',
      confidence: 0.81,
      source: 'local_heuristic',
      rationale: 'Matched description cues for cattle or a calf. Please confirm visually.',
    }
  }
  if (/\b(bird|pigeon|crow|sparrow|wing|beak|owl|kite)\b/.test(haystack)) {
    return {
      species: 'bird',
      confidence: 0.74,
      source: 'local_heuristic',
      rationale: 'Matched description cues for a bird. Please confirm visually.',
    }
  }
  if (/\b(monkey|deer|fox|jackal|nilgai|squirrel|wild|wildlife)\b/.test(haystack)) {
    return {
      species: 'wildlife',
      confidence: 0.7,
      source: 'local_heuristic',
      rationale: 'Matched description cues for wildlife. Please confirm visually.',
    }
  }
  if (/\b(dog|pup|puppy|canine|hound|stray|bark)\b/.test(haystack)) {
    return {
      species: 'dog',
      confidence: 0.82,
      source: 'local_heuristic',
      rationale: 'Matched description cues for a dog or puppy. Please confirm visually.',
    }
  }

  return {
    species: 'other',
    confidence: 0.35,
    source: 'local_heuristic',
    rationale: 'Please select the animal type you see directly.',
  }
}
