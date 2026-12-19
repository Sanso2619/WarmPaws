import type { ReportStatus, Species, UrgencyLevel } from '../types/index.ts'

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

export type NotificationEventPayload =
  | { eventType: 'new_report'; caseId: string }
  | {
      eventType: 'status_changed'
      caseId: string
      status: Extract<ReportStatus, 'accepted' | 'en_route' | 'rescued' | 'closed' | 'declined'>
    }

export interface RenderedEmail {
  subject: string
  textBody: string
  htmlBody: string
}

export function isValidEmailAddress(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const trimmed = value.trim()
  return trimmed.length > 0 && trimmed.length <= 160 && EMAIL_PATTERN.test(trimmed)
}

export function normalizeRegionKey(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ')
}

export function buildShelterNewReportEventKey(caseId: string, shelterId: string): string {
  return `NEW_REPORT#${caseId}#SHELTER#${shelterId}`
}

export function buildReporterStatusEventKey(caseId: string, status: ReportStatus): string {
  return `CASE_STATUS#${caseId}#${status}#REPORTER`
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

const SPECIES_LABEL: Record<Species, string> = {
  dog: 'Dog',
  cat: 'Cat / kitten',
  cow: 'Cattle / livestock',
  bird: 'Bird',
  wildlife: 'Wildlife',
  other: 'Animal',
}

const URGENCY_LABEL: Record<UrgencyLevel, string> = {
  critical: 'Critical',
  high: 'High',
  moderate: 'Moderate',
  low: 'Low',
}

const STATUS_HEADLINE: Record<
  Extract<ReportStatus, 'accepted' | 'en_route' | 'rescued' | 'closed' | 'declined'>,
  { subject: string; headline: string; summary: string }
> = {
  accepted: {
    subject: 'Accepted by a shelter',
    headline: 'A verified shelter has accepted your rescue report.',
    summary: 'The shelter team is reviewing next steps and will share further updates as rescue progresses.',
  },
  en_route: {
    subject: 'Rescue team on the way',
    headline: 'A rescue team is now on the way.',
    summary: 'If you are safely nearby and able to observe from a distance, please avoid startling the animal.',
  },
  rescued: {
    subject: 'Animal rescued',
    headline: 'The animal has been rescued.',
    summary: 'Thank you for taking the time to report an animal in need during winter weather.',
  },
  closed: {
    subject: 'Case closed',
    headline: 'This rescue case has been closed.',
    summary: 'You can review the public timeline anytime using your saved case ID and tracking token.',
  },
  declined: {
    subject: 'Shelter update on your report',
    headline: 'A shelter could not take on this report.',
    summary: 'You can continue checking the public case status using your saved case ID and tracking token.',
  },
}

function wrapHtmlEmail(title: string, bodyHtml: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title></head>
<body style="margin:0;padding:24px;background-color:#f6f2e9;color:#1a1e1d;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;line-height:1.6;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;margin:0 auto;background-color:#ffffff;border:1px solid #e2ddd2;">
    <tr>
      <td style="padding:20px 28px;background-color:#1f3b32;color:#f6f2e9;font-size:18px;font-weight:600;letter-spacing:0.01em;">
        WarmPaws
      </td>
    </tr>
    <tr>
      <td style="padding:28px;">
        ${bodyHtml}
        <hr style="border:none;border-top:1px solid #e2ddd2;margin:24px 0 16px;">
        <p style="margin:0;font-size:12px;color:#55605c;">
          WarmPaws — Community-powered winter animal rescue and protection. For privacy, exact GPS coordinates, internal notes, and tracking tokens are never included in email notifications.
        </p>
      </td>
    </tr>
  </table>
</body>
</html>`
}

/**
 * Renders a privacy-safe shelter notification email for a new matching rescue report.
 * Never includes exact GPS coordinates, locationLabel, reporter contact, notes, or tracking tokens.
 */
export function renderNewReportShelterEmail(input: {
  caseId: string
  species: Species
  neighbourhood: string
  urgencyLevel: UrgencyLevel
  createdAt: string
}): RenderedEmail {
  const species = SPECIES_LABEL[input.species] ?? 'Animal'
  const urgency = URGENCY_LABEL[input.urgencyLevel] ?? 'Moderate'
  const subject = `[WarmPaws] New ${urgency.toLowerCase()}-urgency report (${input.caseId})`

  const textBody = [
    `New winter animal rescue report in ${input.neighbourhood}`,
    '',
    `Case ID: ${input.caseId}`,
    `Animal: ${species}`,
    `Urgency: ${urgency}`,
    `Area: ${input.neighbourhood}`,
    `Submitted: ${input.createdAt}`,
    '',
    'Sign in to the WarmPaws Shelter Portal to review full authorised case details and accept or decline the request.',
    '',
    'For privacy, exact location, reporter contact details, and notes are omitted from email alerts.',
  ].join('\n')

  const htmlBody = wrapHtmlEmail(
    subject,
    `<h1 style="margin:0 0 12px;font-size:20px;color:#1f3b32;">New rescue report in ${escapeHtml(input.neighbourhood)}</h1>
     <p style="margin:0 0 16px;font-size:15px;">A new report matching your shelter's region and notification preferences is awaiting review.</p>
     <table role="presentation" cellspacing="0" cellpadding="6" style="width:100%;background:#f6f2e9;font-size:14px;margin-bottom:20px;">
       <tr><td style="font-weight:600;width:120px;">Case ID</td><td>${escapeHtml(input.caseId)}</td></tr>
       <tr><td style="font-weight:600;">Animal</td><td>${escapeHtml(species)}</td></tr>
       <tr><td style="font-weight:600;">Urgency</td><td style="color:#c44f1e;font-weight:600;">${escapeHtml(urgency)}</td></tr>
       <tr><td style="font-weight:600;">Area</td><td>${escapeHtml(input.neighbourhood)}</td></tr>
       <tr><td style="font-weight:600;">Submitted</td><td>${escapeHtml(input.createdAt)}</td></tr>
     </table>
     <p style="margin:0;font-size:14px;">Sign in to the WarmPaws Shelter Portal to view authorised details and respond.</p>`,
  )

  return { subject, textBody, htmlBody }
}

/**
 * Renders a privacy-safe reporter status update email (sent ONLY with explicit opt-in consent).
 * Never includes exact GPS coordinates, internal notes, responder details, or tracking tokens.
 */
export function renderReporterStatusEmail(input: {
  caseId: string
  species: Species
  neighbourhood: string
  status: Extract<ReportStatus, 'accepted' | 'en_route' | 'rescued' | 'closed' | 'declined'>
  updatedAt: string
}): RenderedEmail {
  const copy = STATUS_HEADLINE[input.status]
  const species = SPECIES_LABEL[input.species] ?? 'Animal'
  const subject = `[WarmPaws] ${copy.subject} (${input.caseId})`

  const textBody = [
    copy.headline,
    '',
    `Case ID: ${input.caseId}`,
    `Animal: ${species}`,
    `Area: ${input.neighbourhood}`,
    `Updated: ${input.updatedAt}`,
    '',
    copy.summary,
    '',
    'For your security, your tracking token is never emailed. Use the token you saved when submitting your report to check full public status updates.',
  ].join('\n')

  const htmlBody = wrapHtmlEmail(
    subject,
    `<h1 style="margin:0 0 12px;font-size:20px;color:#1f3b32;">${escapeHtml(copy.headline)}</h1>
     <p style="margin:0 0 16px;font-size:15px;">${escapeHtml(copy.summary)}</p>
     <table role="presentation" cellspacing="0" cellpadding="6" style="width:100%;background:#f6f2e9;font-size:14px;margin-bottom:20px;">
       <tr><td style="font-weight:600;width:120px;">Case ID</td><td>${escapeHtml(input.caseId)}</td></tr>
       <tr><td style="font-weight:600;">Animal</td><td>${escapeHtml(species)}</td></tr>
       <tr><td style="font-weight:600;">Area</td><td>${escapeHtml(input.neighbourhood)}</td></tr>
       <tr><td style="font-weight:600;">Updated</td><td>${escapeHtml(input.updatedAt)}</td></tr>
     </table>
     <p style="margin:0;font-size:13px;color:#55605c;">You received this update because you opted into email notifications for this report.</p>`,
  )

  return { subject, textBody, htmlBody }
}
