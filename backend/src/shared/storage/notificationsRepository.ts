import type {
  InvokeCommand as InvokeCommandType,
  LambdaClient as LambdaClientType,
} from '@aws-sdk/client-lambda'
import type {
  SendEmailCommand as SendEmailCommandType,
  SESv2Client as SESv2ClientType,
} from '@aws-sdk/client-sesv2'
import type {
  DynamoDBDocumentClient,
  GetCommand as GetCommandType,
  PutCommand as PutCommandType,
  QueryCommand as QueryCommandType,
  UpdateCommand as UpdateCommandType,
} from '@aws-sdk/lib-dynamodb'
import type {
  NotificationEventPayload,
  RenderedEmail,
} from '../notifications/templates.ts'
import type {
  ReportStatus,
  ShelterNotificationPreferences,
  Species,
  UrgencyLevel,
} from '../types/index.ts'

export type NotificationDeliveryState =
  | 'sending'
  | 'sent'
  | 'skipped_no_consent'
  | 'skipped_unconfigured'
  | 'failed'

export interface NotificationReportSnapshot {
  caseId: string
  species: Species
  neighbourhood: string
  neighbourhoodKey?: string
  urgencyLevel: UrgencyLevel
  status: ReportStatus
  createdAt: string
  updatedAt: string
  reporterEmail?: string
  emailUpdatesOptIn?: boolean
}

export interface NotificationShelterRecipient {
  shelterId: string
  contactEmail: string
  primaryRegionKey?: string
  verificationStatus: string
  notificationPreferences?: ShelterNotificationPreferences
}

export interface NotificationsStore {
  /** Atomically claims a notification event key; returns false if already sent or in flight. */
  claimAttempt(input: {
    eventKey: string
    eventType: NotificationEventPayload['eventType']
    caseId: string
    nowIso: string
    expiresAtEpochSec: number
  }): Promise<boolean>
  markSent(input: {
    eventKey: string
    sentAt: string
    sesMessageId?: string
  }): Promise<void>
  markSkipped(input: {
    eventKey: string
    deliveryState: 'skipped_no_consent' | 'skipped_unconfigured'
    reasonCode: string
    updatedAt: string
  }): Promise<void>
  markFailed(input: {
    eventKey: string
    errorCode: string
    updatedAt: string
  }): Promise<void>
}

export interface NotificationsDataReader {
  getReportSnapshot(caseId: string): Promise<NotificationReportSnapshot | null>
  listMatchingVerifiedShelters(regionKey: string): Promise<NotificationShelterRecipient[]>
}

export interface EmailSender {
  sendEmail(input: {
    to: string
    from: string
    email: RenderedEmail
    configurationSetName?: string
  }): Promise<{ messageId?: string }>
}

export interface NotificationDispatcher {
  dispatch(event: NotificationEventPayload): Promise<void>
}

function isConditionalCheckFailed(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false
  return (error as { name?: unknown }).name === 'ConditionalCheckFailedException'
}

export function classifySesErrorCode(error: unknown): string {
  const name = error instanceof Error ? error.name : ''
  if (name === 'MessageRejected') return 'message_rejected'
  if (name === 'TooManyRequestsException' || name === 'LimitExceededException') return 'throttled'
  if (name === 'AccountSuspendedException' || name === 'SendingPausedException') {
    return 'sending_paused'
  }
  return 'ses_error'
}

interface DynamoBundle {
  docClient: DynamoDBDocumentClient
  GetCommand: typeof GetCommandType
  PutCommand: typeof PutCommandType
  QueryCommand: typeof QueryCommandType
  UpdateCommand: typeof UpdateCommandType
}

async function createDynamoBundle(): Promise<DynamoBundle> {
  const [
    { DynamoDBClient },
    {
      DynamoDBDocumentClient: DocClient,
      GetCommand,
      PutCommand,
      QueryCommand,
      UpdateCommand,
    },
  ] = await Promise.all([
    import('@aws-sdk/client-dynamodb'),
    import('@aws-sdk/lib-dynamodb'),
  ])
  return {
    docClient: DocClient.from(new DynamoDBClient({}), {
      marshallOptions: { removeUndefinedValues: true },
    }),
    GetCommand,
    PutCommand,
    QueryCommand,
    UpdateCommand,
  }
}

