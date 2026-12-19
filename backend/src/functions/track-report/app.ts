import {
  isValidCaseId,
  verifyTrackingToken,
} from '../../shared/reports/tracking.ts'
import {
  createDynamoDbReportsReadRepository,
  type ReportsReadRepository,
} from '../../shared/storage/reportsRepository.ts'
import type {
  ApiErrorResponse,
  HttpApiEvent,
  HttpApiResponse,
  RescueReportRecord,
  TrackReportResponse,
} from '../../shared/types/index.ts'

const MAX_TRACKING_TOKEN_LEN = 128
// Dummy valid SHA-256 hex digest used when a case is missing so verification
// performs the same hashing + constant-time comparison work either way.
const DUMMY_TOKEN_HASH = '0'.repeat(64)

export interface TrackReportDeps {
  repository: ReportsReadRepository
  verifyToken?: (suppliedToken: string, storedHashHex: string) => boolean
  env?: NodeJS.ProcessEnv
  logger?: {
    info: (message: string, meta: Record<string, unknown>) => void
    error: (message: string, meta: Record<string, unknown>) => void
  }
}

function resolveAllowedOrigin(env: NodeJS.ProcessEnv): string {
  const configured = env.ALLOWED_ORIGIN?.trim()
  // Never emit a wildcard CORS origin header.
  return configured && configured !== '*' ? configured : ''
}

function buildJsonHeaders(env: NodeJS.ProcessEnv): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  }

  const allowedOrigin = resolveAllowedOrigin(env)
  if (allowedOrigin) {
    headers['Access-Control-Allow-Origin'] = allowedOrigin
    headers['Vary'] = 'Origin'
  }

  return headers
}

function jsonResponse(
  statusCode: number,
  payload: TrackReportResponse | ApiErrorResponse,
  env: NodeJS.ProcessEnv,
): HttpApiResponse {
  return {
    statusCode,
    headers: buildJsonHeaders(env),
    body: JSON.stringify(payload),
  }
}

/**
 * Reads the tracking secret strictly from the `x-tracking-token` request header
 * (case-insensitive). Query string parameters are intentionally ignored.
 */
function readTrackingTokenHeader(
  headers: Record<string, string | undefined> | undefined,
): string | null {
  if (!headers) return null
  for (const [name, value] of Object.entries(headers)) {
    if (name.toLowerCase() === 'x-tracking-token') {
      if (typeof value !== 'string') return null
      const trimmed = value.trim()
      if (trimmed.length === 0 || trimmed.length > MAX_TRACKING_TOKEN_LEN || /\s/.test(trimmed)) {
        return null
      }
      return trimmed
    }
  }
  return null
}

function projectPublicTrackingView(
  record: Partial<RescueReportRecord>,
): TrackReportResponse | null {
  if (
    typeof record.caseId !== 'string' ||
    typeof record.species !== 'string' ||
    typeof record.neighbourhood !== 'string' ||
    typeof record.status !== 'string' ||
    typeof record.createdAt !== 'string' ||
    typeof record.updatedAt !== 'string' ||
    typeof record.urgency?.level !== 'string'
  ) {
    return null
  }

  const statusHistory = Array.isArray(record.statusHistory)
    ? record.statusHistory
        .filter(
          (entry) =>
            entry !== null &&
            typeof entry === 'object' &&
            typeof entry.status === 'string' &&
            typeof entry.at === 'string',
        )
        .map((entry) => ({
          status: entry.status,
          at: entry.at,
          ...(typeof entry.publicNote === 'string' ? { publicNote: entry.publicNote } : {}),
        }))
    : []

  return {
    caseId: record.caseId,
    species: record.species,
    neighbourhood: record.neighbourhood,
    status: record.status,
    urgencyLevel: record.urgency.level,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    statusHistory,
    ...(typeof record.assignedShelterName === 'string' && record.assignedShelterName.trim() !== ''
      ? { assignedShelterName: record.assignedShelterName }
      : {}),
    ...(typeof record.outcomeSummary === 'string' && record.outcomeSummary.trim() !== ''
      ? { outcomeSummary: record.outcomeSummary }
      : {}),
  }
}

