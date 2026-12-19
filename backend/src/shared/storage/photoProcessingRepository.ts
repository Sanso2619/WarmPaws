import type {
  InvokeCommand as InvokeCommandType,
  LambdaClient as LambdaClientType,
} from '@aws-sdk/client-lambda'
import type {
  DeleteObjectCommand as DeleteObjectCommandType,
  GetObjectCommand as GetObjectCommandType,
  PutObjectCommand as PutObjectCommandType,
  S3Client as S3ClientType,
} from '@aws-sdk/client-s3'
import type {
  DynamoDBDocumentClient,
  GetCommand as GetCommandType,
  UpdateCommand as UpdateCommandType,
} from '@aws-sdk/lib-dynamodb'
import { MAX_PHOTO_BYTES, type AllowedPhotoContentType } from '../photos/policy.ts'
import type {
  ImageProcessingErrorCode,
  ImageProcessingStatus,
} from '../types/index.ts'

export interface PhotoProcessingS3Repository {
  getPendingObjectBytes(key: string): Promise<Uint8Array | null>
  putProcessedObject(input: {
    key: string
    body: Buffer
    contentType: AllowedPhotoContentType
  }): Promise<void>
  deletePendingObject(key: string): Promise<void>
}

export interface ReportPhotoState {
  caseId: string
  imageKey?: string
  processedImageKey?: string
  imageProcessingStatus?: ImageProcessingStatus
}

export interface PhotoProcessingReportsRepository {
  getReportPhotoState(caseId: string): Promise<ReportPhotoState | null>
  markPhotoReady(input: {
    caseId: string
    sourceKey: string
    processedImageKey: string
    processedAt: string
  }): Promise<boolean>
  markPhotoFailed(input: {
    caseId: string
    sourceKey: string
    errorCode: ImageProcessingErrorCode
    updatedAt: string
  }): Promise<boolean>
}

export interface PhotoProcessingDispatcher {
  dispatch(input: { caseId: string; sourceKey: string }): Promise<void>
}

function isS3NotFound(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false
  const c = error as { name?: unknown; Code?: unknown; $metadata?: { httpStatusCode?: unknown } }
  return (
    c.name === 'NotFound' ||
    c.name === 'NoSuchKey' ||
    c.Code === 'NotFound' ||
    c.Code === 'NoSuchKey' ||
    c.$metadata?.httpStatusCode === 404
  )
}

function isConditionalCheckFailed(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false
  return (error as { name?: unknown }).name === 'ConditionalCheckFailedException'
}

interface S3Bundle {
  client: S3ClientType
  GetObjectCommand: typeof GetObjectCommandType
  PutObjectCommand: typeof PutObjectCommandType
  DeleteObjectCommand: typeof DeleteObjectCommandType
}

export function createS3PhotoProcessingRepository(bucketName: string): PhotoProcessingS3Repository {
  let bundlePromise: Promise<S3Bundle> | null = null

  function getBundle(): Promise<S3Bundle> {
    if (!bundlePromise) {
      bundlePromise = (async () => {
        const { S3Client, GetObjectCommand, PutObjectCommand, DeleteObjectCommand } =
          await import('@aws-sdk/client-s3')
        return {
          client: new S3Client({}),
          GetObjectCommand,
          PutObjectCommand,
          DeleteObjectCommand,
        }
      })()
    }
    return bundlePromise
  }

  return {
    async getPendingObjectBytes(key: string): Promise<Uint8Array | null> {
      const { client, GetObjectCommand } = await getBundle()
      try {
        const res = await client.send(new GetObjectCommand({ Bucket: bucketName, Key: key }))
        if (typeof res.ContentLength === 'number' && res.ContentLength > MAX_PHOTO_BYTES) {
          throw new Error('photo_too_large')
        }
        if (!res.Body) return null
        return await res.Body.transformToByteArray()
      } catch (error) {
        if (isS3NotFound(error)) return null
        throw error
      }
    },

    async putProcessedObject(input): Promise<void> {
      const { client, PutObjectCommand } = await getBundle()
      await client.send(
        new PutObjectCommand({
          Bucket: bucketName,
          Key: input.key,
          Body: input.body,
          ContentType: input.contentType,
          CacheControl: 'private, no-store',
        }),
      )
    },

    async deletePendingObject(key: string): Promise<void> {
      const { client, DeleteObjectCommand } = await getBundle()
      await client.send(new DeleteObjectCommand({ Bucket: bucketName, Key: key }))
    },
  }
}

