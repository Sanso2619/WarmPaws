import assert from 'node:assert/strict'
import test from 'node:test'
import { createReportHandler } from '../src/functions/create-report/app.ts'
import { createSendNotificationHandler } from '../src/functions/send-notification/app.ts'
import { createShelterCasesHandler } from '../src/functions/shelter-cases/app.ts'
import type { RenderedEmail } from '../src/shared/notifications/templates.ts'
import type {
  NotificationDeliveryState,
  NotificationReportSnapshot,
  NotificationShelterRecipient,
  NotificationsStore,
} from '../src/shared/storage/notificationsRepository.ts'
import type { HttpApiEvent, RescueReportRecord, ShelterRecord } from '../src/shared/types/index.ts'

const CASE_ID = 'WP-9F4K2M7Q8A'

function makeMemoryStore() {
  const entries = new Map<
    string,
    { deliveryState: NotificationDeliveryState; attempts: number; errorCode?: string; sesMessageId?: string }
  >()

  const store: NotificationsStore = {
    async claimAttempt(input) {
      const existing = entries.get(input.eventKey)
      if (!existing) {
        entries.set(input.eventKey, { deliveryState: 'sending', attempts: 1 })
        return true
      }
      if (existing.deliveryState === 'failed' || existing.deliveryState === 'skipped_unconfigured') {
        existing.deliveryState = 'sending'
        existing.attempts += 1
        delete existing.errorCode
        return true
      }
      return false
    },
    async markSent(input) {
      const existing = entries.get(input.eventKey)!
      existing.deliveryState = 'sent'
      existing.sesMessageId = input.sesMessageId
    },
    async markSkipped(input) {
      const existing = entries.get(input.eventKey)!
      existing.deliveryState = input.deliveryState
      existing.errorCode = input.reasonCode
    },
    async markFailed(input) {
      const existing = entries.get(input.eventKey)!
      existing.deliveryState = 'failed'
      existing.errorCode = input.errorCode
    },
  }

  return { entries, store }
}

const BASE_REPORT: NotificationReportSnapshot = {
  caseId: CASE_ID,
  species: 'cat',
  neighbourhood: 'North Park',
  neighbourhoodKey: 'north park',
  urgencyLevel: 'high',
  status: 'submitted',
  createdAt: '2026-12-19T15:00:00.000Z',
  updatedAt: '2026-12-19T15:10:00.000Z',
  reporterEmail: 'reporter@example.org',
  emailUpdatesOptIn: true,
}

