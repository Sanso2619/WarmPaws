import type {
  DynamoDBDocumentClient,
  GetCommand as GetCommandType,
  PutCommand as PutCommandType,
} from '@aws-sdk/lib-dynamodb'
import type { RescueReportRecord } from '../types/index.ts'

export interface ReportsRepository {
  /** Persists a new report; throws on key collision (`ConditionalCheckFailedException`). */
  putNewReport(record: RescueReportRecord): Promise<void>
}

export interface ReportsReadRepository {
  /** Retrieves a single report by primary key, or `null` if not found. */
  getReportByCaseId(caseId: string): Promise<Partial<RescueReportRecord> | null>
}

export function isConditionalCheckFailedError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false
  return (error as { name?: unknown }).name === 'ConditionalCheckFailedException'
}

interface DynamoClientBundle {
  docClient: DynamoDBDocumentClient
  PutCommand: typeof PutCommandType
  GetCommand: typeof GetCommandType
}

async function createDynamoClientBundle(): Promise<DynamoClientBundle> {
  const [{ DynamoDBClient }, { DynamoDBDocumentClient: DocClient, PutCommand, GetCommand }] =
    await Promise.all([
      import('@aws-sdk/client-dynamodb'),
      import('@aws-sdk/lib-dynamodb'),
    ])
  const client = new DynamoDBClient({})
  const docClient = DocClient.from(client, {
    marshallOptions: {
      removeUndefinedValues: true,
    },
  })
  return { docClient, PutCommand, GetCommand }
}

/**
 * Creates a DynamoDB-backed write repository using AWS SDK v3.
 * `@aws-sdk/client-dynamodb` and `@aws-sdk/lib-dynamodb` are loaded lazily
 * and excluded from the Lambda bundle because AWS Lambda `nodejs22.x` includes
 * them natively in the runtime.
 */
export function createDynamoDbReportsRepository(tableName: string): ReportsRepository {
  let clientPromise: Promise<DynamoClientBundle> | null = null

  function getClient(): Promise<DynamoClientBundle> {
    if (!clientPromise) {
      clientPromise = createDynamoClientBundle()
    }
    return clientPromise
  }

  return {
    async putNewReport(record: RescueReportRecord): Promise<void> {
      const { docClient, PutCommand } = await getClient()
      await docClient.send(
        new PutCommand({
          TableName: tableName,
          Item: record,
          ConditionExpression: 'attribute_not_exists(caseId)',
        }),
      )
    },
  }
}

/**
 * Creates a least-privilege DynamoDB read repository using `GetCommand` with
 * an explicit `ProjectionExpression` so private fields (reporterContact, exact
 * coordinates, reporterLocation, locationLabel, notes, internalNotes, imageKey)
 * are never transferred into the tracking Lambda.
 */
export function createDynamoDbReportsReadRepository(tableName: string): ReportsReadRepository {
  let clientPromise: Promise<DynamoClientBundle> | null = null

  function getClient(): Promise<DynamoClientBundle> {
    if (!clientPromise) {
      clientPromise = createDynamoClientBundle()
    }
    return clientPromise
  }

  return {
    async getReportByCaseId(caseId: string): Promise<Partial<RescueReportRecord> | null> {
      const { docClient, GetCommand } = await getClient()
      const result = await docClient.send(
        new GetCommand({
          TableName: tableName,
          Key: { caseId },
          ProjectionExpression:
            'caseId, trackingTokenHash, species, neighbourhood, #status, urgency.#level, createdAt, updatedAt, statusHistory, assignedShelterName, outcomeSummary',
          ExpressionAttributeNames: {
            '#status': 'status',
            '#level': 'level',
          },
        }),
      )
      return (result.Item as Partial<RescueReportRecord> | undefined) ?? null
    },
  }
}