interface DynamoBundle {
  docClient: DynamoDBDocumentClient
  GetCommand: typeof GetCommandType
  UpdateCommand: typeof UpdateCommandType
}

export function createDynamoDbPhotoProcessingReportsRepository(
  tableName: string,
): PhotoProcessingReportsRepository {
  let bundlePromise: Promise<DynamoBundle> | null = null

  function getBundle(): Promise<DynamoBundle> {
    if (!bundlePromise) {
      bundlePromise = (async () => {
        const [{ DynamoDBClient }, { DynamoDBDocumentClient: DocClient, GetCommand, UpdateCommand }] =
          await Promise.all([
            import('@aws-sdk/client-dynamodb'),
            import('@aws-sdk/lib-dynamodb'),
          ])
        return {
          docClient: DocClient.from(new DynamoDBClient({})),
          GetCommand,
          UpdateCommand,
        }
      })()
    }
    return bundlePromise
  }

  return {
    async getReportPhotoState(caseId: string): Promise<ReportPhotoState | null> {
      const { docClient, GetCommand } = await getBundle()
      const res = await docClient.send(
        new GetCommand({
          TableName: tableName,
          Key: { caseId },
          ProjectionExpression: 'caseId, imageKey, processedImageKey, imageProcessingStatus',
        }),
      )
      return res.Item ? (res.Item as ReportPhotoState) : null
    },

    async markPhotoReady(input): Promise<boolean> {
      const { docClient, UpdateCommand } = await getBundle()
      try {
        await docClient.send(
          new UpdateCommand({
            TableName: tableName,
            Key: { caseId: input.caseId },
            UpdateExpression:
              'SET processedImageKey = :processedKey, imageProcessingStatus = :ready, imageProcessedAt = :processedAt, updatedAt = :processedAt REMOVE imageProcessingError',
            ConditionExpression:
              'attribute_exists(caseId) AND imageKey = :sourceKey AND (attribute_not_exists(imageProcessingStatus) OR imageProcessingStatus = :pending)',
            ExpressionAttributeValues: {
              ':processedKey': input.processedImageKey,
              ':ready': 'ready',
              ':pending': 'pending',
              ':sourceKey': input.sourceKey,
              ':processedAt': input.processedAt,
            },
          }),
        )
        return true
      } catch (error) {
        if (isConditionalCheckFailed(error)) return false
        throw error
      }
    },

    async markPhotoFailed(input): Promise<boolean> {
      const { docClient, UpdateCommand } = await getBundle()
      try {
        await docClient.send(
          new UpdateCommand({
            TableName: tableName,
            Key: { caseId: input.caseId },
            UpdateExpression:
              'SET imageProcessingStatus = :failed, imageProcessingError = :errorCode, updatedAt = :updatedAt REMOVE processedImageKey',
            ConditionExpression:
              'attribute_exists(caseId) AND imageKey = :sourceKey AND (attribute_not_exists(imageProcessingStatus) OR imageProcessingStatus = :pending)',
            ExpressionAttributeValues: {
              ':failed': 'failed',
              ':pending': 'pending',
              ':sourceKey': input.sourceKey,
              ':errorCode': input.errorCode,
              ':updatedAt': input.updatedAt,
            },
          }),
        )
        return true
      } catch (error) {
        if (isConditionalCheckFailed(error)) return false
        throw error
      }
    },
  }
}

interface LambdaBundle {
  client: LambdaClientType
  InvokeCommand: typeof InvokeCommandType
}

export function createLambdaPhotoProcessingDispatcher(
  functionArn: string,
): PhotoProcessingDispatcher {
  let bundlePromise: Promise<LambdaBundle> | null = null

  function getBundle(): Promise<LambdaBundle> {
    if (!bundlePromise) {
      bundlePromise = (async () => {
        const { LambdaClient, InvokeCommand } = await import('@aws-sdk/client-lambda')
        return {
          client: new LambdaClient({}),
          InvokeCommand,
        }
      })()
    }
    return bundlePromise
  }

  return {
    async dispatch(input): Promise<void> {
      const { client, InvokeCommand } = await getBundle()
      await client.send(
        new InvokeCommand({
          FunctionName: functionArn,
          InvocationType: 'Event',
          Payload: Buffer.from(JSON.stringify(input), 'utf8'),
        }),
      )
    },
  }
}