test('new_report notifies only verified, region-matched, opted-in shelters and deduplicates retries', async () => {
  const { entries, store } = makeMemoryStore()
  const sentEmails: Array<{ to: string; from: string; email: RenderedEmail }> = []
  const logs: Array<{ message: string; meta: Record<string, unknown> }> = []

  const shelters: NotificationShelterRecipient[] = [
    {
      shelterId: 'shelter-match',
      contactEmail: 'alerts@north.example',
      primaryRegionKey: 'north park',
      verificationStatus: 'verified',
      notificationPreferences: { emailNewReports: true },
    },
    {
      shelterId: 'shelter-pending',
      contactEmail: 'pending@north.example',
      primaryRegionKey: 'north park',
      verificationStatus: 'pending',
      notificationPreferences: { emailNewReports: true },
    },
    {
      shelterId: 'shelter-suspended',
      contactEmail: 'suspended@north.example',
      primaryRegionKey: 'north park',
      verificationStatus: 'suspended',
      notificationPreferences: { emailNewReports: true },
    },
    {
      shelterId: 'shelter-opt-out',
      contactEmail: 'optout@north.example',
      primaryRegionKey: 'north park',
      verificationStatus: 'verified',
      notificationPreferences: { emailNewReports: false },
    },
    {
      shelterId: 'shelter-other-area',
      contactEmail: 'alerts@south.example',
      primaryRegionKey: 'south lane',
      verificationStatus: 'verified',
      notificationPreferences: { emailNewReports: true },
    },
  ]

  const app = createSendNotificationHandler({
    store,
    dataReader: {
      async getReportSnapshot() {
        return BASE_REPORT
      },
      async listMatchingVerifiedShelters() {
        return shelters
      },
    },
    emailSender: {
      async sendEmail(input) {
        sentEmails.push({ to: input.to, from: input.from, email: input.email })
        return { messageId: 'ses-msg-001' }
      },
    },
    env: { SES_FROM_EMAIL: 'noreply@warmpaws.example' },
    logger: {
      info: (message, meta) => logs.push({ message, meta }),
      error: (message, meta) => logs.push({ message, meta }),
    },
  })

  const first = await app({ eventType: 'new_report', caseId: CASE_ID })
  assert.equal(first.sent, 1)
  assert.equal(first.skippedDuplicate, 0)
  assert.deepEqual(sentEmails.map((m) => m.to), ['alerts@north.example'])

  // Duplicate event must NOT send a second email.
  const second = await app({ eventType: 'new_report', caseId: CASE_ID })
  assert.equal(second.sent, 0)
  assert.equal(second.skippedDuplicate, 1)
  assert.equal(sentEmails.length, 1)
  assert.equal(entries.get(`NEW_REPORT#${CASE_ID}#SHELTER#shelter-match`)?.deliveryState, 'sent')

  // Privacy: no reporter email, message body, GPS coords, or tracking tokens in email or logs.
  const combinedEmail = `${sentEmails[0].email.textBody} ${sentEmails[0].email.htmlBody}`
  assert.equal(combinedEmail.includes('reporter@example.org'), false)
  assert.equal(combinedEmail.includes('trackingToken'), false)
  assert.equal(combinedEmail.includes('28.59'), false)
  assert.equal(JSON.stringify(logs).includes('alerts@north.example'), false)
  assert.equal(JSON.stringify(logs).includes('reporter@example.org'), false)
})

test('status_changed requires explicit reporter opt-in consent and covers lifecycle statuses', async () => {
  const { entries, store } = makeMemoryStore()
  const sentEmails: Array<{ to: string; email: RenderedEmail }> = []

  // Without opt-in -> zero email sent, even if reporterEmail is present!
  const appNoConsent = createSendNotificationHandler({
    store,
    dataReader: {
      async getReportSnapshot() {
        return { ...BASE_REPORT, emailUpdatesOptIn: false }
      },
      async listMatchingVerifiedShelters() {
        return []
      },
    },
    emailSender: {
      async sendEmail(input) {
        sentEmails.push({ to: input.to, email: input.email })
        return { messageId: 'should-not-send' }
      },
    },
    env: { SES_FROM_EMAIL: 'noreply@warmpaws.example' },
    logger: { info: () => {}, error: () => {} },
  })

  const noConsentRes = await appNoConsent({
    eventType: 'status_changed',
    caseId: CASE_ID,
    status: 'accepted',
  })
  assert.equal(noConsentRes.sent, 0)
  assert.equal(noConsentRes.skippedNoConsent, 1)
  assert.equal(sentEmails.length, 0)
  assert.equal(entries.get(`CASE_STATUS#${CASE_ID}#accepted#REPORTER`)?.deliveryState, 'skipped_no_consent')

  // With opt-in -> sends distinct notifications for en_route, rescued, closed, declined.
  const appConsent = createSendNotificationHandler({
    store,
    dataReader: {
      async getReportSnapshot() {
        return BASE_REPORT
      },
      async listMatchingVerifiedShelters() {
        return []
      },
    },
    emailSender: {
      async sendEmail(input) {
        sentEmails.push({ to: input.to, email: input.email })
        return { messageId: `msg-${sentEmails.length}` }
      },
    },
    env: { SES_FROM_EMAIL: 'noreply@warmpaws.example' },
    logger: { info: () => {}, error: () => {} },
  })

  for (const status of ['en_route', 'rescued', 'closed', 'declined'] as const) {
    const res = await appConsent({ eventType: 'status_changed', caseId: CASE_ID, status })
    assert.equal(res.sent, 1, `expected sent=1 for ${status}`)
  }
  assert.equal(sentEmails.length, 4)

  // Duplicate rescued event does not resend.
  const dup = await appConsent({ eventType: 'status_changed', caseId: CASE_ID, status: 'rescued' })
  assert.equal(dup.skippedDuplicate, 1)
  assert.equal(sentEmails.length, 4)
})

