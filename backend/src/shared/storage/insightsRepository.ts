import type { DynamoDBDocumentClient, QueryCommand as QueryCommandType } from '@aws-sdk/lib-dynamodb'
import type {
  CommunityInsightSummary,
  ReportInsightSummary,
} from '../shelter/insights.ts'
import type {
  CommunityPublicItemType,
  ReportStatus,
  UrgencyLevel,
} from '../types/index.ts'

export interface InsightsQueryResult<T> {
  items: T[]
  /** True when MAX_PAGES_PER_QUERY was reached while DynamoDB still had LastEvaluatedKey. */
  truncated: boolean
}

export interface InsightsDataRepository {
  queryReportSummaries(input: {
    neighbourhoodKey: string | null
    startIso: string
    endIso: string
  }): Promise<InsightsQueryResult<ReportInsightSummary>>
  queryApprovedCommunityItems(input: {
    neighbourhoodKey: string | null
    startIso: string
    endIso: string
  }): Promise<InsightsQueryResult<CommunityInsightSummary>>
}

const MAX_PAGES_PER_QUERY = 10

interface DynamoInsightsBundle {
  docClient: DynamoDBDocumentClient
  QueryCommand: typeof QueryCommandType
}

async function createBundle(): Promise<DynamoInsightsBundle> {
  const [{ DynamoDBClient }, { DynamoDBDocumentClient: DocClient, QueryCommand }] =
    await Promise.all([
      import('@aws-sdk/client-dynamodb'),
      import('@aws-sdk/lib-dynamodb'),
    ])
  return {
    docClient: DocClient.from(new DynamoDBClient({})),
    QueryCommand,
  }
}

/**
 * Scan-free insights repository querying only projected summary fields on
 * dedicated GSIs (`NeighbourhoodCreatedAtIndex` / `ReportCreatedAtIndex` for
 * reports; `NeighbourhoodIndex` / `ModerationStatusIndex` for community items).
 * Never retrieves reporter contacts, coordinates, notes, or moderation notes.
 *
 * Scaling note on `ReportCreatedAtIndex`:
 * The constant hash key `reportPartition = 'REPORT'` is acceptable at dev and
 * early-stage volume, but concentrates all global writes/reads on one logical
 * partition (hot-partition risk at high throughput). Before large-scale traffic,
 * migrate to time-bucketed keys (e.g. `REPORT#YYYY-MM`) or pre-aggregated daily
 * summary items updated via DynamoDB Streams / EventBridge.
 */
