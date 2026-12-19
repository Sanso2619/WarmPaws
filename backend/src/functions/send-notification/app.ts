import {
  buildReporterStatusEventKey,
  buildShelterNewReportEventKey,
  isValidEmailAddress,
  normalizeRegionKey,
  renderNewReportShelterEmail,
  renderReporterStatusEmail,
  type NotificationEventPayload,
  type RenderedEmail,
} from '../../shared/notifications/templates.ts'
import { isValidCaseId } from '../../shared/reports/tracking.ts'
import {
  classifySesErrorCode,
  createDynamoDbNotificationsDataReader,
  createDynamoDbNotificationsStore,
  createSesEmailSender,
  type EmailSender,
  type NotificationsDataReader,
  type NotificationsStore,
} from '../../shared/storage/notificationsRepository.ts'
import type { ReportStatus } from '../../shared/types/index.ts'

const NOTIFICATION_TTL_DAYS = 90
const NOTIFIABLE_STATUSES = new Set<
  Extract<ReportStatus, 'accepted' | 'en_route' | 'rescued' | 'closed' | 'declined'>
>(['accepted', 'en_route', 'rescued', 'closed', 'declined'])

export interface SendNotificationResult {
  eventType: string
  attempted: number
  sent: number
  skippedDuplicate: number
  skippedNoConsent: number
  skippedUnconfigured: number
  failed: number
}

export interface SendNotificationDeps {
  store: NotificationsStore
  dataReader: NotificationsDataReader
  emailSender: EmailSender
  now?: () => Date
  env?: NodeJS.ProcessEnv
  logger?: {
    info: (message: string, meta: Record<string, unknown>) => void
    error: (message: string, meta: Record<string, unknown>) => void
  }
}

