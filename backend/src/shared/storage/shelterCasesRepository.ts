import type {
  DynamoDBDocumentClient,
  GetCommand as GetCommandType,
  QueryCommand as QueryCommandType,
  UpdateCommand as UpdateCommandType,
} from '@aws-sdk/lib-dynamodb'
import type {
  ReportStatus,
  RescueReportRecord,
  ShelterDecision,
  ShelterInternalNote,
  StatusHistoryEntry,
  UrgencyLevel,
} from '../types/index.ts'

export interface CasePageResult {
  items: RescueReportRecord[]
  lastEvaluatedKey?: Record<string, unknown>
}

export interface DecisionMutationInput {
  caseId: string
  decision: ShelterDecision
  shelterId: string
  shelterName: string
  updatedAt: string
  historyEntry: StatusHistoryEntry
  internalNote?: ShelterInternalNote
}

export interface StatusMutationInput {
  caseId: string
  shelterId: string
  expectedCurrentStatus: ReportStatus
  nextStatus: ReportStatus
  updatedAt: string
  historyEntry: StatusHistoryEntry
  internalNote?: ShelterInternalNote
  outcomeSummary?: string
  assignedResponderName?: string
}

export interface ShelterCasesRepository {
  queryIncomingCases(input: {
    status: ReportStatus
    urgency?: UrgencyLevel
    limit: number
    exclusiveStartKey?: Record<string, unknown>
  }): Promise<CasePageResult>
  queryShelterCases(input: {
    shelterId: string
    status?: ReportStatus
    urgency?: UrgencyLevel
    limit: number
    exclusiveStartKey?: Record<string, unknown>
  }): Promise<CasePageResult>
  getCaseById(caseId: string): Promise<RescueReportRecord | null>
  decideCase(input: DecisionMutationInput): Promise<RescueReportRecord>
  updateCaseStatus(input: StatusMutationInput): Promise<RescueReportRecord>
}

interface DynamoCasesBundle {
  docClient: DynamoDBDocumentClient
  QueryCommand: typeof QueryCommandType
  GetCommand: typeof GetCommandType
  UpdateCommand: typeof UpdateCommandType
}

async function createDynamoCasesBundle(): Promise<DynamoCasesBundle> {
  const [
    { DynamoDBClient },
    { DynamoDBDocumentClient: DocClient, QueryCommand, GetCommand, UpdateCommand },
  ] = await Promise.all([
    import('@aws-sdk/client-dynamodb'),
    import('@aws-sdk/lib-dynamodb'),
  ])
  const docClient = DocClient.from(new DynamoDBClient({}), {
    marshallOptions: {
      removeUndefinedValues: true,
    },
  })
  return { docClient, QueryCommand, GetCommand, UpdateCommand }
}

