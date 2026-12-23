'use client'

import { useState } from 'react'
import { REJECTION_EMAIL_DEFAULT, fillRejectionEmail, gmailDraftUrl } from '@/lib/rejection-email'
import type { Pipeline, PipelineEntry } from '@/lib/types'
import styles from './board.module.css'

/** Rejecting an entry: the reason we keep, and the email the applicant gets. `emailOnly` is the
    same draft for an entry already rejected. */
export default function RejectDialog({ entry, pipeline, sender, senderEmail, organisation, emailOnly = false, onReject, onClose }: {
  entry: PipelineEntry
  pipeline: Pipeline
  sender: string
  senderEmail: string | null
  organisation: string
  emailOnly?: boolean
  onReject: (reason: string) => void
  onClose: () => void
}) {
  const to = entry.submitter_email?.trim() ?? ''
  const subjectTemplate = pipeline.rejection_email_subject || REJECTION_EMAIL_DEFAULT.subject
  const bodyTemplate = pipeline.rejection_email_body || REJECTION_EMAIL_DEFAULT.body
  const [reason, setReason] = useState(entry.rejection_reason ?? '')
  const fill = (template: string, why: string) =>
    fillRejectionEmail(template, { name: entry.submitter_name, company: entry.title, sender, organisation, reason: why })
  // Follows the template (and the reason, if it uses one) until someone types in it.
  const [subject, setSubject] = useState<string | null>(null)
  const [body, setBody] = useState<string | null>(null)
  const mail = { subject: subject ?? fill(subjectTemplate, reason), body: body ?? fill(bodyTemplate, reason) }

  function finish(withEmail: boolean) {
    // Opened first, inside the click: a browser blocks a tab opened after waiting for the server.
    if (withEmail) window.open(gmailDraftUrl({ to, from: senderEmail, ...mail }), '_blank', 'noopener')
    if (!emailOnly) onReject(reason)
    onClose()
  }

  return (
    <div className={`${styles.overlay} ${styles.overlayTop}`} onMouseDown={(e) => e.target === e.currentTarget && onClose()}
         onKeyDown={(e) => { if (e.key === 'Escape') onClose() }}>
      <div className={`${styles.modal} ${styles.rejectModal}`} role="dialog" aria-modal="true" aria-label={emailOnly ? 'Rejection email' : 'Reject'}>
        <div className={styles.dialogTitle}>{emailOnly ? 'Rejection email' : `Reject ${entry.title || 'this entry'}`}</div>
        {!emailOnly && (
          <div className={styles.field}>
            <label className={styles.label} htmlFor="reject-reason">Reason, for the team only</label>
            <textarea id="reject-reason" className={`${styles.input} ${styles.textarea}`} rows={2} value={reason} autoFocus
                      onChange={(e) => setReason(e.target.value)} placeholder="e.g. Too early, outside our focus" />
          </div>
        )}
        {to ? (
          <div className={styles.mailBox}>
            <div className={styles.mailTo}>Email to <strong>{to}</strong></div>
            <input className={styles.input} value={mail.subject} onChange={(e) => setSubject(e.target.value)} aria-label="Email subject" />
            <textarea className={`${styles.input} ${styles.textarea}`} rows={11} value={mail.body} onChange={(e) => setBody(e.target.value)} aria-label="Email message" />
            <p className={styles.mailHint}>Opens in your Gmail, ready to go. Nothing is sent until you press Send there.</p>
          </div>
        ) : (
          <p className={styles.dialogSub}>There is no email address on this entry, so there is nobody to write to.</p>
        )}
        <div className={styles.modalActions}>
          <button type="button" className={styles.cancelBtn} onClick={onClose}>Cancel</button>
          {!emailOnly && (
            <button type="button" className={to ? styles.cancelBtn : styles.rejectConfirmBtn} onClick={() => finish(false)}>{to ? 'Reject, no email' : 'Reject'}</button>
          )}
          {to && (
            <button type="button" className={emailOnly ? styles.submitBtn : styles.rejectConfirmBtn} onClick={() => finish(true)}>
              {emailOnly ? 'Open email' : 'Reject and open email'}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