export function createSendNotificationHandler(deps: SendNotificationDeps) {
  const nowFn = deps.now ?? (() => new Date())
  const logger = deps.logger ?? {
    info: (message, meta) => console.info(message, meta),
    error: (message, meta) => console.error(message, meta),
  }

  async function deliverSingle(input: {
    eventKey: string
    eventType: NotificationEventPayload['eventType']
    caseId: string
    recipientEmail: string | undefined
    hasConsent: boolean
    email: RenderedEmail
    fromEmail: string | null
    configurationSetName?: string
    result: SendNotificationResult
  }): Promise<void> {
    const now = nowFn()
    const nowIso = now.toISOString()
    const expiresAtEpochSec =
      Math.floor(now.getTime() / 1000) + NOTIFICATION_TTL_DAYS * 24 * 60 * 60

    const claimed = await deps.store.claimAttempt({
      eventKey: input.eventKey,
      eventType: input.eventType,
      caseId: input.caseId,
      nowIso,
      expiresAtEpochSec,
    })
    if (!claimed) {
      input.result.skippedDuplicate += 1
      return
    }

    if (!input.hasConsent || !isValidEmailAddress(input.recipientEmail)) {
      await deps.store.markSkipped({
        eventKey: input.eventKey,
        deliveryState: 'skipped_no_consent',
        reasonCode: input.hasConsent ? 'invalid_recipient' : 'no_email_opt_in',
        updatedAt: nowIso,
      })
      input.result.skippedNoConsent += 1
      return
    }

    if (!input.fromEmail) {
      // Never claim email delivered when SES sender identity is not configured.
      await deps.store.markSkipped({
        eventKey: input.eventKey,
        deliveryState: 'skipped_unconfigured',
        reasonCode: 'ses_not_configured',
        updatedAt: nowIso,
      })
      input.result.skippedUnconfigured += 1
      return
    }

    input.result.attempted += 1
    try {
      const sent = await deps.emailSender.sendEmail({
        to: input.recipientEmail,
        from: input.fromEmail,
        email: input.email,
        configurationSetName: input.configurationSetName,
      })
      await deps.store.markSent({
        eventKey: input.eventKey,
        sentAt: nowFn().toISOString(),
        sesMessageId: sent.messageId,
      })
      input.result.sent += 1
    } catch (error) {
      const errorCode = classifySesErrorCode(error)
      await deps.store.markFailed({
        eventKey: input.eventKey,
        errorCode,
        updatedAt: nowFn().toISOString(),
      })
      input.result.failed += 1
      // Log only non-sensitive error classification (never recipient email or message body).
      logger.error('notification_send_failed', {
        caseId: input.caseId,
        eventType: input.eventType,
        errorCode,
      })
    }
  }

  return async function handleSendNotification(
    event: Partial<NotificationEventPayload>,
  ): Promise<SendNotificationResult> {
    const env = deps.env ?? process.env
    const rawFrom = env.SES_FROM_EMAIL?.trim()
    const fromEmail = isValidEmailAddress(rawFrom) ? rawFrom : null
    const configurationSetName = env.SES_CONFIGURATION_SET?.trim() || undefined

    const eventType = event?.eventType
    const caseId = typeof event?.caseId === 'string' ? event.caseId.trim().toUpperCase() : ''

    const result: SendNotificationResult = {
      eventType: typeof eventType === 'string' ? eventType : 'unknown',
      attempted: 0,
      sent: 0,
      skippedDuplicate: 0,
      skippedNoConsent: 0,
      skippedUnconfigured: 0,
      failed: 0,
    }

    if (!isValidCaseId(caseId)) {
      logger.info('notification_invalid_event', { reason: 'invalid_case_id' })
      return result
    }

    const report = await deps.dataReader.getReportSnapshot(caseId)
    if (!report) {
      logger.info('notification_skipped_missing_report', { caseId, eventType })
      return result
    }

    if (eventType === 'new_report') {
      const regionKey = report.neighbourhoodKey ?? normalizeRegionKey(report.neighbourhood)
      if (!regionKey) {
        logger.info('notification_no_region_key', { caseId })
        return result
      }

      const shelters = await deps.dataReader.listMatchingVerifiedShelters(regionKey)
      // Defense-in-depth: strictly enforce verified + matching region + explicit opt-in.
      const eligibleShelters = shelters.filter(
        (shelter) =>
          shelter.verificationStatus === 'verified' &&
          shelter.notificationPreferences?.emailNewReports === true &&
          shelter.primaryRegionKey === regionKey,
      )

      if (eligibleShelters.length === 0) {
        logger.info('notification_no_matching_shelters', { caseId })
        return result
      }

      const email = renderNewReportShelterEmail({
        caseId: report.caseId,
        species: report.species,
        neighbourhood: report.neighbourhood,
        urgencyLevel: report.urgencyLevel,
        createdAt: report.createdAt,
      })

      for (const shelter of eligibleShelters) {
        await deliverSingle({
          eventKey: buildShelterNewReportEventKey(report.caseId, shelter.shelterId),
          eventType: 'new_report',
          caseId: report.caseId,
          recipientEmail: shelter.contactEmail,
          hasConsent: true,
          email,
          fromEmail,
          configurationSetName,
          result,
        })
      }

      logger.info('notification_batch_complete', {
        caseId: report.caseId,
        eventType: 'new_report',
        sent: result.sent,
        skippedDuplicate: result.skippedDuplicate,
        skippedUnconfigured: result.skippedUnconfigured,
        failed: result.failed,
      })
      return result
    }

    if (eventType === 'status_changed') {
      const status = event.status
      if (!status || !NOTIFIABLE_STATUSES.has(status)) {
        logger.info('notification_invalid_status', { caseId })
        return result
      }

      const email = renderReporterStatusEmail({
        caseId: report.caseId,
        species: report.species,
        neighbourhood: report.neighbourhood,
        status,
        updatedAt: report.updatedAt,
      })

      await deliverSingle({
        eventKey: buildReporterStatusEventKey(report.caseId, status),
        eventType: 'status_changed',
        caseId: report.caseId,
        recipientEmail: report.reporterEmail,
        hasConsent: report.emailUpdatesOptIn === true,
        email,
        fromEmail,
        configurationSetName,
        result,
      })

      logger.info('notification_batch_complete', {
        caseId: report.caseId,
        eventType: 'status_changed',
        status,
        sent: result.sent,
        skippedDuplicate: result.skippedDuplicate,
        skippedNoConsent: result.skippedNoConsent,
        skippedUnconfigured: result.skippedUnconfigured,
        failed: result.failed,
      })
      return result
    }

    logger.info('notification_unsupported_event', { caseId })
    return result
  }
}

let defaultHandler:
  | ((event: Partial<NotificationEventPayload>) => Promise<SendNotificationResult>)
  | null = null

export async function handler(
  event: Partial<NotificationEventPayload>,
): Promise<SendNotificationResult> {
  const reportsTableName = process.env.REPORTS_TABLE_NAME?.trim()
  const sheltersTableName = process.env.SHELTERS_TABLE_NAME?.trim()
  const notificationsTableName = process.env.NOTIFICATIONS_TABLE_NAME?.trim()

  if (!reportsTableName || !sheltersTableName || !notificationsTableName) {
    console.error('notification_misconfigured', { reason: 'missing_table_env' })
    throw new Error('notification_misconfigured')
  }

  if (!defaultHandler) {
    defaultHandler = createSendNotificationHandler({
      store: createDynamoDbNotificationsStore(notificationsTableName),
      dataReader: createDynamoDbNotificationsDataReader({
        reportsTableName,
        sheltersTableName,
      }),
      emailSender: createSesEmailSender(),
    })
  }

  return defaultHandler(event)
}
