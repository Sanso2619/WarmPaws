import { env } from '@/config/env'
import type { AwsServiceStatus } from '@/services/types'

export interface ApiCallResult<T> {
  ok: boolean
  status: 'configured_ok' | 'not_configured' | 'network_error'
  data?: T
  message: string
}

/**
 * Honest API client wrapper.
 * Does NOT fabricate AWS responses when VITE_DATA_MODE=mock or VITE_API_BASE_URL
 * is empty. Only attempts real fetches when explicitly configured.
 */
export async function apiFetch<T>(
  path: string,
  init?: RequestInit,
): Promise<ApiCallResult<T>> {
  if (!env.isAwsConfigured) {
    return {
      ok: false,
      status: 'not_configured',
      message: 'AWS API Gateway endpoint is not configured; using simulated demo data.',
    }
  }

  try {
    const response = await fetch(`${env.apiBaseUrl}${path}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...init?.headers,
      },
    })
    if (!response.ok) {
      return {
        ok: false,
        status: 'network_error',
        message: `Backend responded with HTTP ${response.status}`,
      }
    }
    const data = (await response.json()) as T
    return {
      ok: true,
      status: 'configured_ok',
      data,
      message: 'Loaded from configured AWS backend',
    }
  } catch (err) {
    return {
      ok: false,
      status: 'network_error',
      message: err instanceof Error ? err.message : 'Unable to reach AWS API endpoint',
    }
  }
}

/** Transparent runtime status of planned AWS integrations. */
export function getAwsIntegrationStatuses(): AwsServiceStatus[] {
  const apiMode = env.isAwsConfigured ? 'configured_unverified' : 'adapter_ready'

  return [
    {
      id: 'amplify',
      service: 'AWS Amplify Hosting',
      purpose: 'Static Vite build & CDN hosting',
      mode: 'adapter_ready',
      detail: 'amplify.yml is configured at repository root for nested appRoot: WarmPaws. No live URL verified in this session.',
    },
    {
      id: 'apigw-lambda',
      service: 'API Gateway + Lambda',
      purpose: 'REST API for reports, volunteers, sightings, hazards & risk scores',
      mode: apiMode,
      detail: env.isAwsConfigured
        ? `Base URL set (${env.apiBaseUrl}); connectivity not yet verified.`
        : 'Frontend apiClient adapter ready. Set VITE_DATA_MODE=aws and VITE_API_BASE_URL after deploying.',
      envHint: 'VITE_DATA_MODE, VITE_API_BASE_URL',
    },
    {
      id: 'dynamodb',
      service: 'Amazon DynamoDB',
      purpose: 'Persistent storage for cases, volunteer profiles & hazard logs',
      mode: 'not_connected',
      detail: 'Demo runs on in-browser state + localStorage metadata only (no photos stored in localStorage).',
    },
    {
      id: 's3',
      service: 'Amazon S3',
      purpose: 'Private rescue photograph uploads via presigned PUT URLs',
      mode: 'not_connected',
      detail: 'Currently previews selected photos strictly in memory via URL.createObjectURL().',
    },
    {
      id: 'bedrock',
      service: 'Amazon Bedrock',
      purpose: 'Optional AI-assisted species suggestion with human confirmation',
      mode: 'not_connected',
      detail: 'Currently uses a clearly labelled local keyword heuristic requiring manual confirmation.',
    },
    {
      id: 'location',
      service: 'Amazon Location Service',
      purpose: 'Map tiles, reverse geocoding & route ETA matching',
      mode: 'adapter_ready',
      detail: 'Leaflet consumes VITE_MAP_TILE_URL (defaults to OpenStreetMap). Swap to an Amazon Location style URL via env.',
      envHint: 'VITE_MAP_TILE_URL',
    },
    {
      id: 'sns',
      service: 'Amazon SNS',
      purpose: 'SMS / email dispatch alerts to nearby volunteers',
      mode: 'not_connected',
      detail: 'No real alerts are dispatched in demo mode.',
    },
    {
      id: 'eventbridge',
      service: 'Amazon EventBridge',
      purpose: 'Scheduled cold-wave risk recalculation & resource deficit scans',
      mode: 'not_connected',
      detail: 'Pure scoring logic lives in src/services/riskEngine.ts ready to port into a scheduled Lambda.',
    },
    {
      id: 'polly',
      service: 'Amazon Polly',
      purpose: 'Natural spoken safety guidance audio clips',
      mode: 'not_connected',
      detail: 'UI offers an optional browser Web Speech API preview, clearly labelled as local preview.',
    },
  ]
}
