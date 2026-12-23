/** The email drafted when a pipeline entry is rejected. Admins can reword it per pipeline. */

export const REJECTION_EMAIL_DEFAULT = {
  subject: 'Your submission to {organisation}',
  body: `Hi {name},

Thank you for getting in touch with {organisation}, and for the time you put into your submission for {company}.

We have gone through it carefully and will not be taking it forward at this time. This reflects our current focus and is not a judgement on your work.

If things change on your side, we would be glad to hear from you again. We wish you the very best.

Regards,
{sender}
{organisation}`,
}

export const REJECTION_EMAIL_FIELDS = ['name', 'company', 'sender', 'organisation', 'reason'] as const
export type RejectionEmailValues = Partial<Record<(typeof REJECTION_EMAIL_FIELDS)[number], string | null>>

const FALLBACKS: Record<string, string> = { name: 'there', company: 'your company', sender: '', organisation: 'our team', reason: '' }

/** Swaps {name} and the rest for their values. Anything else in braces is left as typed. */
export function fillRejectionEmail(template: string, values: RejectionEmailValues): string {
  return template.replace(/\{(\w+)\}/g, (whole, key: string) =>
    key in FALLBACKS ? (values[key as keyof RejectionEmailValues]?.trim() || FALLBACKS[key]) : whole)
}

/** Opens Gmail with the message written, from the sender's own account. They press Send. */
export function gmailDraftUrl(mail: { to: string; subject: string; body: string; from?: string | null }): string {
  const q = new URLSearchParams({ view: 'cm', fs: '1', to: mail.to, su: mail.subject, body: mail.body })
  if (mail.from) q.set('authuser', mail.from)
  return `https://mail.google.com/mail/?${q.toString()}`
}