export function createDynamoDbNotificationsStore(tableName: string): NotificationsStore {
  let bundlePromise: Promise<DynamoBundle> | null = null
  const getBundle = () => (bundlePromise ??= createDynamoBundle())

  return {
    async claimAttempt(input): Promise<boolean> {
      const { docClient, PutCommand, UpdateCommand } = await getBundle()
      try {
        await docClient.send(
          new PutCommand({
            TableName: tableName,
            Item: {
              eventKey: input.eventKey,
              eventType: input.eventType,
              caseId: input.caseId,
              deliveryState: 'sending',
              attempts: 1,
              createdAt: input.nowIso,
              lastAttemptAt: input.nowIso,
              expiresAt: input.expiresAtEpochSec,
            },
            ConditionExpression: 'attribute_not_exists(eventKey)',
          }),
        )
        return true
      } catch (error) {
        if (!isConditionalCheckFailed(error)) throw error
      }

      // Allow safe retry ONLY if previous attempt was failed or skipped_unconfigured.
      try {
        await docClient.send(
          new UpdateCommand({
            TableName: tableName,
            Key: { eventKey: input.eventKey },
            UpdateExpression:
              'SET deliveryState = :sending, lastAttemptAt = :nowIso, attempts = if_not_exists(attempts, :zero) + :one, expiresAt = :expiresAt REMOVE errorCode',
            ConditionExpression:
              'deliveryState = :failed OR deliveryState = :unconfigured',
            ExpressionAttributeValues: {
              ':sending': 'sending',
              ':failed': 'failed',
              ':unconfigured': 'skipped_unconfigured',
              ':nowIso': input.nowIso,
              ':zero': 0,
              ':one': 1,
              ':expiresAt': input.expiresAtEpochSec,
            },
          }),
        )
        return true
      } catch (error) {
        if (isConditionalCheckFailed(error)) return false
        throw error
      }
    },

    async markSent(input): Promise<void> {
      const { docClient, UpdateCommand } = await getBundle()
      await docClient.send(
        new UpdateCommand({
          TableName: tableName,
          Key: { eventKey: input.eventKey },
          UpdateExpression:
            'SET deliveryState = :sent, sentAt = :sentAt' +
            (input.sesMessageId ? ', sesMessageId = :msgId' : '') +
            ' REMOVE errorCode',
          ExpressionAttributeValues: {
            ':sent': 'sent',
            ':sentAt': input.sentAt,
            ...(input.sesMessageId ? { ':msgId': input.sesMessageId } : {}),
          },
        }),
      )
    },

    async markSkipped(input): Promise<void> {
      const { docClient, UpdateCommand } = await getBundle()
      await docClient.send(
        new UpdateCommand({
          TableName: tableName,
          Key: { eventKey: input.eventKey },
          UpdateExpression:
            'SET deliveryState = :state, errorCode = :code, updatedAt = :updatedAt',
          ExpressionAttributeValues: {
            ':state': input.deliveryState,
            ':code': input.reasonCode,
            ':updatedAt': input.updatedAt,
          },
        }),
      )
    },

    async markFailed(input): Promise<void> {
      const { docClient, UpdateCommand } = await getBundle()
      await docClient.send(
        new UpdateCommand({
          TableName: tableName,
          Key: { eventKey: input.eventKey },
          UpdateExpression:
            'SET deliveryState = :failed, errorCode = :code, updatedAt = :updatedAt',
          ExpressionAttributeValues: {
            ':failed': 'failed',
            ':code': input.errorCode,
            ':updatedAt': input.updatedAt,
          },
        }),
      )
    },
  }
}

