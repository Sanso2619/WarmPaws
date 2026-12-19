import type {
  DynamoDBDocumentClient,
  GetCommand as GetCommandType,
  PutCommand as PutCommandType,
  QueryCommand as QueryCommandType,
  UpdateCommand as UpdateCommandType,
} from '@aws-sdk/lib-dynamodb'
import type { ShelterRecord, ShelterVerificationStatus } from '../types/index.ts'

export interface AdminSheltersRepository {
  getShelterById(shelterId: string): Promise<ShelterRecord | null>
  existsByOrganisationCode(organisationCode: string): Promise<boolean>
  existsByOwnerUserId(ownerUserId: string): Promise<boolean>
  listByVerificationStatus(status: ShelterVerificationStatus, limit: number): Promise<ShelterRecord[]>
  createPendingShelter(record: ShelterRecord): Promise<void>
  attachInvitedUser(input: {
    shelterId: string
    ownerUserId: string
    invitedEmail: string
    updatedAt: string
  }): Promise<ShelterRecord>
  applyVerificationDecision(input: {
    shelterId: string
    decision: 'approve' | 'reject'
    decidedAt: string
    decidedByUserId: string
    verificationNote?: string
  }): Promise<ShelterRecord>
}

interface DynamoAdminSheltersBundle {
  docClient: DynamoDBDocumentClient
  GetCommand: typeof GetCommandType
  PutCommand: typeof PutCommandType
  UpdateCommand: typeof UpdateCommandType
  QueryCommand: typeof QueryCommandType
}

async function createBundle(): Promise<DynamoAdminSheltersBundle> {
  const [
    { DynamoDBClient },
    {
      DynamoDBDocumentClient: DocClient,
      GetCommand,
      PutCommand,
      UpdateCommand,
      QueryCommand,
    },
  ] = await Promise.all([
    import('@aws-sdk/client-dynamodb'),
    import('@aws-sdk/lib-dynamodb'),
  ])
  const docClient = DocClient.from(new DynamoDBClient({}), {
    marshallOptions: { removeUndefinedValues: true },
  })
  return { docClient, GetCommand, PutCommand, UpdateCommand, QueryCommand }
}

export function createDynamoDbAdminSheltersRepository(tableName: string): AdminSheltersRepository {
  let bundlePromise: Promise<DynamoAdminSheltersBundle> | null = null

  function getBundle(): Promise<DynamoAdminSheltersBundle> {
    if (!bundlePromise) {
      bundlePromise = createBundle()
    }
    return bundlePromise
  }

  return {
    async getShelterById(shelterId: string): Promise<ShelterRecord | null> {
      const { docClient, GetCommand } = await getBundle()
      const result = await docClient.send(
        new GetCommand({
          TableName: tableName,
          Key: { shelterId },
        }),
      )
      return (result.Item as ShelterRecord | undefined) ?? null
    },

    async existsByOrganisationCode(organisationCode: string): Promise<boolean> {
      const { docClient, QueryCommand } = await getBundle()
      const result = await docClient.send(
        new QueryCommand({
          TableName: tableName,
          IndexName: 'OrganisationCodeIndex',
          KeyConditionExpression: 'organisationCode = :code',
          ExpressionAttributeValues: { ':code': organisationCode },
          Limit: 1,
        }),
      )
      return Boolean(result.Items && result.Items.length > 0)
    },

    async existsByOwnerUserId(ownerUserId: string): Promise<boolean> {
      const { docClient, QueryCommand } = await getBundle()
      const result = await docClient.send(
        new QueryCommand({
          TableName: tableName,
          IndexName: 'OwnerUserIdIndex',
          KeyConditionExpression: 'ownerUserId = :ownerUserId',
          ExpressionAttributeValues: { ':ownerUserId': ownerUserId },
          Limit: 1,
        }),
      )
      return Boolean(result.Items && result.Items.length > 0)
    },

    async listByVerificationStatus(
      status: ShelterVerificationStatus,
      limit: number,
    ): Promise<ShelterRecord[]> {
      const { docClient, QueryCommand } = await getBundle()
      const result = await docClient.send(
        new QueryCommand({
          TableName: tableName,
          IndexName: 'VerificationStatusIndex',
          KeyConditionExpression: 'verificationStatus = :status',
          ExpressionAttributeValues: { ':status': status },
          ScanIndexForward: false,
          Limit: limit,
        }),
      )
      return (result.Items as ShelterRecord[] | undefined) ?? []
    },

    async createPendingShelter(record: ShelterRecord): Promise<void> {
      const { docClient, PutCommand } = await getBundle()
      await docClient.send(
        new PutCommand({
          TableName: tableName,
          Item: record,
          ConditionExpression: 'attribute_not_exists(shelterId)',
        }),
      )
    },

    async attachInvitedUser(input): Promise<ShelterRecord> {
      const { docClient, UpdateCommand } = await getBundle()
      const result = await docClient.send(
        new UpdateCommand({
          TableName: tableName,
          Key: { shelterId: input.shelterId },
          UpdateExpression:
            'SET ownerUserId = :ownerUserId, invitedEmail = :invitedEmail, updatedAt = :updatedAt',
          ConditionExpression:
            'attribute_exists(shelterId) AND attribute_not_exists(ownerUserId) AND (verificationStatus = :pending OR verificationStatus = :verified)',
          ExpressionAttributeValues: {
            ':ownerUserId': input.ownerUserId,
            ':invitedEmail': input.invitedEmail,
            ':updatedAt': input.updatedAt,
            ':pending': 'pending',
            ':verified': 'verified',
          },
          ReturnValues: 'ALL_NEW',
        }),
      )
      return result.Attributes as ShelterRecord
    },

    async applyVerificationDecision(input): Promise<ShelterRecord> {
      const { docClient, UpdateCommand } = await getBundle()
      const nextStatus: ShelterVerificationStatus =
        input.decision === 'approve' ? 'verified' : 'suspended'

      const setParts = [
        'verificationStatus = :nextStatus',
        'updatedAt = :decidedAt',
        'verifiedByUserId = :decidedByUserId',
      ]
      const values: Record<string, unknown> = {
        ':nextStatus': nextStatus,
        ':decidedAt': input.decidedAt,
        ':decidedByUserId': input.decidedByUserId,
        ':pending': 'pending',
      }

      if (input.decision === 'approve') {
        setParts.push('verifiedAt = :decidedAt')
      } else {
        setParts.push('rejectedAt = :decidedAt')
        values[':verified'] = 'verified'
      }

      if (input.verificationNote) {
        setParts.push('verificationNote = :note')
        values[':note'] = input.verificationNote
      }

      const conditionExpression =
        input.decision === 'approve'
          ? 'attribute_exists(shelterId) AND verificationStatus = :pending'
          : 'attribute_exists(shelterId) AND (verificationStatus = :pending OR verificationStatus = :verified)'

      const result = await docClient.send(
        new UpdateCommand({
          TableName: tableName,
          Key: { shelterId: input.shelterId },
          UpdateExpression: `SET ${setParts.join(', ')}`,
          ConditionExpression: conditionExpression,
          ExpressionAttributeValues: values,
          ReturnValues: 'ALL_NEW',
        }),
      )
      return result.Attributes as ShelterRecord
    },
  }
}
