import type { Coordinates } from '@/services/types'

const EARTH_RADIUS_KM = 6371

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180
}

/** Great-circle distance in kilometres between two coordinates. */
export function haversineKm(a: Coordinates, b: Coordinates): number {
  const dLat = toRadians(b.lat - a.lat)
  const dLng = toRadians(b.lng - a.lng)
  const lat1 = toRadians(a.lat)
  const lat2 = toRadians(b.lat)

  const sinLat = Math.sin(dLat / 2)
  const sinLng = Math.sin(dLng / 2)
  const h = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLng * sinLng
  const c = 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h))
  return Math.round(EARTH_RADIUS_KM * c * 10) / 10
}

export function formatDistance(km: number): string {
  if (km < 1) return `${Math.round(km * 1000)} m`
  if (km >= 100) return `${Math.round(km).toLocaleString()} km`
  return `${km.toFixed(1)} km`
}

export function formatCoords(coords: Coordinates): string {
  const latDir = coords.lat >= 0 ? 'N' : 'S'
  const lngDir = coords.lng >= 0 ? 'E' : 'W'
  return `${Math.abs(coords.lat).toFixed(4)}° ${latDir}, ${Math.abs(coords.lng).toFixed(4)}° ${lngDir}`
}

export function timeAgo(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime()
  const mins = Math.max(0, Math.floor(diffMs / 60000))
  if (mins < 1) return 'Just now'
  if (mins < 60) return `${mins}m ago`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  return `${days}d ago`
}

export function formatClockTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    })
  } catch {
    return ''
  }
}

export function getFreshnessLabel(iso: string): {
  label: string
  tone: 'fresh' | 'aging' | 'stale'
} {
  const hours = Math.max(0, (Date.now() - new Date(iso).getTime()) / 3600000)
  if (hours < 2) return { label: `Recent · ${timeAgo(iso)}`, tone: 'fresh' }
  if (hours < 10) return { label: `Earlier today · ${timeAgo(iso)}`, tone: 'aging' }
  return { label: `Older entry · ${timeAgo(iso)}`, tone: 'stale' }
}

/** True when two coordinates are clearly in different regions (> 35 km). */
export function isDifferentRegion(a: Coordinates, b: Coordinates): boolean {
  return haversineKm(a, b) > 35
}

/** Strict runtime coordinate guard so map rendering never crashes on undefined/NaN values. */
export function isValidCoordinates(value: unknown): value is Coordinates {
  if (!value || typeof value !== 'object') return false
  const candidate = value as { lat?: unknown; lng?: unknown }
  return (
    typeof candidate.lat === 'number' &&
    typeof candidate.lng === 'number' &&
    Number.isFinite(candidate.lat) &&
    Number.isFinite(candidate.lng) &&
    candidate.lat >= -90 &&
    candidate.lat <= 90 &&
    candidate.lng >= -180 &&
    candidate.lng <= 180
  )
}
