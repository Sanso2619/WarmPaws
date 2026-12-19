import type {
  ApiErrorResponse,
  HealthResponse,
  HttpApiEvent,
  HttpApiResponse,
} from '../../shared/types/index.ts'

function resolveAllowedOrigin(): string {
  const configured = process.env.ALLOWED_ORIGIN?.trim()
  // Never fall back to a wildcard origin in deployed environments.
  return configured && configured !== '*' ? configured : ''
}

function buildJsonHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  }

  const allowedOrigin = resolveAllowedOrigin()
  if (allowedOrigin) {
    headers['Access-Control-Allow-Origin'] = allowedOrigin
    headers['Vary'] = 'Origin'
  }

  return headers
}

function jsonResponse(
  statusCode: number,
  payload: HealthResponse | ApiErrorResponse,
): HttpApiResponse {
  return {
    statusCode,
    headers: buildJsonHeaders(),
    body: JSON.stringify(payload),
  }
}

export function buildHealthPayload(
  env: NodeJS.ProcessEnv = process.env,
  now: Date = new Date(),
): HealthResponse {
  return {
    status: 'ok',
    service: 'warmpaws-api',
    environment: env.ENVIRONMENT_NAME?.trim() || 'development',
    version: env.SERVICE_VERSION?.trim() || '0.1.0',
    timestamp: now.toISOString(),
  }
}

export async function handler(event: HttpApiEvent): Promise<HttpApiResponse> {
  const requestId = event?.requestContext?.requestId
  const method = event?.requestContext?.http?.method?.toUpperCase()

  try {
    if (method && method !== 'GET' && method !== 'HEAD') {
      return jsonResponse(405, {
        error: 'method_not_allowed',
        message: 'Only GET requests are supported on /health.',
        requestId,
      })
    }

    const payload = buildHealthPayload()
    return jsonResponse(200, payload)
  } catch (error) {
    // Log diagnostics to CloudWatch without exposing internal stack traces to callers.
    console.error('health_check_failed', {
      requestId,
      message: error instanceof Error ? error.message : 'unknown_error',
    })

    return jsonResponse(500, {
      error: 'internal_error',
      message: 'Unable to complete health check.',
      requestId,
    })
  }
}
