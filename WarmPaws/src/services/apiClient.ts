// Central typed HTTP client for WarmPaws backend APIs.
//
// Security & reliability guarantees:
// - Never hardcodes API URLs, AWS credentials, secrets, or tokens.
// - Never silently falls back to mock data when a request fails or is unconfigured.
// - Enforces request timeouts via AbortController.
// - Validates JSON response shapes before returning typed data to the UI.
// - Never logs request headers or response bodies (tokens stay out of logs).

export interface ValidationIssue {
  field: string
  message: string
}

export type ApiErrorKind =
  | 'not_configured'
  | 'timeout'
  | 'network_error'
  | 'http_error'
  | 'invalid_response'

export interface ApiSuccess<T> {
  ok: true
  status: number
  data: T
}

export interface ApiFailure {
  ok: false
  kind: ApiErrorKind
  status?: number
  errorCode?: string
  message: string
  details?: ValidationIssue[]
  requestId?: string
}

export type ApiResult<T> = ApiSuccess<T> | ApiFailure

export interface ApiClientConfig {
  baseUrl: string
  timeoutMs?: number
  fetchImpl?: typeof fetch
}

export interface ApiRequestOptions<T> {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  headers?: Record<string, string>
  body?: unknown
  timeoutMs?: number
  signal?: AbortSignal
  validate?: (raw: unknown) => raw is T
}

export interface ApiClient {
  readonly baseUrl: string
  readonly isConfigured: boolean
  request<T>(path: string, options?: ApiRequestOptions<T>): Promise<ApiResult<T>>
}

const DEFAULT_TIMEOUT_MS = 15_000

export function sanitizeBaseUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '')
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

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseErrorPayload(raw: unknown): {
  errorCode?: string
  message?: string
  details?: ValidationIssue[]
  requestId?: string
} {
  if (!isPlainObject(raw)) return {}
  const details = Array.isArray(raw.details)
    ? raw.details.filter(
        (item): item is ValidationIssue =>
          isPlainObject(item) &&
          typeof item.field === 'string' &&
          typeof item.message === 'string',
      )
    : undefined

  return {
    ...(typeof raw.error === 'string' ? { errorCode: raw.error } : {}),
    ...(typeof raw.message === 'string' ? { message: raw.message } : {}),
    ...(typeof raw.requestId === 'string' ? { requestId: raw.requestId } : {}),
    ...(details && details.length > 0 ? { details } : {}),
  }
}

function createAbortSignal(
  timeoutMs: number,
  externalSignal?: AbortSignal,
): { signal: AbortSignal; cleanup: () => void; didTimeout: () => boolean } {
  const controller = new AbortController()
  let timedOut = false

  const onExternalAbort = () => {
    controller.abort(externalSignal?.reason)
  }

  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort(externalSignal.reason)
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true })
    }
  }

  const timer = setTimeout(() => {
    timedOut = true
    controller.abort(new DOMException('Request timed out', 'TimeoutError'))
  }, timeoutMs)

  return {
    signal: controller.signal,
    didTimeout: () => timedOut,
    cleanup: () => {
      clearTimeout(timer)
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExternalAbort)
      }
    },
  }
}

export function createApiClient(config: ApiClientConfig): ApiClient {
  const baseUrl = sanitizeBaseUrl(config.baseUrl)
  const defaultTimeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const fetchFn = config.fetchImpl ?? ((input, init) => fetch(input, init))

  return {
    baseUrl,
    isConfigured: baseUrl !== '',
    async request<T>(path: string, options?: ApiRequestOptions<T>): Promise<ApiResult<T>> {
      if (!baseUrl) {
        return {
          ok: false,
          kind: 'not_configured',
          message:
            'The WarmPaws API is not configured yet. Set VITE_API_BASE_URL to connect to the backend.',
        }
      }

      const normalizedPath = path.startsWith('/') ? path : `/${path}`
      const url = `${baseUrl}${normalizedPath}`
      const method = options?.method ?? 'GET'
      const timeoutMs = options?.timeoutMs ?? defaultTimeoutMs

      const headers: Record<string, string> = {
        Accept: 'application/json',
        ...options?.headers,
      }

      let body: string | undefined
      if (options?.body !== undefined) {
        if (!('Content-Type' in headers) && !('content-type' in headers)) {
          headers['Content-Type'] = 'application/json'
        }
        body = JSON.stringify(options.body)
      }

      const { signal, cleanup, didTimeout } = createAbortSignal(timeoutMs, options?.signal)

      try {
        const response = await fetchFn(url, {
          method,
          headers,
          body,
          signal,
        })

        let parsedBody: unknown = undefined
        const rawText = await response.text()
        if (rawText.trim().length > 0) {
          try {
            parsedBody = JSON.parse(rawText) as unknown
          } catch {
            if (response.ok) {
              return {
                ok: false,
                kind: 'invalid_response',
                status: response.status,
                message: 'Received an unexpected non-JSON response from the server.',
              }
            }
          }
        }

        if (!response.ok) {
          const parsedError = parseErrorPayload(parsedBody)
          return {
            ok: false,
            kind: 'http_error',
            status: response.status,
            errorCode: parsedError.errorCode,
            message:
              parsedError.message ??
              `The server could not complete this request (HTTP ${response.status}).`,
            details: parsedError.details,
            requestId: parsedError.requestId,
          }
        }

        if (options?.validate && !options.validate(parsedBody)) {
          return {
            ok: false,
            kind: 'invalid_response',
            status: response.status,
            message: 'The server returned an unexpected response format. Please try again.',
          }
        }

        return {
          ok: true,
          status: response.status,
          data: parsedBody as T,
        }
      } catch (error) {
        if (didTimeout()) {
          return {
            ok: false,
            kind: 'timeout',
            message: 'The request timed out. Please check your connection and try again.',
          }
        }
        if (options?.signal?.aborted) {
          return {
            ok: false,
            kind: 'network_error',
            errorCode: 'aborted',
            message: 'The request was cancelled.',
          }
        }
        return {
          ok: false,
          kind: 'network_error',
          message:
            error instanceof Error && error.message
              ? 'Unable to reach the WarmPaws service. Please check your connection and try again.'
              : 'Network error while contacting the WarmPaws service.',
        }
      } finally {
        cleanup()
      }
    },
  }
}
