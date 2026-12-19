import { randomBytes } from 'node:crypto'
import type {
  CommunityModerationDecision,
  CommunityPublicItemType,
  Coordinates,
  CreateCommunityItemRequest,
  ModerateCommunityItemRequest,
  Species,
  ValidationIssue,
} from '../types/index.ts'

const MAX_BODY_BYTES = 8 * 1024
export const DEFAULT_COMMUNITY_LIMIT = 20
export const MAX_COMMUNITY_LIMIT = 50

const ITEM_ID_PATTERN = /^com-[0-9a-f]{16}$/

export const VALID_COMMUNITY_TYPES = new Set<CommunityPublicItemType>([
  'sighting',
  'winter_hazard',
  'feeding_station',
  'water_station',
])

const VALID_SPECIES = new Set<Species>([
  'dog',
  'cat',
  'cow',
  'bird',
  'wildlife',
  'other',
])

export function generateCommunityItemId(): string {
  return `com-${randomBytes(8).toString('hex')}`
}

export function isValidCommunityItemId(itemId: string): boolean {
  return ITEM_ID_PATTERN.test(itemId)
}

export function normalizeNeighbourhoodKey(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ')
}

/**
 * Rounds coordinates to 2 decimal places (~1.1 km grid cell) so exact private
 * reporter coordinates are never stored or returned publicly.
 */
export function approximateCoordinates(coords: Coordinates): Coordinates {
  return {
    lat: Math.round(coords.lat * 100) / 100,
    lng: Math.round(coords.lng * 100) / 100,
  }
}

export function encodeCommunityCursor(key: Record<string, unknown>): string {
  return Buffer.from(JSON.stringify(key), 'utf8').toString('base64url')
}

function decodeCommunityCursor(raw: string): Record<string, unknown> | null {
  if (raw.length === 0 || raw.length > 512) return null
  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as unknown
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null
    const key = parsed as Record<string, unknown>
    if (
      typeof key.itemType !== 'string' ||
      typeof key.itemKey !== 'string' ||
      key.moderationStatus !== 'approved'
    ) {
      return null
    }
    return {
      itemType: key.itemType,
      itemKey: key.itemKey,
      moderationStatus: 'approved',
    }
  } catch {
    return null
  }
}

export interface ListCommunityQuery {
  itemType?: CommunityPublicItemType
  species?: Species
  neighbourhoodKey?: string
  limit: number
  exclusiveStartKey?: Record<string, unknown>
}

export function parseListCommunityQuery(
  queryParams: Record<string, string | undefined> | undefined,
): { ok: true; value: ListCommunityQuery } | { ok: false; message: string; details: ValidationIssue[] } {
  const issues: ValidationIssue[] = []

  let itemType: CommunityPublicItemType | undefined
  const rawType = queryParams?.type?.trim().toLowerCase()
  if (rawType) {
    if (!VALID_COMMUNITY_TYPES.has(rawType as CommunityPublicItemType)) {
      issues.push({
        field: 'type',
        message: 'type must be one of: sighting, winter_hazard, feeding_station, water_station.',
      })
    } else {
      itemType = rawType as CommunityPublicItemType
    }
  }

  let species: Species | undefined
  const rawSpecies = queryParams?.species?.trim().toLowerCase()
  if (rawSpecies) {
    if (!VALID_SPECIES.has(rawSpecies as Species)) {
      issues.push({
        field: 'species',
        message: 'species must be one of: dog, cat, cow, bird, wildlife, other.',
      })
    } else {
      species = rawSpecies as Species
    }
  }

  let neighbourhoodKey: string | undefined
  const rawArea = queryParams?.area?.trim() ?? queryParams?.neighbourhood?.trim()
  if (rawArea) {
    if (rawArea.length > 120) {
      issues.push({ field: 'area', message: 'area must be at most 120 characters.' })
    } else {
      neighbourhoodKey = normalizeNeighbourhoodKey(rawArea)
    }
  }

  let limit = DEFAULT_COMMUNITY_LIMIT
  const rawLimit = queryParams?.limit?.trim()
  if (rawLimit) {
    const parsedLimit = Number(rawLimit)
    if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > MAX_COMMUNITY_LIMIT) {
      issues.push({
        field: 'limit',
        message: `limit must be an integer between 1 and ${MAX_COMMUNITY_LIMIT}.`,
      })
    } else {
      limit = parsedLimit
    }
  }

  let exclusiveStartKey: Record<string, unknown> | undefined
  const rawCursor = queryParams?.cursor?.trim()
  if (rawCursor) {
    const decoded = decodeCommunityCursor(rawCursor)
    if (!decoded) {
      issues.push({ field: 'cursor', message: 'Invalid pagination cursor.' })
    } else {
      exclusiveStartKey = decoded
    }
  }

  if (issues.length > 0) {
    return { ok: false, message: 'Invalid query parameters.', details: issues }
  }

  return {
    ok: true,
    value: { itemType, species, neighbourhoodKey, limit, exclusiveStartKey },
  }
}

