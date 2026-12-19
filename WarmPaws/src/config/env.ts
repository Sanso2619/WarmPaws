// Single place where environment variables are read and validated.
// Everything here ends up in the public browser bundle: no secrets.

export type DataMode = 'mock' | 'aws'

const DEFAULT_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
const DEFAULT_TILE_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'

function parseNumber(value: string | undefined, fallback: number): number {
  if (value === undefined || value.trim() === '') return fallback
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : fallback
}

function parseDataMode(value: string | undefined): DataMode {
  return value?.trim().toLowerCase() === 'aws' ? 'aws' : 'mock'
}

function nonEmpty(value: string | undefined, fallback: string): string {
  const trimmed = value?.trim()
  return trimmed ? trimmed : fallback
}

const dataMode = parseDataMode(import.meta.env.VITE_DATA_MODE)
const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL ?? '')
  .trim()
  .replace(/\/+$/, '')

export const env = {
  /** Requested data source. */
  dataMode,
  /** API Gateway base URL without a trailing slash; empty when not set. */
  apiBaseUrl,
  /**
   * True only when the app was asked to use AWS AND an API URL is present.
   * This does not prove the backend is reachable; it only means it is configured.
   */
  isAwsConfigured: dataMode === 'aws' && apiBaseUrl !== '',
  map: {
    tileUrl: nonEmpty(import.meta.env.VITE_MAP_TILE_URL, DEFAULT_TILE_URL),
    attribution: nonEmpty(
      import.meta.env.VITE_MAP_TILE_ATTRIBUTION,
      DEFAULT_TILE_ATTRIBUTION,
    ),
    defaultCenter: {
      lat: parseNumber(import.meta.env.VITE_MAP_DEFAULT_LAT, 20.5937),
      lng: parseNumber(import.meta.env.VITE_MAP_DEFAULT_LNG, 78.9629),
    },
    defaultZoom: parseNumber(import.meta.env.VITE_MAP_DEFAULT_ZOOM, 5),
  },
} as const

/** Human-readable description of where data currently comes from. */
export function describeDataSource(): string {
  if (env.isAwsConfigured) return 'AWS backend (configured, connectivity not verified)'
  if (env.dataMode === 'aws') return 'AWS requested but VITE_API_BASE_URL is empty: using simulated data'
  return 'Simulated demo data'
}