export function createDynamoDbShelterCasesRepository(tableName: string): ShelterCasesRepository {
  let clientPromise: Promise<DynamoCasesBundle> | null = null

  function getClient(): Promise<DynamoCasesBundle> {
    if (!clientPromise) {
      clientPromise = createDynamoCasesBundle()
    }
    return clientPromise
  }

  return {
    async queryIncomingCases(input): Promise<CasePageResult> {
      const { docClient, QueryCommand } = await getClient()
      const filterParts = ['attribute_not_exists(assignedShelterId)']
      const names: Record<string, string> = { '#status': 'status' }
      const values: Record<string, unknown> = { ':status': input.status }

      if (input.urgency) {
        names['#level'] = 'level'
        values[':urgency'] = input.urgency
        filterParts.push('urgency.#level = :urgency')
      }

      const result = await docClient.send(
        new QueryCommand({
          TableName: tableName,
          IndexName: 'StatusUrgencyIndex',
          KeyConditionExpression: '#status = :status',
          FilterExpression: filterParts.join(' AND '),
          ExpressionAttributeNames: names,
          ExpressionAttributeValues: values,
          ScanIndexForward: false, // Highest urgency first
          Limit: input.limit,
          ...(input.exclusiveStartKey ? { ExclusiveStartKey: input.exclusiveStartKey } : {}),
        }),
      )

      return {
        items: (result.Items as RescueReportRecord[] | undefined) ?? [],
        lastEvaluatedKey: result.LastEvaluatedKey,
      }
    },

    async queryShelterCases(input): Promise<CasePageResult> {
      const { docClient, QueryCommand } = await getClient()
      const filterParts: string[] = []
      const names: Record<string, string> = {}
      const values: Record<string, unknown> = { ':shelterId': input.shelterId }

      if (input.status) {
        names['#status'] = 'status'
        values[':status'] = input.status
        filterParts.push('#status = :status')
      }
      if (input.urgency) {
        names['#level'] = 'level'
        values[':urgency'] = input.urgency
        filterParts.push('urgency.#level = :urgency')
      }

      const result = await docClient.send(
        new QueryCommand({
          TableName: tableName,
          IndexName: 'ShelterUpdatedAtIndex',
          KeyConditionExpression: 'assignedShelterId = :shelterId',
          ...(filterParts.length > 0 ? { FilterExpression: filterParts.join(' AND ') } : {}),
          ...(Object.keys(names).length > 0 ? { ExpressionAttributeNames: names } : {}),
          ExpressionAttributeValues: values,
          ScanIndexForward: false, // Most recently updated first
          Limit: input.limit,
          ...(input.exclusiveStartKey ? { ExclusiveStartKey: input.exclusiveStartKey } : {}),
        }),
      )

      return {
        items: (result.Items as RescueReportRecord[] | undefined) ?? [],
        lastEvaluatedKey: result.LastEvaluatedKey,
      }
    },

    async getCaseById(caseId: string): Promise<RescueReportRecord | null> {
      const { docClient, GetCommand } = await getClient()
      const result = await docClient.send(
        new GetCommand({
          TableName: tableName,
          Key: { caseId },
        }),
      )
      return (result.Item as RescueReportRecord | undefined) ?? null
    },

    async decideCase(input): Promise<RescueReportRecord> {
      const { docClient, UpdateCommand } = await getClient()
      const nextStatus: ReportStatus = input.decision === 'accept' ? 'accepted' : 'declined'

      const setParts = [
        'assignedShelterId = :shelterId',
        'assignedShelterName = :shelterName',
        '#status = :nextStatus',
        'updatedAt = :updatedAt',
        'statusHistory = list_append(if_not_exists(statusHistory, :emptyList), :historyEntry)',
      ]
      const values: Record<string, unknown> = {
        ':shelterId': input.shelterId,
        ':shelterName': input.shelterName,
        ':nextStatus': nextStatus,
        ':updatedAt': input.updatedAt,
        ':emptyList': [],
        ':historyEntry': [input.historyEntry],
        ':submitted': 'submitted',
        ':underReview': 'under_review',
      }

      if (input.internalNote) {
        setParts.push('internalNotes = list_append(if_not_exists(internalNotes, :emptyList), :internalNote)')
        values[':internalNote'] = [input.internalNote]
      }

      let conditionExpression: string
      if (input.decision === 'accept') {
        conditionExpression =
          'attribute_exists(caseId) AND attribute_not_exists(assignedShelterId) AND (#status = :submitted OR #status = :underReview)'
      } else {
        values[':accepted'] = 'accepted'
        conditionExpression =
          'attribute_exists(caseId) AND ((attribute_not_exists(assignedShelterId) AND (#status = :submitted OR #status = :underReview)) OR (assignedShelterId = :shelterId AND (#status = :submitted OR #status = :underReview OR #status = :accepted)))'
      }

      const result = await docClient.send(
        new UpdateCommand({
          TableName: tableName,
          Key: { caseId: input.caseId },
          UpdateExpression: `SET ${setParts.join(', ')}`,
          ConditionExpression: conditionExpression,
          ExpressionAttributeNames: { '#status': 'status' },
          ExpressionAttributeValues: values,
          ReturnValues: 'ALL_NEW',
        }),
      )
      return result.Attributes as RescueReportRecord
    },

    async updateCaseStatus(input): Promise<RescueReportRecord> {
      const { docClient, UpdateCommand } = await getClient()

      const setParts = [
        '#status = :nextStatus',
        'updatedAt = :updatedAt',
        'statusHistory = list_append(if_not_exists(statusHistory, :emptyList), :historyEntry)',
      ]
      const values: Record<string, unknown> = {
        ':shelterId': input.shelterId,
        ':expectedStatus': input.expectedCurrentStatus,
        ':nextStatus': input.nextStatus,
        ':updatedAt': input.updatedAt,
        ':emptyList': [],
        ':historyEntry': [input.historyEntry],
      }

      if (input.internalNote) {
        setParts.push('internalNotes = list_append(if_not_exists(internalNotes, :emptyList), :internalNote)')
        values[':internalNote'] = [input.internalNote]
      }
      if (input.outcomeSummary !== undefined) {
        setParts.push('outcomeSummary = :outcomeSummary')
        values[':outcomeSummary'] = input.outcomeSummary
      }
      if (input.assignedResponderName !== undefined) {
        setParts.push('assignedResponderName = :assignedResponderName')
        values[':assignedResponderName'] = input.assignedResponderName
      }

      const result = await docClient.send(
        new UpdateCommand({
          TableName: tableName,
          Key: { caseId: input.caseId },
          UpdateExpression: `SET ${setParts.join(', ')}`,
          ConditionExpression:
            'attribute_exists(caseId) AND assignedShelterId = :shelterId AND #status = :expectedStatus',
          ExpressionAttributeNames: { '#status': 'status' },
          ExpressionAttributeValues: values,
          ReturnValues: 'ALL_NEW',
        }),
      )
      return result.Attributes as RescueReportRecord
    },
  }
}