export function createDynamoDbInsightsRepository(config: {
  reportsTableName: string
  communityTableName: string
}): InsightsDataRepository {
  let bundlePromise: Promise<DynamoInsightsBundle> | null = null

  function getBundle(): Promise<DynamoInsightsBundle> {
    if (!bundlePromise) {
      bundlePromise = createBundle()
    }
    return bundlePromise
  }

  return {
    async queryReportSummaries(input): Promise<InsightsQueryResult<ReportInsightSummary>> {
      const { docClient, QueryCommand } = await getBundle()
      const summaries: ReportInsightSummary[] = []
      let exclusiveStartKey: Record<string, unknown> | undefined
      let truncated = false

      for (let page = 0; page < MAX_PAGES_PER_QUERY; page++) {
        const result = await docClient.send(
          new QueryCommand(
            input.neighbourhoodKey
              ? {
                  TableName: config.reportsTableName,
                  IndexName: 'NeighbourhoodCreatedAtIndex',
                  KeyConditionExpression:
                    'neighbourhoodKey = :areaKey AND createdAt BETWEEN :startIso AND :endIso',
                  ProjectionExpression: 'neighbourhood, neighbourhoodKey, #status, urgency.#level, createdAt',
                  ExpressionAttributeNames: { '#status': 'status', '#level': 'level' },
                  ExpressionAttributeValues: {
                    ':areaKey': input.neighbourhoodKey,
                    ':startIso': input.startIso,
                    ':endIso': input.endIso,
                  },
                  ...(exclusiveStartKey ? { ExclusiveStartKey: exclusiveStartKey } : {}),
                }
              : {
                  TableName: config.reportsTableName,
                  IndexName: 'ReportCreatedAtIndex',
                  KeyConditionExpression:
                    'reportPartition = :partition AND createdAt BETWEEN :startIso AND :endIso',
                  ProjectionExpression: 'neighbourhood, neighbourhoodKey, #status, urgency.#level, createdAt',
                  ExpressionAttributeNames: { '#status': 'status', '#level': 'level' },
                  ExpressionAttributeValues: {
                    ':partition': 'REPORT',
                    ':startIso': input.startIso,
                    ':endIso': input.endIso,
                  },
                  ...(exclusiveStartKey ? { ExclusiveStartKey: exclusiveStartKey } : {}),
                },
          ),
        )

        for (const item of (result.Items as Array<Record<string, unknown>> | undefined) ?? []) {
          const urgency = item.urgency as { level?: unknown } | undefined
          if (
            typeof item.neighbourhood === 'string' &&
            typeof item.status === 'string' &&
            typeof urgency?.level === 'string' &&
            typeof item.createdAt === 'string'
          ) {
            summaries.push({
              neighbourhood: item.neighbourhood,
              ...(typeof item.neighbourhoodKey === 'string'
                ? { neighbourhoodKey: item.neighbourhoodKey }
                : {}),
              status: item.status as ReportStatus,
              urgencyLevel: urgency.level as UrgencyLevel,
              createdAt: item.createdAt,
            })
          }
        }

        if (!result.LastEvaluatedKey) {
          truncated = false
          break
        }
        exclusiveStartKey = result.LastEvaluatedKey
        if (page === MAX_PAGES_PER_QUERY - 1) {
          truncated = true
        }
      }

      return { items: summaries, truncated }
    },

    async queryApprovedCommunityItems(input): Promise<InsightsQueryResult<CommunityInsightSummary>> {
      const { docClient, QueryCommand } = await getBundle()
      const items: CommunityInsightSummary[] = []
      let exclusiveStartKey: Record<string, unknown> | undefined
      let truncated = false
      const endKey = `${input.endIso}\uffff`

      for (let page = 0; page < MAX_PAGES_PER_QUERY; page++) {
        const result = await docClient.send(
          new QueryCommand(
            input.neighbourhoodKey
              ? {
                  TableName: config.communityTableName,
                  IndexName: 'NeighbourhoodIndex',
                  KeyConditionExpression:
                    'neighbourhoodKey = :areaKey AND itemKey BETWEEN :startKey AND :endKey',
                  FilterExpression: 'moderationStatus = :approved',
                  ProjectionExpression:
                    'itemType, neighbourhood, neighbourhoodKey, moderationStatus, createdAt',
                  ExpressionAttributeValues: {
                    ':areaKey': input.neighbourhoodKey,
                    ':startKey': input.startIso,
                    ':endKey': endKey,
                    ':approved': 'approved',
                  },
                  ...(exclusiveStartKey ? { ExclusiveStartKey: exclusiveStartKey } : {}),
                }
              : {
                  TableName: config.communityTableName,
                  IndexName: 'ModerationStatusIndex',
                  KeyConditionExpression:
                    'moderationStatus = :approved AND itemKey BETWEEN :startKey AND :endKey',
                  ProjectionExpression:
                    'itemType, neighbourhood, neighbourhoodKey, moderationStatus, createdAt',
                  ExpressionAttributeValues: {
                    ':approved': 'approved',
                    ':startKey': input.startIso,
                    ':endKey': endKey,
                  },
                  ...(exclusiveStartKey ? { ExclusiveStartKey: exclusiveStartKey } : {}),
                },
          ),
        )

        for (const item of (result.Items as Array<Record<string, unknown>> | undefined) ?? []) {
          if (
            typeof item.itemType === 'string' &&
            typeof item.neighbourhood === 'string' &&
            typeof item.moderationStatus === 'string' &&
            typeof item.createdAt === 'string'
          ) {
            items.push({
              itemType: item.itemType as CommunityPublicItemType,
              neighbourhood: item.neighbourhood,
              ...(typeof item.neighbourhoodKey === 'string'
                ? { neighbourhoodKey: item.neighbourhoodKey }
                : {}),
              moderationStatus: item.moderationStatus,
              createdAt: item.createdAt,
            })
          }
        }

        if (!result.LastEvaluatedKey) {
          truncated = false
          break
        }
        exclusiveStartKey = result.LastEvaluatedKey
        if (page === MAX_PAGES_PER_QUERY - 1) {
          truncated = true
        }
      }

      return { items, truncated }
    },
  }
}

