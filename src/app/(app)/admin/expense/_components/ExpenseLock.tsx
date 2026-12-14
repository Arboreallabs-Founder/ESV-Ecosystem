'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { describeError } from '@/lib/client-errors'
import { setExpensePassword, unlockExpense } from '@/app/actions/expense'
import styles from '../expense.module.css'

/** The module password: set it the first time, enter it after. */
export default function ExpenseLock({ mode }: { mode: 'set' | 'enter' | 'unavailable' }) {
  const router = useRouter()
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    if (mode === 'set') {
      if (password.length < 10) return setError('The password must be at least 10 characters.')
      if (password !== confirm) return setError('The two passwords do not match.')
    }
    setBusy(true)
    try {
      if (mode === 'set') await setExpensePassword(null, password)
      else await unlockExpense(password)
      setPassword(''); setConfirm('')
      router.refresh()
    } catch (err) {
      setError(describeError(err).message)
      setBusy(false)
    }
  }

  return (
    <div className={styles.lockWrap}>
      <form className={styles.lockCard} onSubmit={submit}>
        <div className={styles.lockIcon} aria-hidden="true">
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.6"><rect x="4.5" y="10.5" width="15" height="10" rx="2" /><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" /></svg>
        </div>
        <h1 className={styles.lockTitle}>ESV Expense</h1>
        {mode === 'unavailable' ? (
          <p className={styles.lockSub}>This module isn&apos;t set up yet. Its database migration (20261214000000) needs to be run first.</p>
        ) : (
          <>
            <p className={styles.lockSub}>
              {mode === 'set'
                ? 'Cost, pricing and revenue planning, with salaries. Set the password that founders and admins will use to open it. It needs at least 10 characters. Share it only with them.'
                : 'Cost, pricing and revenue planning. Enter the module password. It stays open for 2 hours.'}
            </p>
            <label className={styles.lockLabel}>
              {mode === 'set' ? 'New password' : 'Password'}
              <input className={styles.input} type="password" autoComplete={mode === 'set' ? 'new-password' : 'current-password'}
                     value={password} onChange={(e) => setPassword(e.target.value)} autoFocus required />
            </label>
            {mode === 'set' && (
              <label className={styles.lockLabel}>
                Confirm password
                <input className={styles.input} type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required />
              </label>
            )}
            {error && <p className={styles.error} role="alert">{error}</p>}
            <button className={styles.primaryBtn} type="submit" disabled={busy || !password}>
              {busy ? 'Checking…' : mode === 'set' ? 'Set password and open' : 'Unlock'}
            </button>
          </>
        )}
      </form>
    </div>
  )
}
