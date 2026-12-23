'use client'

import { useState, useTransition } from 'react'
import { alertError } from '@/lib/client-errors'
import { getOrCreateMyReferralLink } from '@/app/actions/partner-companies'
import { WikiButton } from '@/app/_components/WikiPanel'
import styles from './portal.module.css'

export default function PortalClient({ linked, formReady, initialToken }: {
  /** Whether this login is tied to a partner record. */
  linked: boolean
  formReady: boolean
  initialToken: string | null
}) {
  const [token, setToken] = useState(initialToken)
  const [copied, setCopied] = useState(false)
  const [pending, start] = useTransition()
  const url = token ? `${typeof window !== 'undefined' ? window.location.origin : ''}/f/${token}` : ''

  async function copy() {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch { /* clipboard blocked: the link is on screen either way */ }
  }

  return (
    <>
      <div className={styles.header}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <h1 className={styles.title}>My Links</h1>
            <WikiButton sectionKey="portal" />
          </div>
          <p className={styles.sub}>Send your link to a founder. They fill in the form, and it comes to us credited to you.</p>
        </div>
      </div>

      {!linked ? (
        <div className={styles.setupNotice}>
          <strong>Account not fully set up.</strong>
          <br />
          Your partner account hasn&apos;t been linked yet. Contact an admin to complete your setup.
        </div>
      ) : (
        <div className={styles.linkCard}>
          <div className={styles.linkCardTitle}>Your referral link</div>
          {token ? (
            <div className={styles.linkCardRow}>
              <code className={styles.linkUrl} suppressHydrationWarning>{url}</code>
              <button className={styles.generateBtn} onClick={copy}>{copied ? 'Copied' : 'Copy link'}</button>
              <a className={styles.linkOpenBtn} href={url} target="_blank" rel="noopener noreferrer" suppressHydrationWarning>Open ↗</a>
            </div>
          ) : formReady ? (
            <button
              className={styles.generateBtn} disabled={pending}
              onClick={() => start(async () => {
                try { setToken((await getOrCreateMyReferralLink()).token) } catch (err) { alertError(err) }
              })}
            >
              {pending ? 'Creating…' : 'Get my link'}
            </button>
          ) : (
            <p className={styles.sub}>The partner form is not published yet. Ask Earlyseed Ventures to switch it on.</p>
          )}
        </div>
      )}
    </>
  )
}