function parseJsonObject(
  rawBody: string | undefined,
  isBase64Encoded: boolean,
):
  | { ok: true; value: Record<string, unknown> }
  | { ok: false; statusCode: 400 | 413; error: string; message: string } {
  if (!rawBody || rawBody.trim().length === 0) {
    return {
      ok: false,
      statusCode: 400,
      error: 'invalid_json',
      message: 'Request body is required and must be valid JSON.',
    }
  }
  if (Buffer.byteLength(rawBody, 'utf8') > MAX_BODY_BYTES * 2) {
    return {
      ok: false,
      statusCode: 413,
      error: 'payload_too_large',
      message: `Request body must not exceed ${MAX_BODY_BYTES} bytes.`,
    }
  }
  const text = isBase64Encoded ? Buffer.from(rawBody, 'base64').toString('utf8') : rawBody
  if (Buffer.byteLength(text, 'utf8') > MAX_BODY_BYTES) {
    return {
      ok: false,
      statusCode: 413,
      error: 'payload_too_large',
      message: `Request body must not exceed ${MAX_BODY_BYTES} bytes.`,
    }
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return {
      ok: false,
      statusCode: 400,
      error: 'invalid_json',
      message: 'Request body must be valid JSON.',
    }
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return {
      ok: false,
      statusCode: 400,
      error: 'invalid_json',
      message: 'Request body must be a JSON object.',
    }
  }
  return { ok: true, value: parsed as Record<string, unknown> }
}

/**
 * Strictly validates public `POST /community/items` submissions.
 * Client-supplied IDs, moderation status, notes, timestamps, and contact
 * fields are intentionally ignored. Coordinates are rounded to approximate cells.
 */