test('handles unconfigured SES gracefully and allows safe retry after transient SES failure', async () => {
  const { entries, store } = makeMemoryStore()
  let shouldFail = true
  let sendAttempts = 0
  const logs: Array<{ message: string; meta: Record<string, unknown> }> = []

  const appUnconfigured = createSendNotificationHandler({
    store,
    dataReader: {
      async getReportSnapshot() {
        return BASE_REPORT
      },
      async listMatchingVerifiedShelters() {
        return []
      },
    },
    emailSender: {
      async sendEmail() {
        sendAttempts += 1
        return { messageId: 'unexpected' }
      },
    },
    env: { SES_FROM_EMAIL: '' },
    logger: { info: () => {}, error: () => {} },
  })

  const unconfigRes = await appUnconfigured({
    eventType: 'status_changed',
    caseId: CASE_ID,
    status: 'accepted',
  })
  assert.equal(unconfigRes.sent, 0)
  assert.equal(unconfigRes.skippedUnconfigured, 1)
  assert.equal(sendAttempts, 0)
  assert.equal(
    entries.get(`CASE_STATUS#${CASE_ID}#accepted#REPORTER`)?.deliveryState,
    'skipped_unconfigured',
  )

  // Once SES is configured, transient failure marks failed without leaking email; retry succeeds.
  const appConfigured = createSendNotificationHandler({
    store,
    dataReader: {
      async getReportSnapshot() {
        return BASE_REPORT
      },
      async listMatchingVerifiedShelters() {
        return []
      },
    },
    emailSender: {
      async sendEmail() {
        sendAttempts += 1
        if (shouldFail) {
          const err = new Error('MessageRejected to reporter@example.org')
          err.name = 'MessageRejected'
          throw err
        }
        return { messageId: 'ses-ok-1' }
      },
    },
    env: { SES_FROM_EMAIL: 'noreply@warmpaws.example' },
    logger: {
      info: (message, meta) => logs.push({ message, meta }),
      error: (message, meta) => logs.push({ message, meta }),
    },
  })

  const failRes = await appConfigured({
    eventType: 'status_changed',
    caseId: CASE_ID,
    status: 'accepted',
  })
  assert.equal(failRes.failed, 1)
  assert.equal(failRes.sent, 0)
  assert.equal(entries.get(`CASE_STATUS#${CASE_ID}#accepted#REPORTER`)?.deliveryState, 'failed')
  assert.equal(JSON.stringify(logs).includes('reporter@example.org'), false)

  // Retry succeeds and marks sent.
  shouldFail = false
  const retryRes = await appConfigured({
    eventType: 'status_changed',
    caseId: CASE_ID,
    status: 'accepted',
  })
  assert.equal(retryRes.sent, 1)
  assert.equal(entries.get(`CASE_STATUS#${CASE_ID}#accepted#REPORTER`)?.deliveryState, 'sent')
  assert.equal(entries.get(`CASE_STATUS#${CASE_ID}#accepted#REPORTER`)?.attempts, 3)
})

