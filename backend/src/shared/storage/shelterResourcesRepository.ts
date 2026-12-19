import type {
  DeleteCommand as DeleteCommandType,
  DynamoDBDocumentClient,
  GetCommand as GetCommandType,
  PutCommand as PutCommandType,
  QueryCommand as QueryCommandType,
  UpdateCommand as UpdateCommandType,
} from '@aws-sdk/lib-dynamodb'
import { MAX_RESOURCE_QUANTITY } from '../shelter/resources.ts'
import type { ShelterResourceRecord, UpdateShelterResourceRequest } from '../types/index.ts'

export interface ShelterResourcesRepository {
  listResourcesByShelter(shelterId: string): Promise<ShelterResourceRecord[]>
  getResource(shelterId: string, resourceId: string): Promise<ShelterResourceRecord | null>
  createResource(record: ShelterResourceRecord): Promise<void>
  updateResource(input: {
    shelterId: string
    resourceId: string
    patch: UpdateShelterResourceRequest
    updatedAt: string
  }): Promise<ShelterResourceRecord>
  deleteResource(input: {
    shelterId: string
    resourceId: string
    expectedVersion?: number
  }): Promise<void>
}

interface DynamoResourcesBundle {
  docClient: DynamoDBDocumentClient
  QueryCommand: typeof QueryCommandType
  GetCommand: typeof GetCommandType
  PutCommand: typeof PutCommandType
  UpdateCommand: typeof UpdateCommandType
  DeleteCommand: typeof DeleteCommandType
}

async function createDynamoResourcesBundle(): Promise<DynamoResourcesBundle> {
  const [
    { DynamoDBClient },
    {
      DynamoDBDocumentClient: DocClient,
      QueryCommand,
      GetCommand,
      PutCommand,
      UpdateCommand,
      DeleteCommand,
    },
  ] = await Promise.all([
    import('@aws-sdk/client-dynamodb'),
    import('@aws-sdk/lib-dynamodb'),
  ])
  const docClient = DocClient.from(new DynamoDBClient({}), {
    marshallOptions: { removeUndefinedValues: true },
  })
  return { docClient, QueryCommand, GetCommand, PutCommand, UpdateCommand, DeleteCommand }
}

export function createDynamoDbShelterResourcesRepository(
  tableName: string,
): ShelterResourcesRepository {
  let clientPromise: Promise<DynamoResourcesBundle> | null = null

  function getClient(): Promise<DynamoResourcesBundle> {
    if (!clientPromise) {
      clientPromise = createDynamoResourcesBundle()
    }
    return clientPromise
  }

  return {
    async listResourcesByShelter(shelterId: string): Promise<ShelterResourceRecord[]> {
      const { docClient, QueryCommand } = await getClient()
      const result = await docClient.send(
        new QueryCommand({
          TableName: tableName,
          KeyConditionExpression: 'shelterId = :shelterId',
          ExpressionAttributeValues: {
            ':shelterId': shelterId,
          },
        }),
      )
      return (result.Items as ShelterResourceRecord[] | undefined) ?? []
    },

    async getResource(shelterId: string, resourceId: string): Promise<ShelterResourceRecord | null> {
      const { docClient, GetCommand } = await getClient()
      const result = await docClient.send(
        new GetCommand({
          TableName: tableName,
          Key: { shelterId, resourceId },
        }),
      )
      return (result.Item as ShelterResourceRecord | undefined) ?? null
    },

    async createResource(record: ShelterResourceRecord): Promise<void> {
      const { docClient, PutCommand } = await getClient()
      await docClient.send(
        new PutCommand({
          TableName: tableName,
          Item: record,
          ConditionExpression: 'attribute_not_exists(shelterId) AND attribute_not_exists(resourceId)',
        }),
      )
    },

    async updateResource(input): Promise<ShelterResourceRecord> {
      const { docClient, UpdateCommand } = await getClient()
      const { patch } = input

      const setParts: string[] = ['updatedAt = :updatedAt', '#version = if_not_exists(#version, :zero) + :one']
      const removeParts: string[] = []
      const names: Record<string, string> = { '#version': 'version' }
      const values: Record<string, unknown> = {
        ':updatedAt': input.updatedAt,
        ':zero': 0,
        ':one': 1,
      }
      const conditions: string[] = ['attribute_exists(shelterId)', 'attribute_exists(resourceId)']

      if (patch.label !== undefined) {
        setParts.push('#label = :label')
        names['#label'] = 'label'
        values[':label'] = patch.label
      }
      if (patch.category !== undefined) {
        setParts.push('category = :category')
        values[':category'] = patch.category
      }
      if (patch.unit !== undefined) {
        setParts.push('#unit = :unit')
        names['#unit'] = 'unit'
        values[':unit'] = patch.unit
      }
      if (patch.target !== undefined) {
        setParts.push('#target = :target')
        names['#target'] = 'target'
        values[':target'] = patch.target
      }
      if (patch.quantity !== undefined) {
        setParts.push('quantity = :quantity')
        values[':quantity'] = patch.quantity
      } else if (patch.quantityDelta !== undefined) {
        setParts.push('quantity = quantity + :delta')
        values[':delta'] = patch.quantityDelta
        if (patch.quantityDelta < 0) {
          conditions.push('quantity >= :minQty')
          values[':minQty'] = Math.abs(patch.quantityDelta)
        } else if (patch.quantityDelta > 0) {
          conditions.push('quantity <= :maxQtyBeforeAdd')
          values[':maxQtyBeforeAdd'] = MAX_RESOURCE_QUANTITY - patch.quantityDelta
        }
      }
      if (patch.note !== undefined) {
        if (patch.note === null) {
          removeParts.push('note')
        } else {
          setParts.push('note = :note')
          values[':note'] = patch.note
        }
      }
      if (patch.expectedVersion !== undefined) {
        conditions.push('#version = :expectedVersion')
        values[':expectedVersion'] = patch.expectedVersion
      }

      const updateExpression = [
        `SET ${setParts.join(', ')}`,
        ...(removeParts.length > 0 ? [`REMOVE ${removeParts.join(', ')}`] : []),
      ].join(' ')

      const result = await docClient.send(
        new UpdateCommand({
          TableName: tableName,
          Key: { shelterId: input.shelterId, resourceId: input.resourceId },
          UpdateExpression: updateExpression,
          ConditionExpression: conditions.join(' AND '),
          ExpressionAttributeNames: names,
          ExpressionAttributeValues: values,
          ReturnValues: 'ALL_NEW',
        }),
      )
      return result.Attributes as ShelterResourceRecord
    },

    async deleteResource(input): Promise<void> {
      const { docClient, DeleteCommand } = await getClient()
      const conditions = ['attribute_exists(shelterId)', 'attribute_exists(resourceId)']
      const names: Record<string, string> = {}
      const values: Record<string, unknown> = {}

      if (input.expectedVersion !== undefined) {
        conditions.push('#version = :expectedVersion')
        names['#version'] = 'version'
        values[':expectedVersion'] = input.expectedVersion
      }

      await docClient.send(
        new DeleteCommand({
          TableName: tableName,
          Key: { shelterId: input.shelterId, resourceId: input.resourceId },
          ConditionExpression: conditions.join(' AND '),
          ...(Object.keys(names).length > 0 ? { ExpressionAttributeNames: names } : {}),
          ...(Object.keys(values).length > 0 ? { ExpressionAttributeValues: values } : {}),
        }),
      )
    },
  }
}
