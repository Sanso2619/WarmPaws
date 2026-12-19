// Single place where environment variables are read and validated.
// Everything here ends up in the public browser bundle: no secrets.

export type DataMode = 'mock' | 'aws'

const DEFAULT_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
const DEFAULT_TILE_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
const DEFAULT_API_TIMEOUT_MS = 15_000
const REGION_PATTERN = /^[a-z]{2}-[a-z-]+-\d+$/
const USER_POOL_ID_PATTERN = /^[a-z]{2}-[a-z-]+-\d+_[A-Za-z0-9]+$/
const APP_CLIENT_ID_PATTERN = /^[A-Za-z0-9]{10,64}$/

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

export function normalizeApiBaseUrl(raw: string | undefined): string {
  const trimmed = (raw ?? '').trim().replace(/\/+$/, '')
  if (!trimmed) return ''
  try {
    const parsed = new URL(trimmed)
    const isHttps = parsed.protocol === 'https:'
    const isLocalHttp =
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    if (!isHttps && !isLocalHttp) return ''
    if (parsed.search || parsed.hash) return ''
    return trimmed
  } catch {
    return ''
  }
}

const dataMode = parseDataMode(import.meta.env.VITE_DATA_MODE)
const rawApiBaseUrl = (import.meta.env.VITE_API_BASE_URL ?? '').trim().replace(/\/+$/, '')
const apiBaseUrl = normalizeApiBaseUrl(rawApiBaseUrl)

const cognitoRegion = (import.meta.env.VITE_COGNITO_REGION ?? '').trim()
const cognitoUserPoolId = (import.meta.env.VITE_COGNITO_USER_POOL_ID ?? '').trim()
const cognitoAppClientId = (import.meta.env.VITE_COGNITO_APP_CLIENT_ID ?? '').trim()

const hasAnyCognitoValue =
  cognitoRegion !== '' || cognitoUserPoolId !== '' || cognitoAppClientId !== ''
const isCognitoConfigured =
  REGION_PATTERN.test(cognitoRegion) &&
  USER_POOL_ID_PATTERN.test(cognitoUserPoolId) &&
  APP_CLIENT_ID_PATTERN.test(cognitoAppClientId) &&
  cognitoUserPoolId.startsWith(`${cognitoRegion}_`)

export const env = {
  /** Requested data source for modules still migrating. */
  dataMode,
  /** Validated API Gateway base URL without a trailing slash; empty when unset or invalid. */
  apiBaseUrl,
  /** True when a valid API base URL is configured via VITE_API_BASE_URL. */
  isApiConfigured: apiBaseUrl !== '',
  /** True when VITE_API_BASE_URL was supplied but failed HTTPS/localhost URL validation. */
  hasInvalidApiBaseUrl: rawApiBaseUrl !== '' && apiBaseUrl === '',
  /** Default HTTP timeout for API Gateway calls. */
  apiTimeoutMs: DEFAULT_API_TIMEOUT_MS,
  /** Public Amazon Cognito SPA configuration (no client secrets). */
  cognito: {
    region: cognitoRegion,
    userPoolId: cognitoUserPoolId,
    appClientId: cognitoAppClientId,
    isConfigured: isCognitoConfigured,
    hasInvalidConfig: hasAnyCognitoValue && !isCognitoConfigured,
  },
  /** True when API Gateway base URL is configured (kept for backwards compatibility). */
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
  if (env.isApiConfigured) return 'WarmPaws API (configured via VITE_API_BASE_URL)'
  if (env.hasInvalidApiBaseUrl) return 'VITE_API_BASE_URL is invalid (use HTTPS or localhost)'
  return 'API base URL not configured'
}