test('notification dispatch failures never break report submission or shelter status updates', async () => {
  const createApp = createReportHandler({
    repository: { async putNewReport() {} },
    notificationDispatcher: {
      async dispatch() {
        throw new Error('lambda invoke failed')
      },
    },
    env: {},
    logger: { info: () => {}, error: () => {} },
  })

  const createEvent: HttpApiEvent = {
    version: '2.0',
    routeKey: 'POST /reports',
    rawPath: '/reports',
    rawQueryString: '',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      neighbourhood: 'North Park',
      locationLabel: 'South gate',
      coordinates: { lat: 28.59, lng: 77.21 },
      species: 'dog',
      speciesConfirmedByHuman: true,
      conditions: ['shivering'],
      notes: 'Cold dog',
      reporterEmail: 'reporter@example.org',
      emailUpdatesOptIn: true,
    }),
    requestContext: {
      accountId: '000000000000',
      apiId: 'local',
      domainName: 'example.com',
      domainPrefix: 'example',
      http: {
        method: 'POST',
        path: '/reports',
        protocol: 'HTTP/1.1',
        sourceIp: '127.0.0.1',
        userAgent: 'test',
      },
      requestId: 'req-notify-create',
      routeKey: 'POST /reports',
      stage: '$default',
      time: '19/Dec/2026:15:00:00 +0000',
      timeEpoch: 1797692400000,
    },
    isBase64Encoded: false,
  }

  const createResp = await createApp(createEvent)
  assert.equal(createResp.statusCode, 201)
  assert.equal(createResp.body.includes('reporter@example.org'), false)

  const shelter: ShelterRecord = {
    shelterId: 'shelter-a',
    ownerUserId: 'sub-a',
    organisationCode: 'WP-A',
    shelterName: 'Northside Shelter',
    verificationStatus: 'verified',
    primaryRegion: 'North Park',
    contactEmail: 'ops@north.example',
    createdAt: '2026-12-01T00:00:00.000Z',
  }
  const existingCase: RescueReportRecord = {
    caseId: CASE_ID,
    trackingTokenHash: 'a'.repeat(64),
    createdAt: '2026-12-19T15:00:00.000Z',
    updatedAt: '2026-12-19T15:00:00.000Z',
    neighbourhood: 'North Park',
    locationLabel: 'South gate',
    coordinates: { lat: 28.59, lng: 77.21 },
    species: 'dog',
    speciesConfirmedByHuman: true,
    conditions: ['shivering'],
    notes: 'Cold dog',
    urgency: { score: 40, level: 'moderate', factors: [] },
    urgencyKey: '040#2026-12-19T15:00:00.000Z',
    status: 'accepted',
    statusHistory: [{ status: 'accepted', at: '2026-12-19T15:00:00.000Z' }],
    assignedShelterId: 'shelter-a',
    assignedShelterName: 'Northside Shelter',
    internalNotes: [],
  }

  const shelterApp = createShelterCasesHandler({
    sheltersRepository: { async getShelterByOwnerUserId() { return shelter } },
    casesRepository: {
      async queryIncomingCases() { return { items: [] } },
      async queryShelterCases() { return { items: [] } },
      async getCaseById() { return existingCase },
      async decideCase() { return existingCase },
      async updateCaseStatus(input) {
        return { ...existingCase, status: input.nextStatus, updatedAt: input.updatedAt }
      },
    },
    notificationDispatcher: {
      async dispatch() {
        throw new Error('notification outage')
      },
    },
    env: {},
    logger: { info: () => {}, error: () => {} },
  })

  const statusResp = await shelterApp({
    ...createEvent,
    routeKey: 'PATCH /shelter/cases/{caseId}/status',
    rawPath: `/shelter/cases/${CASE_ID}/status`,
    pathParameters: { caseId: CASE_ID },
    body: JSON.stringify({ status: 'en_route' }),
    requestContext: {
      ...createEvent.requestContext,
      http: { ...createEvent.requestContext.http, method: 'PATCH', path: `/shelter/cases/${CASE_ID}/status` },
      authorizer: { jwt: { claims: { sub: 'sub-a', 'cognito:groups': ['verified_shelters'] } } },
    },
  })
  assert.equal(statusResp.statusCode, 200)
  assert.equal(JSON.parse(statusResp.body).status, 'en_route')
})
