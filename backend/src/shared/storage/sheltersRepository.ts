import type { ShelterRecord } from '../types/index.ts'

export interface SheltersReadRepository {
  /** Looks up a shelter organisation record by its trusted Cognito owner `sub`. */
  getShelterByOwnerUserId(ownerUserId: string): Promise<ShelterRecord | null>
}

export function createDynamoDbSheltersReadRepository(tableName: string): SheltersReadRepository {
  let clientPromise: Promise<{
    send: (command: unknown) => Promise<{ Items?: Record<string, unknown>[] }>
    QueryCommand: new (input: {
      TableName: string
      IndexName: string
      KeyConditionExpression: string
      ExpressionAttributeValues: Record<string, unknown>
      Limit: number
    }) => unknown
  }> | null = null

  function getClient() {
    if (!clientPromise) {
      clientPromise = (async () => {
        const [{ DynamoDBClient }, { DynamoDBDocumentClient, QueryCommand }] = await Promise.all([
          import('@aws-sdk/client-dynamodb'),
          import('@aws-sdk/lib-dynamodb'),
        ])
        const docClient = DynamoDBDocumentClient.from(new DynamoDBClient({}))
        return {
          send: (command: unknown) => docClient.send(command as never) as Promise<{ Items?: Record<string, unknown>[] }>,
          QueryCommand,
        }
      })()
    }
    return clientPromise
  }

  return {
    async getShelterByOwnerUserId(ownerUserId: string): Promise<ShelterRecord | null> {
      const { send, QueryCommand } = await getClient()
      const result = await send(
        new QueryCommand({
          TableName: tableName,
          IndexName: 'OwnerUserIdIndex',
          KeyConditionExpression: 'ownerUserId = :ownerUserId',
          ExpressionAttributeValues: {
            ':ownerUserId': ownerUserId,
          },
          Limit: 1,
        }),
      )
      const item = result.Items?.[0]
      return item ? (item as unknown as ShelterRecord) : null
    },
  }
}
