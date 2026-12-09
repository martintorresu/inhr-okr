// Sends the OKR invite email (fixed template) and records the outcome in
// email_send_log. Server-only: import from edge functions.
import { EmailAPIError } from 'npm:@lovable.dev/email-js@0.15.0'
import { sendTemplateEmail } from './transactional-email-templates/send-email.ts'

const TEMPLATE_NAME = 'okr-invite'

export interface OkrInviteData {
  name?: string
  appUrl?: string
  email: string
  password: string
}

export type OkrInviteResult =
  | { sent: true }
  | { sent: false; reason: 'recipient_suppressed' | 'failed'; error: string }

// deno-lint-ignore no-explicit-any
type Db = { from: (table: string) => any }

// A log row never decides the send result: a failed write is only reported.
async function logSend(db: Db, row: Record<string, unknown>): Promise<void> {
  const { error } = await db.from('email_send_log').insert(row)
  if (error) {
    console.error('Failed to write email_send_log', {
      code: error.code,
      message: error.message,
    })
  }
}

export async function sendOkrInviteEmail(
  db: Db,
  to: string,
  idempotencyKey: string,
  data: OkrInviteData,
  options: { retryRateLimit?: boolean } = {},
): Promise<OkrInviteResult> {
  const base = {
    message_id: crypto.randomUUID(),
    template_name: TEMPLATE_NAME,
    recipient_email: to,
  }
  const attempt = () =>
    sendTemplateEmail(TEMPLATE_NAME, to, { templateData: data, idempotencyKey })

  try {
    let result
    try {
      result = await attempt()
    } catch (error) {
      if (
        options.retryRateLimit &&
        error instanceof EmailAPIError &&
        error.status === 429
      ) {
        const waitSeconds = error.retryAfterSeconds ?? 60
        await new Promise((r) => setTimeout(r, waitSeconds * 1000))
        result = await attempt()
      } else {
        throw error
      }
    }

    if (result.sent) {
      await logSend(db, { ...base, status: 'sent' })
      return { sent: true }
    }

    await logSend(db, { ...base, status: 'suppressed' })
    return {
      sent: false,
      reason: 'recipient_suppressed',
      error:
        'Este destinatario no recibe correos de la app (rebote, queja o baja previa).',
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    await logSend(db, {
      ...base,
      status: 'failed',
      error_message: message.slice(0, 1000),
    })
    return { sent: false, reason: 'failed', error: message }
  }
}
