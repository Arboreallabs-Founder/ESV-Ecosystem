'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { describeError } from '@/lib/client-errors'
import { lockExpense, saveExpenseState } from '@/app/actions/expense'
import { analyse, currentPeriod, parseState, priorPeriod, type ModelState } from '@/lib/finance/model'
import Dashboard from './Dashboard'
import RateCardTab from './RateCardTab'
import QuoteTab from './QuoteTab'
import ProgrammeTab from './ProgrammeTab'
import PlanTab from './PlanTab'
import DataTab from './DataTab'
import styles from '../expense.module.css'

const TABS = [
  { key: 'dashboard', label: 'Cost per hour' },
  { key: 'rates', label: 'Rate card' },
  { key: 'quote', label: 'Quote a project' },
  { key: 'programme', label: 'Programme pricing' },
  { key: 'plan', label: 'Revenue planning' },
  { key: 'data', label: 'Settings and data' },
] as const
type TabKey = typeof TABS[number]['key']

export type Update = (fn: (s: ModelState) => ModelState) => void

/**
 * The unlocked module. The model is kept in the database only (never in browser storage: it holds
 * salaries), and saved a moment after each change.
 */
export default function ExpenseApp({ initial, problem, version, updatedBy }: {
  initial: ModelState | null
  problem: string | null
  version: string | null
  updatedBy: string | null
}) {
  const router = useRouter()
  const [state, setState] = useState<ModelState | null>(initial)
  const [tab, setTab] = useState<TabKey>('dashboard')
  const [saveState, setSaveState] = useState<'saved' | 'pending' | 'saving' | 'error'>('saved')
  const [saveError, setSaveError] = useState<string | null>(null)
  const [savedHere, setSavedHere] = useState(false)
  const base = useRef<string | null>(version)
  const dirty = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  // One save at a time: each sends the version the last one returned, so they never trip over each other.
  const inflight = useRef<Promise<void> | null>(null)
  async function persist(next: ModelState) {
    const previous = inflight.current
    const run = (async () => {
      if (previous) await previous
      setSaveState('saving')
      try {
        base.current = await saveExpenseState(next, base.current)
        dirty.current = false
        setSaveState('saved'); setSaveError(null); setSavedHere(true)
      } catch (e) {
        setSaveState('error'); setSaveError(describeError(e).message)
      }
    })()
    inflight.current = run
    await run
  }

  const update: Update = (fn) => {
    setState((prev) => {
      if (!prev) return prev
      const next = fn(prev)
      dirty.current = true
      setSaveState('pending')
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(() => { void persist(next) }, 1200)
      return next
    })
  }

  // Leaving with an unsaved change: the browser asks first.
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (dirty.current) { e.preventDefault() } }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [])

  async function lock() {
    if (timer.current) clearTimeout(timer.current)
    if (dirty.current && state) await persist(state)
    await lockExpense()
    router.refresh()
  }

  const computed = useMemo(() => {
    if (!state) return null
    const period = state.periods.find((p) => p.id === state.selectedPeriodId) ?? state.periods[0]
    const prior = priorPeriod(state.periods, period.id)
    const current = currentPeriod(state.periods)
    return {
      period,
      a: analyse(state, period),
      prior: prior ? analyse(state, prior) : null,
      current: current ? analyse(state, current) : null,
    }
  }, [state])

  const status = saveState === 'saved' ? 'Saved' : saveState === 'pending' ? 'Unsaved changes' : saveState === 'saving' ? 'Saving…' : 'Not saved'

  return (
    <div className={styles.page}>
      <div className={styles.header}>
        <div>
          <div className={styles.eyebrow}>Admin · Confidential</div>
          <h1 className={styles.pageTitle}>ESV Expense</h1>
          <div className={styles.pageSub}>
            What an hour costs, what to charge, and how far revenue is from break-even.
            {updatedBy && !savedHere && <> Last saved by {updatedBy}.</>}
          </div>
        </div>
        <div className={styles.headerActions}>
          {state && (
            <span className={`${styles.saveStatus} ${saveState === 'error' ? styles.saveStatusError : ''}`} aria-live="polite">{status}</span>
          )}
          {state && saveState === 'error' && (
            <button className={styles.ghostBtn} onClick={() => state && persist(state)}>Try again</button>
          )}
          <button className={styles.ghostBtn} onClick={lock}>Lock</button>
        </div>
      </div>

      {saveError && <div className={styles.error} role="alert">{saveError}</div>}
      {problem && <div className={styles.error} role="alert">The saved model couldn&apos;t be read: {problem} Import a fresh file under Settings and data.</div>}

      {!state || !computed ? (
        <ImportFirst onImport={(s) => { setState(s); void persist(s) }} />
      ) : (
        <>
          <div className={styles.toolbar}>
            <div className={styles.tabs} role="tablist">
              {TABS.map((t) => (
                <button key={t.key} role="tab" aria-selected={tab === t.key} className={`${styles.tab} ${tab === t.key ? styles.tabActive : ''}`} onClick={() => setTab(t.key)}>
                  {t.label}
                </button>
              ))}
            </div>
            {['dashboard', 'rates', 'quote', 'programme'].includes(tab) && (
              <label className={styles.periodPick}>
                Period
                <select className={styles.select} value={computed.period.id} onChange={(e) => update((s) => ({ ...s, selectedPeriodId: e.target.value }))}>
                  {state.periods.map((p) => <option key={p.id} value={p.id}>{p.id}{p.isCurrent ? ' (current)' : ''}</option>)}
                </select>
              </label>
            )}
            {tab === 'plan' && <span className={styles.periodNote}>Always the current year{computed.current ? `: ${computed.current.period.id}` : ''}</span>}
          </div>

          {tab === 'dashboard' && <Dashboard state={state} a={computed.a} prior={computed.prior} update={update} />}
          {tab === 'rates' && <RateCardTab state={state} a={computed.a} update={update} />}
          {tab === 'quote' && <QuoteTab state={state} a={computed.a} update={update} />}
          {tab === 'programme' && <ProgrammeTab state={state} a={computed.a} update={update} />}
          {tab === 'plan' && <PlanTab state={state} current={computed.current} update={update} />}
          {tab === 'data' && <DataTab state={state} update={update} onReplace={(s) => { setState(s); void persist(s) }} />}
        </>
      )}
    </div>
  )
}

/** No model yet: it comes from a file kept outside the app's code, because the code is public. */
function ImportFirst({ onImport }: { onImport: (s: ModelState) => void }) {
  const [error, setError] = useState<string | null>(null)
  return (
    <div className={styles.card}>
      <h2 className={styles.cardTitle}>Import the model</h2>
      <p className={styles.cardText}>
        The model&apos;s figures (salaries, the P&amp;L, the pipeline) aren&apos;t stored in the app&apos;s code. Import them once from the
        data file, <b>ESV_Expense_Model_Data.json</b>, in the ESV Expense folder. After that they&apos;re kept here, behind this password.
      </p>
      <label className={styles.primaryBtn} style={{ display: 'inline-block' }}>
        Choose the file
        <input type="file" accept="application/json,.json" hidden onChange={async (e) => {
          const f = e.target.files?.[0]; e.target.value = ''
          if (!f) return
          try { onImport(parseState(JSON.parse(await f.text()))); setError(null) }
          catch (err) { setError(err instanceof SyntaxError ? 'That file is not valid JSON.' : (err as Error).message) }
        }} />
      </label>
      {error && <p className={styles.error} role="alert">{error}</p>}
    </div>
  )
}
