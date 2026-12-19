import type {
  DynamoDBDocumentClient,
  PutCommand as PutCommandType,
} from '@aws-sdk/lib-dynamodb'
import type { RescueReportRecord } from '../types/index.ts'

export interface ReportsRepository {
  /** Persists a new report; throws on key collision (`ConditionalCheckFailedException`). */
  putNewReport(record: RescueReportRecord): Promise<void>
}

export function isConditionalCheckFailedError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false
  return (error as { name?: unknown }).name === 'ConditionalCheckFailedException'
}

interface DynamoClientBundle {
  docClient: DynamoDBDocumentClient
  PutCommand: typeof PutCommandType
}

/**
 * Creates a DynamoDB-backed repository using AWS SDK v3.
 * `@aws-sdk/client-dynamodb` and `@aws-sdk/lib-dynamodb` are loaded lazily
 * and excluded from the Lambda bundle because AWS Lambda `nodejs22.x` includes
 * them natively in the runtime.
 */
export function createDynamoDbReportsRepository(tableName: string): ReportsRepository {
  let clientPromise: Promise<DynamoClientBundle> | null = null

  async function getClient(): Promise<DynamoClientBundle> {
    if (!clientPromise) {
      clientPromise = (async () => {
        const [{ DynamoDBClient }, { DynamoDBDocumentClient: DocClient, PutCommand }] =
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
        return { docClient, PutCommand }
      })()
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
