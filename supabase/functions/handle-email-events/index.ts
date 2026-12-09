import { createEmailWebhookHandler } from 'npm:@lovable.dev/email-js@0.15.0'
import { createClient } from 'npm:@supabase/supabase-js@2'

type Reason = 'bounce' | 'complaint' | 'unsubscribe'

const LOG_STATUS: Record<Reason, 'bounced' | 'complained' | 'suppressed'> = {
  bounce: 'bounced',
  complaint: 'complained',
  unsubscribe: 'suppressed',
}

const LOG_MESSAGE: Record<Reason, string> = {
  bounce: 'Permanent bounce — email address is invalid or rejected',
  complaint: 'Spam complaint — recipient marked email as spam',
  unsubscribe: 'Recipient unsubscribed',
}

// Keeps the app's own record of bounces, complaints and unsubscribes.
// This is a convenience view only: Lovable enforces suppression at send time.
// Both writes tolerate redeliveries (upsert + append-only log).
async function recordSuppression(
  eventId: string,
  recipient: string,
  messageId: string | null | undefined,
  reason: Reason,
): Promise<void> {
  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  )
  const email = recipient.toLowerCase()

  const { error: suppressError } = await supabase
    .from('suppressed_emails')
    .upsert({ email, reason, metadata: null }, { onConflict: 'email' })

  if (suppressError) {
    console.error('Failed to upsert suppressed email', {
      event_id: eventId,
      code: suppressError.code,
      message: suppressError.message,
    })
    throw new Error('Failed to write suppression')
  }

  const { error: logError } = await supabase.from('email_send_log').insert({
    message_id: messageId ?? null,
    template_name: 'system',
    recipient_email: email,
    status: LOG_STATUS[reason],
    error_message: LOG_MESSAGE[reason],
    metadata: null,
  })

  if (logError) {
    console.error('Failed to insert email_send_log', {
      event_id: eventId,
      code: logError.code,
      message: logError.message,
    })
    throw new Error('Failed to write email log')
  }
}

const handler = createEmailWebhookHandler({
  apiKey: Deno.env.get('LOVABLE_API_KEY')!,
  on: {
    'email.bounced': async (event) => {
      await recordSuppression(event.event_id, event.data.recipient, event.data.message_id, 'bounce')
    },
    'email.complaint': async (event) => {
      await recordSuppression(event.event_id, event.data.recipient, event.data.message_id, 'complaint')
    },
    'email.unsubscribed': async (event) => {
      await recordSuppression(event.event_id, event.data.recipient, event.data.message_id, 'unsubscribe')
    },
  },
})

Deno.serve((req) => handler(req))