export function createTrackReportHandler(deps: TrackReportDeps) {
  const verifyFn = deps.verifyToken ?? verifyTrackingToken
  const logger = deps.logger ?? {
    info: (message, meta) => console.info(message, meta),
    error: (message, meta) => console.error(message, meta),
  }

  return async function handleTrackReport(event: HttpApiEvent): Promise<HttpApiResponse> {
    const env = deps.env ?? process.env
    const requestId = event?.requestContext?.requestId
    const method = event?.requestContext?.http?.method?.toUpperCase()

    if (method && method !== 'GET' && method !== 'HEAD') {
      return jsonResponse(
        405,
        {
          error: 'method_not_allowed',
          message: 'Only GET requests are supported on /track/{caseId}.',
          requestId,
        },
        env,
      )
    }

    const rawCaseId = event?.pathParameters?.caseId
    const caseId = typeof rawCaseId === 'string' ? rawCaseId.trim().toUpperCase() : ''
    if (!isValidCaseId(caseId)) {
      return jsonResponse(
        400,
        {
          error: 'invalid_case_id',
          message: 'Provide a valid case ID.',
          requestId,
        },
        env,
      )
    }

    // Never accept tracking tokens via query string parameters.
    const suppliedToken = readTrackingTokenHeader(event?.headers)
    if (!suppliedToken) {
      return jsonResponse(
        401,
        {
          error: 'unauthorized',
          message: 'Invalid case ID or tracking token.',
          requestId,
        },
        env,
      )
    }

    try {
      const record = await deps.repository.getReportByCaseId(caseId)
      const storedHash =
        typeof record?.trackingTokenHash === 'string'
          ? record.trackingTokenHash
          : DUMMY_TOKEN_HASH

      const matches = verifyFn(suppliedToken, storedHash)
      if (!record || !matches) {
        // Log only non-sensitive metadata (never token, hash, or private report data).
        logger.info('report_track_denied', {
          requestId,
          reason: 'invalid_credentials',
        })
        return jsonResponse(
          401,
          {
            error: 'unauthorized',
            message: 'Invalid case ID or tracking token.',
            requestId,
          },
          env,
        )
      }

      const publicView = projectPublicTrackingView(record)
      if (!publicView) {
        logger.error('report_track_incomplete_record', {
          requestId,
        })
        return jsonResponse(
          500,
          {
            error: 'internal_error',
            message: 'Unable to retrieve the report status right now.',
            requestId,
          },
          env,
        )
      }

      logger.info('report_tracked', {
        requestId,
        caseId: publicView.caseId,
        status: publicView.status,
      })

      return jsonResponse(200, publicView, env)
    } catch (error) {
      logger.error('report_track_failed', {
        requestId,
        errorName: error instanceof Error ? error.name : 'unknown_error',
      })
      return jsonResponse(
        500,
        {
          error: 'internal_error',
          message: 'Unable to retrieve the report status right now.',
          requestId,
        },
        env,
      )
    }
  }
}

let defaultHandler: ((event: HttpApiEvent) => Promise<HttpApiResponse>) | null = null

export async function handler(event: HttpApiEvent): Promise<HttpApiResponse> {
  const tableName = process.env.REPORTS_TABLE_NAME?.trim()
  if (!tableName) {
    console.error('report_track_misconfigured', {
      requestId: event?.requestContext?.requestId,
      reason: 'missing_reports_table_name',
    })
    return jsonResponse(
      500,
      {
        error: 'internal_error',
        message: 'Unable to retrieve the report status right now.',
        requestId: event?.requestContext?.requestId,
      },
      process.env,
    )
  }

  if (!defaultHandler) {
    defaultHandler = createTrackReportHandler({
      repository: createDynamoDbReportsReadRepository(tableName),
    })
  }

  return defaultHandler(event)
}
