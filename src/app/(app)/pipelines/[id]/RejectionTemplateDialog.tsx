'use client'

import { useState, useTransition } from 'react'
import { saveRejectionEmail } from '@/app/actions/pipelines'
import { describeError } from '@/lib/client-errors'
import { REJECTION_EMAIL_DEFAULT, REJECTION_EMAIL_FIELDS } from '@/lib/rejection-email'
import type { Pipeline } from '@/lib/types'
import styles from './board.module.css'

/** Founders and admins word the rejection email for this pipeline. */
export default function RejectionTemplateDialog({ pipeline, onSaved, onClose }: {
  pipeline: Pipeline
  onSaved: (subject: string | null, body: string | null) => void
  onClose: () => void
}) {
  const [subject, setSubject] = useState(pipeline.rejection_email_subject || REJECTION_EMAIL_DEFAULT.subject)
  const [body, setBody] = useState(pipeline.rejection_email_body || REJECTION_EMAIL_DEFAULT.body)
  const [error, setError] = useState('')
  const [saving, startSaving] = useTransition()

  function save(e: React.FormEvent) {
    e.preventDefault()
    // The default is stored as nothing, so a pipeline left on it follows later changes to it.
    const s = subject.trim() === REJECTION_EMAIL_DEFAULT.subject ? '' : subject.trim()
    const b = body.trim() === REJECTION_EMAIL_DEFAULT.body ? '' : body.trim()
    startSaving(async () => {
      try {
        await saveRejectionEmail(pipeline.id, s, b)
        onSaved(s || null, b || null)
        onClose()
      } catch (err) { setError(describeError(err).message) }
    })
  }

  return (
    <div className={styles.overlay} onMouseDown={(e) => e.target === e.currentTarget && !saving && onClose()}>
      <div className={`${styles.modal} ${styles.rejectModal}`} role="dialog" aria-modal="true" aria-label="Rejection email template">
        <div className={styles.dialogTitle}>Rejection email</div>
        <p className={styles.dialogSub}>Drafted for anyone rejecting an entry on {pipeline.name}. They can change it before sending.</p>
        <form onSubmit={save}>
          <div className={styles.field}>
            <label className={styles.label} htmlFor="tpl-subject">Subject</label>
            <input id="tpl-subject" className={styles.input} value={subject} maxLength={200} onChange={(e) => setSubject(e.target.value)} />
          </div>
          <div className={styles.field}>
            <label className={styles.label} htmlFor="tpl-body">Message</label>
            <textarea id="tpl-body" className={`${styles.input} ${styles.textarea}`} rows={13} value={body} maxLength={4000} onChange={(e) => setBody(e.target.value)} />
            <p className={styles.mailHint}>
              Filled in for you: {REJECTION_EMAIL_FIELDS.map((f) => `{${f}}`).join(', ')}. {'{reason}'} is the team&apos;s own note, so use it with care.
            </p>
          </div>
          {error && <p className={styles.errorMsg}>{error}</p>}
          <div className={styles.modalActions}>
            <button type="button" className={styles.cancelBtn} onClick={() => { setSubject(REJECTION_EMAIL_DEFAULT.subject); setBody(REJECTION_EMAIL_DEFAULT.body) }}>Use the default</button>
            <button type="button" className={styles.cancelBtn} onClick={onClose} disabled={saving}>Cancel</button>
            <button type="submit" className={styles.submitBtn} disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
          </div>
        </form>
      </div>
    </div>
  )
}
