import type {
  DynamoDBDocumentClient,
  PutCommand as PutCommandType,
  QueryCommand as QueryCommandType,
  UpdateCommand as UpdateCommandType,
} from '@aws-sdk/lib-dynamodb'
import type {
  CommunityItemRecord,
  CommunityModerationStatus,
  CommunityPublicItemType,
  Species,
} from '../types/index.ts'

export interface CommunityPageResult {
  items: CommunityItemRecord[]
  lastEvaluatedKey?: Record<string, unknown>
}

export interface CommunityItemsRepository {
  queryApprovedItems(input: {
    itemType?: CommunityPublicItemType
    species?: Species
    neighbourhoodKey?: string
    limit: number
    exclusiveStartKey?: Record<string, unknown>
  }): Promise<CommunityPageResult>
  getItemById(itemId: string): Promise<CommunityItemRecord | null>
  createPendingItem(record: CommunityItemRecord): Promise<void>
  moderateItem(input: {
    itemType: CommunityPublicItemType
    itemKey: string
    nextStatus: Extract<CommunityModerationStatus, 'approved' | 'rejected'>
    moderatedAt: string
    moderatedByUserId: string
    moderationNote?: string
  }): Promise<CommunityItemRecord>
}

interface DynamoCommunityBundle {
  docClient: DynamoDBDocumentClient
  QueryCommand: typeof QueryCommandType
  PutCommand: typeof PutCommandType
  UpdateCommand: typeof UpdateCommandType
}

async function createDynamoCommunityBundle(): Promise<DynamoCommunityBundle> {
  const [
    { DynamoDBClient },
    { DynamoDBDocumentClient: DocClient, QueryCommand, PutCommand, UpdateCommand },
  ] = await Promise.all([
    import('@aws-sdk/client-dynamodb'),
    import('@aws-sdk/lib-dynamodb'),
  ])
  const docClient = DocClient.from(new DynamoDBClient({}), {
    marshallOptions: { removeUndefinedValues: true },
  })
  return { docClient, QueryCommand, PutCommand, UpdateCommand }
}

export function createDynamoDbCommunityRepository(tableName: string): CommunityItemsRepository {
  let clientPromise: Promise<DynamoCommunityBundle> | null = null

  function getClient(): Promise<DynamoCommunityBundle> {
    if (!clientPromise) {
      clientPromise = createDynamoCommunityBundle()
    }
    return clientPromise
  }

  return {
    async queryApprovedItems(input): Promise<CommunityPageResult> {
      const { docClient, QueryCommand } = await getClient()
      const filterParts: string[] = []
      const values: Record<string, unknown> = { ':approved': 'approved' }

      if (input.itemType) {
        filterParts.push('itemType = :itemType')
        values[':itemType'] = input.itemType
      }
      if (input.species) {
        filterParts.push('species = :species')
        values[':species'] = input.species
      }
      if (input.neighbourhoodKey) {
        filterParts.push('neighbourhoodKey = :neighbourhoodKey')
        values[':neighbourhoodKey'] = input.neighbourhoodKey
      }

      const result = await docClient.send(
        new QueryCommand({
          TableName: tableName,
          IndexName: 'ModerationStatusIndex',
          KeyConditionExpression: 'moderationStatus = :approved',
          ...(filterParts.length > 0 ? { FilterExpression: filterParts.join(' AND ') } : {}),
          ExpressionAttributeValues: values,
          ScanIndexForward: false, // Newest approved items first
          Limit: input.limit,
          ...(input.exclusiveStartKey ? { ExclusiveStartKey: input.exclusiveStartKey } : {}),
        }),
      )

      return {
        items: (result.Items as CommunityItemRecord[] | undefined) ?? [],
        lastEvaluatedKey: result.LastEvaluatedKey,
      }
    },

    async getItemById(itemId: string): Promise<CommunityItemRecord | null> {
      const { docClient, QueryCommand } = await getClient()
      const result = await docClient.send(
        new QueryCommand({
          TableName: tableName,
          IndexName: 'ItemIdIndex',
          KeyConditionExpression: 'itemId = :itemId',
          ExpressionAttributeValues: {
            ':itemId': itemId,
          },
          Limit: 1,
        }),
      )
      return (result.Items?.[0] as CommunityItemRecord | undefined) ?? null
    },

    async createPendingItem(record: CommunityItemRecord): Promise<void> {
      const { docClient, PutCommand } = await getClient()
      await docClient.send(
        new PutCommand({
          TableName: tableName,
          Item: record,
          ConditionExpression: 'attribute_not_exists(itemType) AND attribute_not_exists(itemKey)',
        }),
      )
    },

    async moderateItem(input): Promise<CommunityItemRecord> {
      const { docClient, UpdateCommand } = await getClient()
      const setParts = [
        'moderationStatus = :nextStatus',
        'moderatedAt = :moderatedAt',
        'moderatedByUserId = :moderatedByUserId',
        'updatedAt = :moderatedAt',
      ]
      const values: Record<string, unknown> = {
        ':pending': 'pending',
        ':nextStatus': input.nextStatus,
        ':moderatedAt': input.moderatedAt,
        ':moderatedByUserId': input.moderatedByUserId,
      }

      if (input.moderationNote) {
        setParts.push('moderationNote = :moderationNote')
        values[':moderationNote'] = input.moderationNote
      }

      const result = await docClient.send(
        new UpdateCommand({
          TableName: tableName,
          Key: { itemType: input.itemType, itemKey: input.itemKey },
          UpdateExpression: `SET ${setParts.join(', ')}`,
          ConditionExpression:
            'attribute_exists(itemType) AND attribute_exists(itemKey) AND moderationStatus = :pending',
          ExpressionAttributeValues: values,
          ReturnValues: 'ALL_NEW',
        }),
      )
      return result.Attributes as CommunityItemRecord
    },
  }
}