export function parseCreateCommunityItemRequest(
  rawBody: string | undefined,
  isBase64Encoded: boolean,
):
  | { ok: true; value: CreateCommunityItemRequest }
  | { ok: false; statusCode: 400 | 413; error: string; message: string; details?: ValidationIssue[] } {
  const json = parseJsonObject(rawBody, isBase64Encoded)
  if (!json.ok) return json

  const issues: ValidationIssue[] = []
  const data = json.value

  const rawType = typeof data.itemType === 'string' ? data.itemType.trim() : ''
  if (!VALID_COMMUNITY_TYPES.has(rawType as CommunityPublicItemType)) {
    issues.push({
      field: 'itemType',
      message: 'itemType must be one of: sighting, winter_hazard, feeding_station, water_station.',
    })
  }

  const neighbourhood = typeof data.neighbourhood === 'string' ? data.neighbourhood.trim() : ''
  if (neighbourhood.length < 2 || neighbourhood.length > 120) {
    issues.push({
      field: 'neighbourhood',
      message: 'neighbourhood must be between 2 and 120 characters.',
    })
  }

  const locationLabel = typeof data.locationLabel === 'string' ? data.locationLabel.trim() : ''
  if (locationLabel.length < 2 || locationLabel.length > 160) {
    issues.push({
      field: 'locationLabel',
      message: 'locationLabel must be between 2 and 160 characters.',
    })
  }

  const description = typeof data.description === 'string' ? data.description.trim() : ''
  if (description.length < 5 || description.length > 600) {
    issues.push({
      field: 'description',
      message: 'description must be between 5 and 600 characters.',
    })
  }

  let species: Species | undefined
  if (data.species !== undefined && data.species !== null) {
    if (typeof data.species !== 'string' || !VALID_SPECIES.has(data.species as Species)) {
      issues.push({
        field: 'species',
        message: 'species must be one of: dog, cat, cow, bird, wildlife, other.',
      })
    } else {
      species = data.species as Species
    }
  } else if (rawType === 'sighting') {
    issues.push({
      field: 'species',
      message: 'species is required for sighting submissions.',
    })
  }

  let coords: Coordinates | undefined
  const rawCoords = data.coordinates
  if (typeof rawCoords !== 'object' || rawCoords === null || Array.isArray(rawCoords)) {
    issues.push({
      field: 'coordinates',
      message: 'coordinates must be an object with numeric lat and lng.',
    })
  } else {
    const { lat, lng } = rawCoords as Record<string, unknown>
    const latOk = typeof lat === 'number' && Number.isFinite(lat) && lat >= -90 && lat <= 90
    const lngOk = typeof lng === 'number' && Number.isFinite(lng) && lng >= -180 && lng <= 180
    if (!latOk) {
      issues.push({ field: 'coordinates.lat', message: 'Latitude must be between -90 and 90.' })
    }
    if (!lngOk) {
      issues.push({ field: 'coordinates.lng', message: 'Longitude must be between -180 and 180.' })
    }
    if (latOk && lngOk) {
      coords = approximateCoordinates({ lat, lng })
    }
  }

  if (issues.length > 0 || !coords || !VALID_COMMUNITY_TYPES.has(rawType as CommunityPublicItemType)) {
    return {
      ok: false,
      statusCode: 400,
      error: 'validation_failed',
      message: 'One or more community item fields are missing or invalid.',
      details: issues,
    }
  }

  return {
    ok: true,
    value: {
      itemType: rawType as CommunityPublicItemType,
      neighbourhood,
      locationLabel,
      coordinates: coords,
      ...(species ? { species } : {}),
      description,
    },
  }
}

export function parseModerationRequest(
  rawBody: string | undefined,
  isBase64Encoded: boolean,
):
  | { ok: true; value: ModerateCommunityItemRequest }
  | { ok: false; statusCode: 400 | 413; error: string; message: string; details?: ValidationIssue[] } {
  const json = parseJsonObject(rawBody, isBase64Encoded)
  if (!json.ok) return json

  const issues: ValidationIssue[] = []
  const decision = json.value.decision
  if (decision !== 'approve' && decision !== 'reject') {
    issues.push({ field: 'decision', message: 'decision must be either approve or reject.' })
  }

  let note: string | undefined
  if (json.value.note !== undefined && json.value.note !== null) {
    if (typeof json.value.note !== 'string') {
      issues.push({ field: 'note', message: 'note must be a string.' })
    } else {
      const trimmed = json.value.note.trim()
      if (trimmed.length > 500) {
        issues.push({ field: 'note', message: 'note must be at most 500 characters.' })
      } else if (trimmed.length > 0) {
        note = trimmed
      }
    }
  }

  if (issues.length > 0) {
    return {
      ok: false,
      statusCode: 400,
      error: 'validation_failed',
      message: 'One or more moderation fields are invalid.',
      details: issues,
    }
  }

  return {
    ok: true,
    value: {
      decision: decision as CommunityModerationDecision,
      ...(note ? { note } : {}),
    },
  }
}