export function createDynamoDbNotificationsDataReader(config: {
  reportsTableName: string
  sheltersTableName: string
}): NotificationsDataReader {
  let bundlePromise: Promise<DynamoBundle> | null = null
  const getBundle = () => (bundlePromise ??= createDynamoBundle())

  return {
    async getReportSnapshot(caseId: string): Promise<NotificationReportSnapshot | null> {
      const { docClient, GetCommand } = await getBundle()
      // Strict projection: never loads GPS coordinates, notes, internalNotes, trackingTokenHash, or photo keys.
      const res = await docClient.send(
        new GetCommand({
          TableName: config.reportsTableName,
          Key: { caseId },
          ProjectionExpression:
            'caseId, species, neighbourhood, neighbourhoodKey, urgency.#level, #status, createdAt, updatedAt, reporterEmail, emailUpdatesOptIn',
          ExpressionAttributeNames: { '#level': 'level', '#status': 'status' },
        }),
      )
      const item = res.Item as Record<string, unknown> | undefined
      if (!item) return null
      const urgency = item.urgency as { level?: unknown } | undefined
      if (
        typeof item.caseId !== 'string' ||
        typeof item.species !== 'string' ||
        typeof item.neighbourhood !== 'string' ||
        typeof urgency?.level !== 'string' ||
        typeof item.status !== 'string' ||
        typeof item.createdAt !== 'string' ||
        typeof item.updatedAt !== 'string'
      ) {
        return null
      }
      return {
        caseId: item.caseId,
        species: item.species as Species,
        neighbourhood: item.neighbourhood,
        ...(typeof item.neighbourhoodKey === 'string'
          ? { neighbourhoodKey: item.neighbourhoodKey }
          : {}),
        urgencyLevel: urgency.level as UrgencyLevel,
        status: item.status as ReportStatus,
        createdAt: item.createdAt,
        updatedAt: item.updatedAt,
        ...(typeof item.reporterEmail === 'string' ? { reporterEmail: item.reporterEmail } : {}),
        emailUpdatesOptIn: item.emailUpdatesOptIn === true,
      }
    },

    async listMatchingVerifiedShelters(regionKey: string): Promise<NotificationShelterRecipient[]> {
      const { docClient, QueryCommand } = await getBundle()
      const res = await docClient.send(
        new QueryCommand({
          TableName: config.sheltersTableName,
          IndexName: 'VerificationStatusIndex',
          KeyConditionExpression: 'verificationStatus = :verified',
          FilterExpression:
            'primaryRegionKey = :regionKey AND notificationPreferences.emailNewReports = :enabled',
          ExpressionAttributeValues: {
            ':verified': 'verified',
            ':regionKey': regionKey,
            ':enabled': true,
          },
          ProjectionExpression:
            'shelterId, contactEmail, primaryRegionKey, verificationStatus, notificationPreferences',
        }),
      )
      return (res.Items as NotificationShelterRecipient[] | undefined) ?? []
    },
  }
}

interface SesBundle {
  client: SESv2ClientType
  SendEmailCommand: typeof SendEmailCommandType
}

export function createSesEmailSender(): EmailSender {
  let bundlePromise: Promise<SesBundle> | null = null

  function getBundle(): Promise<SesBundle> {
    if (!bundlePromise) {
      bundlePromise = (async () => {
        const { SESv2Client, SendEmailCommand } = await import('@aws-sdk/client-sesv2')
        return { client: new SESv2Client({}), SendEmailCommand }
      })()
    }
    return bundlePromise
  }

  return {
    async sendEmail(input): Promise<{ messageId?: string }> {
      const { client, SendEmailCommand } = await getBundle()
      const result = await client.send(
        new SendEmailCommand({
          FromEmailAddress: input.from,
          Destination: { ToAddresses: [input.to] },
          ...(input.configurationSetName
            ? { ConfigurationSetName: input.configurationSetName }
            : {}),
          Content: {
            Simple: {
              Subject: { Data: input.email.subject, Charset: 'UTF-8' },
              Body: {
                Text: { Data: input.email.textBody, Charset: 'UTF-8' },
                Html: { Data: input.email.htmlBody, Charset: 'UTF-8' },
              },
            },
          },
        }),
      )
      return { messageId: result.MessageId }
    },
  }
}

interface LambdaBundle {
  client: LambdaClientType
  InvokeCommand: typeof InvokeCommandType
}

export function createLambdaNotificationDispatcher(
  functionArn: string,
): NotificationDispatcher {
  let bundlePromise: Promise<LambdaBundle> | null = null

  function getBundle(): Promise<LambdaBundle> {
    if (!bundlePromise) {
      bundlePromise = (async () => {
        const { LambdaClient, InvokeCommand } = await import('@aws-sdk/client-lambda')
        return { client: new LambdaClient({}), InvokeCommand }
      })()
    }
    return bundlePromise
  }

  return {
    async dispatch(event: NotificationEventPayload): Promise<void> {
      const { client, InvokeCommand } = await getBundle()
      await client.send(
        new InvokeCommand({
          FunctionName: functionArn,
          InvocationType: 'Event',
          // Minimal event payload: never passes emails, GPS, notes, or tracking tokens.
          Payload: Buffer.from(JSON.stringify(event), 'utf8'),
        }),
      )
    },
  }
}
