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
 * Every point contribution is returned so volunteers and admins can inspect why
 * a case received its priority level.
 */
export function calculateUrgency(input: {
  conditions: AnimalCondition[]
  ambientTempC: number
  windKph: number
  species: Species
}): UrgencyBreakdown {
  const factors: UrgencyFactor[] = []

  // Temperature exposure contribution (max 28)
  if (input.ambientTempC <= 4) {
    factors.push({
      label: 'Severe cold exposure',
      points: 28,
      detail: `${input.ambientTempC}°C ambient temperature (critical threshold ≤ 4°C)`,
    })
  } else if (input.ambientTempC <= 8) {
    factors.push({
      label: 'Low ambient temperature',
      points: 20,
      detail: `${input.ambientTempC}°C ambient temperature (high-risk threshold ≤ 8°C)`,
    })
  } else if (input.ambientTempC <= 13) {
    factors.push({
      label: 'Chilly conditions',
      points: 10,
      detail: `${input.ambientTempC}°C ambient temperature`,
    })
  }

  // Wind chill factor (max 10)
  if (input.windKph >= 18) {
    factors.push({
      label: 'High wind chill',
      points: 10,
      detail: `${input.windKph} km/h wind speeds increase convective heat loss`,
    })
  } else if (input.windKph >= 10) {
    factors.push({
      label: 'Moderate wind',
      points: 5,
      detail: `${input.windKph} km/h breeze accelerates cooling`,
    })
  }

  // Observed condition weights
  const conditionWeights: Record<AnimalCondition, { points: number; label: string; detail: string }> = {
    lethargic: { points: 24, label: 'Lethargic / unresponsive', detail: 'Possible advanced hypothermia or shock' },
    injured: { points: 22, label: 'Visible injury', detail: 'Reduced mobility prevents finding warmth' },
    wet_coat: { points: 18, label: 'Wet or iced coat', detail: 'Wet fur loses nearly all insulating value' },
    under_vehicle: { points: 16, label: 'Under vehicle', detail: 'Immediate crush or engine-start danger' },
    young_or_senior: { points: 15, label: 'Vulnerable age', detail: 'Puppies, kittens & seniors lose heat fastest' },
    shivering: { points: 14, label: 'Active shivering', detail: 'Early physiological sign of cold stress' },
    no_shelter: { points: 9, label: 'No shelter nearby', detail: 'Fully exposed to night air and frost' },
    dehydrated: { points: 8, label: 'Dehydrated / weak', detail: 'Freezing water limits safe hydration' },
  }

  for (const cond of input.conditions) {
    const meta = conditionWeights[cond]
    factors.push({ label: meta.label, points: meta.points, detail: meta.detail })
  }

  // Small-body vulnerability modifier
  if (input.species === 'bird' || input.species === 'cat') {
    factors.push({
      label: 'Small body mass',
      points: 6,
      detail: 'Higher surface-area-to-volume ratio accelerates cooling',
    })
  }

  const rawTotal = factors.reduce((sum, f) => sum + f.points, 0)
  const score = Math.min(100, Math.max(0, Math.round(rawTotal)))

  const level: UrgencyLevel =
    score >= 72 ? 'critical' : score >= 48 ? 'high' : score >= 25 ? 'moderate' : 'low'

  return { score, level, factors }
}

/**
 * Computes explainable neighbourhood winter-risk priority from verifiable inputs.
 * Designed so the exact same pure formula can run inside an AWS Lambda /
 * EventBridge scheduled job when backend infrastructure is deployed.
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
  const shelterGapRaw = Math.min(100, Math.round(demandRatio * 42 + Math.max(0, 4 - input.activeVolunteers) * 12))
  const sightingRaw = Math.min(100, Math.round((input.recentSightings / 16) * 100))

  const factors: NeighbourhoodRiskFactor[] = [
    {
      name: 'Ambient cold exposure',
      weight: 0.35,
      rawScore: coldRaw,
      weightedPoints: Math.round(coldRaw * 0.35),
      explanation: `${input.tempC}°C forecast low; risk rises sharply below 8°C.`,
    },
    {
      name: 'Shelter & volunteer deficit',
      weight: 0.3,
      rawScore: shelterGapRaw,
      weightedPoints: Math.round(shelterGapRaw * 0.3),
      explanation: `${input.openReports} open reports vs. ${input.shelterCapacity} shelter slots and ${input.activeVolunteers} active volunteers.`,
    },
    {
      name: 'Unresolved sighting density',
      weight: 0.2,
      rawScore: sightingRaw,
      weightedPoints: Math.round(sightingRaw * 0.2),
      explanation: `${input.recentSightings} community sightings logged in the last 48 hours.`,
    },
    {
      name: 'Wind chill acceleration',
      weight: 0.15,
      rawScore: windRaw,
      weightedPoints: Math.round(windRaw * 0.15),
      explanation: `${input.windKph} km/h wind speed across open corridors.`,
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
 * Local heuristic placeholder for Amazon Bedrock species suggestions.
 * Clearly labelled as simulated (`source: 'local_heuristic'`) and always
 * requires explicit human confirmation before submission.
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
      rationale: 'Matched text/filename hint for cat or warm-engine shelter context. Please confirm visually.',
    }
  }
  if (/\b(cow|calf|cattle|bovine|bull)\b/.test(haystack)) {
    return {
      species: 'cow',
      confidence: 0.81,
      source: 'local_heuristic',
      rationale: 'Matched text/filename hint for cattle/calf. Please confirm visually.',
    }
  }
  if (/\b(bird|pigeon|crow|sparrow|wing|beak|owl|kite)\b/.test(haystack)) {
    return {
      species: 'bird',
      confidence: 0.74,
      source: 'local_heuristic',
      rationale: 'Matched text/filename hint for grounded bird. Please confirm visually.',
    }
  }
  if (/\b(dog|pup|puppy|canine|hound|stray|bark)\b/.test(haystack)) {
    return {
      species: 'dog',
      confidence: 0.82,
      source: 'local_heuristic',
      rationale: 'Matched text/filename hint for dog/puppy. Please confirm visually.',
    }
  }

  return {
    species: 'dog',
    confidence: 0.41,
    source: 'local_heuristic',
    rationale: 'No visual model connected (Amazon Bedrock pending). Default low-confidence suggestion — human confirmation required.',
  }
}
