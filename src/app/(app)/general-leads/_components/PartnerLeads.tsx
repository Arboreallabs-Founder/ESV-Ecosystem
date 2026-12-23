'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { describeError } from '@/lib/client-errors'
import { raiseGeneralLead } from '@/app/actions/general-leads'
import { GENERAL_LEAD_PARTNER_STATUS } from '@/lib/types'
import type { GeneralLead } from '@/lib/types'
import { formatDateTimeIst } from '@/lib/format-datetime'
import { WikiButton } from '@/app/_components/WikiPanel'
import styles from '../general-leads.module.css'

/** One box and a button. We work out what the lead is, so the partner does not have to. */
export default function PartnerLeads({ leads, ready }: { leads: GeneralLead[]; ready: boolean }) {
  const router = useRouter()
  const [text, setText] = useState('')
  const [sent, setSent] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  function send(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setSent(false)
    start(async () => {
      try {
        await raiseGeneralLead(text)
        setText('')
        setSent(true)
        router.refresh()
      } catch (err) { setError(describeError(err).message) }
    })
  }

  return (
    <div>
      <header className={styles.header}>
        <div>
          <div className={styles.titleRow}>
            <h1 className={styles.pageTitle}>General Leads</h1>
            <WikiButton sectionKey="generalLeads" />
          </div>
          <p className={styles.pageSub}>Got something for us? Tell us in a line or two and we will take it from there.</p>
        </div>
      </header>

      <form className={styles.box} onSubmit={send}>
        <textarea
          className={styles.textarea} rows={4} value={text} maxLength={4000} required disabled={!ready}
          onChange={(e) => { setText(e.target.value); setSent(false) }}
          aria-label="Your lead"
          placeholder="A company, an investor, someone who needs a pitch deck, anything. Add a name and a phone number or email if you have one."
        />
        {error && <div className={styles.error} role="alert">{error}</div>}
        <div className={styles.boxFoot}>
          <span className={styles.note} role="status">
            {!ready ? 'Leads are not switched on yet.' : sent ? 'Sent. You can follow it below.' : ''}
          </span>
          <button className={styles.primaryBtn} disabled={pending || !ready || !text.trim()}>
            {pending ? 'Sending…' : 'Send lead'}
          </button>
        </div>
      </form>

      {leads.length > 0 && (
        <>
          <h2 className={styles.sectionTitle}>Your leads</h2>
          <div className={styles.list}>
            {leads.map((l) => (
              <article key={l.id} className={styles.card}>
                <div className={styles.cardHead}>
                  <span className={styles.meta}>{formatDateTimeIst(l.created_at)}</span>
                  <span className={`${styles.status} ${styles[l.status]}`}>{GENERAL_LEAD_PARTNER_STATUS[l.status]}</span>
                </div>
                <p className={styles.body}>{l.body}</p>
                {l.reply && <p className={styles.reply}><strong>Our reply:</strong> {l.reply}</p>}
              </article>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
