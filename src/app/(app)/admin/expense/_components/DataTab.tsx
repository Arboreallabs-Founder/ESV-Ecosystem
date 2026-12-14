'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { describeError } from '@/lib/client-errors'
import { setExpensePassword } from '@/app/actions/expense'
import { parseState, periodDays, type ExpenseLine, type ModelState, type Person, type RevenueLine, type Settings } from '@/lib/finance/model'
import { NumInput, inr } from './ui'
import type { Update } from './ExpenseApp'
import styles from '../expense.module.css'

const SETTINGS: Array<{ key: keyof Settings; label: string; percent?: boolean; hint: string }> = [
  { key: 'hoursPerWeek', label: 'Hours a week', hint: 'For everyone without their own hours.' },
  { key: 'billableShareOfActiveHours', label: 'Billable share of active hours', percent: true, hint: '100% bills every active hour; 60 to 80% is more realistic.' },
  { key: 'targetMargin', label: 'Target margin', percent: true, hint: 'On the price, not a markup.' },
  { key: 'gstRate', label: 'GST', percent: true, hint: 'Added on top of fees.' },
  { key: 'hereafterRetainerPerMonth', label: 'Hereafter retainer a month (₹)', hint: 'One retainer covering every retainer person.' },
  { key: 'rentPerYear', label: 'Rent a year (₹)', hint: 'Replaces booked rent in the current year.' },
  { key: 'electricityPerYear', label: 'Electricity a year (₹)', hint: 'ESV’s share; not in the Tally P&L.' },
]

export default function DataTab({ state, update, onReplace }: { state: ModelState; update: Update; onReplace: (s: ModelState) => void }) {
  const [periodId, setPeriodId] = useState(state.selectedPeriodId)
  const [importError, setImportError] = useState<string | null>(null)
  const [newPeriod, setNewPeriod] = useState({ id: '', start: '', end: '' })
  const lines = state.expenses[periodId] ?? []
  const rev = state.revenue[periodId] ?? []

  const setLines = (fn: (l: ExpenseLine[]) => ExpenseLine[]) => update((st) => ({ ...st, expenses: { ...st.expenses, [periodId]: fn(st.expenses[periodId] ?? []) } }))
  const setRev = (fn: (l: RevenueLine[]) => RevenueLine[]) => update((st) => ({ ...st, revenue: { ...st.revenue, [periodId]: fn(st.revenue[periodId] ?? []) } }))
  const setPerson = (i: number, patch: Partial<Person>) => update((st) => ({ ...st, team: st.team.map((p, j) => (j === i ? { ...p, ...patch } : p)) }))

  function exportJson() {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `ESV_Expense_Model_Data ${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className={styles.stack}>
      <section className={styles.card}>
        <h2 className={styles.cardTitle}>Settings</h2>
        <div className={styles.fieldGrid}>
          {SETTINGS.map((f) => (
            <label key={f.key} className={styles.field}>{f.label}
              <NumInput label={f.label} percent={f.percent} min={0} value={state.settings[f.key]} onChange={(v) => update((st) => ({ ...st, settings: { ...st.settings, [f.key]: v ?? 0 } }))} />
              <span className={styles.hint}>{f.hint}</span>
            </label>
          ))}
        </div>
      </section>

      <section className={styles.card}>
        <h2 className={styles.cardTitle}>Periods</h2>
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead><tr><th>Period</th><th>Start</th><th>End</th><th className={styles.num}>Days</th><th>Current year</th><th /></tr></thead>
            <tbody>
              {state.periods.map((p, i) => (
                <tr key={p.id}>
                  <td className={styles.strong}>{p.id}</td>
                  <td><input className={styles.cellInput} type="date" value={p.start} aria-label={`${p.id} start`} onChange={(e) => update((st) => ({ ...st, periods: st.periods.map((x, j) => (j === i ? { ...x, start: e.target.value } : x)) }))} /></td>
                  <td><input className={styles.cellInput} type="date" value={p.end} aria-label={`${p.id} end`} onChange={(e) => update((st) => ({ ...st, periods: st.periods.map((x, j) => (j === i ? { ...x, end: e.target.value } : x)) }))} /></td>
                  <td className={styles.num}>{periodDays(p)}</td>
                  <td><input type="radio" name="current-period" checked={p.isCurrent} aria-label={`${p.id} is the current year`} onChange={() => update((st) => ({ ...st, periods: st.periods.map((x) => ({ ...x, isCurrent: x.id === p.id })) }))} /></td>
                  <td>{state.periods.length > 1 && (
                    <button className={styles.linkBtnDanger} onClick={() => {
                      if (!window.confirm(`Remove ${p.id} and its expense and revenue lines?`)) return
                      update((st) => {
                        const periods = st.periods.filter((x) => x.id !== p.id)
                        const { [p.id]: _e, ...expenses } = st.expenses
                        const { [p.id]: _r, ...revenue } = st.revenue
                        return { ...st, periods, expenses, revenue, selectedPeriodId: st.selectedPeriodId === p.id ? periods[0].id : st.selectedPeriodId }
                      })
                      if (periodId === p.id) setPeriodId(state.periods.find((x) => x.id !== p.id)!.id)
                    }}>Remove</button>
                  )}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className={styles.addRow}>
          <input className={styles.input} placeholder="Name, e.g. FY27-28" value={newPeriod.id} onChange={(e) => setNewPeriod({ ...newPeriod, id: e.target.value })} aria-label="New period name" />
          <input className={styles.input} type="date" value={newPeriod.start} onChange={(e) => setNewPeriod({ ...newPeriod, start: e.target.value })} aria-label="New period start" />
          <input className={styles.input} type="date" value={newPeriod.end} onChange={(e) => setNewPeriod({ ...newPeriod, end: e.target.value })} aria-label="New period end" />
          <button className={styles.ghostBtn} disabled={!newPeriod.id.trim() || !newPeriod.start || !newPeriod.end || state.periods.some((p) => p.id === newPeriod.id.trim())}
                  onClick={() => { const id = newPeriod.id.trim(); update((st) => ({ ...st, periods: [...st.periods, { id, start: newPeriod.start, end: newPeriod.end, isCurrent: false }], expenses: { ...st.expenses, [id]: [] }, revenue: { ...st.revenue, [id]: [] } })); setNewPeriod({ id: '', start: '', end: '' }) }}>
            Add period
          </button>
        </div>
      </section>

      <section className={styles.card}>
        <div className={styles.cardHead}>
          <h2 className={styles.cardTitle}>Expense and revenue lines</h2>
          <label className={styles.inline}>Period
            <select className={styles.select} value={periodId} onChange={(e) => setPeriodId(e.target.value)}>
              {state.periods.map((p) => <option key={p.id} value={p.id}>{p.id}</option>)}
            </select>
          </label>
        </div>
        <h3 className={styles.subTitle}>Expenses <span className={styles.muted}>(all lines {inr(lines.reduce((s, l) => s + l.amount, 0), 2)})</span></h3>
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead><tr><th>Ledger (as in Tally)</th><th>Category</th><th>Amount (₹)</th><th>One-off</th><th>Included</th><th /></tr></thead>
            <tbody>
              {lines.map((l, i) => (
                <tr key={i}>
                  <td><input className={styles.cellInput} value={l.ledger} aria-label="Ledger" onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, ledger: e.target.value } : x)))} /></td>
                  <td><select className={styles.select} value={l.category} aria-label="Category" onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, category: e.target.value as ExpenseLine['category'] } : x)))}><option>Salary</option><option>Overhead</option></select></td>
                  <td><NumInput label="Amount" value={l.amount} onChange={(v) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, amount: v ?? 0 } : x)))} /></td>
                  <td><input type="checkbox" checked={l.oneOff} aria-label="One-off" onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, oneOff: e.target.checked } : x)))} /></td>
                  <td><input type="checkbox" checked={l.include} aria-label="Included" onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, include: e.target.checked } : x)))} /></td>
                  <td><button className={styles.linkBtnDanger} onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}>Remove</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <button className={styles.ghostBtn} onClick={() => setLines((ls) => [...ls, { ledger: 'New expense', category: 'Overhead', amount: 0, oneOff: false, include: true }])}>Add an expense line</button>

        <h3 className={styles.subTitle}>Revenue <span className={styles.muted}>(total {inr(rev.reduce((s, l) => s + l.amount, 0), 2)})</span></h3>
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead><tr><th>Ledger (as in Tally)</th><th>Type</th><th>Amount (₹)</th><th>Owner</th><th /></tr></thead>
            <tbody>
              {rev.map((l, i) => (
                <tr key={i}>
                  <td><input className={styles.cellInput} value={l.ledger} aria-label="Ledger" onChange={(e) => setRev((ls) => ls.map((x, j) => (j === i ? { ...x, ledger: e.target.value } : x)))} /></td>
                  <td><select className={styles.select} value={l.type} aria-label="Type" onChange={(e) => setRev((ls) => ls.map((x, j) => (j === i ? { ...x, type: e.target.value as RevenueLine['type'] } : x)))}><option>Direct</option><option>Indirect</option></select></td>
                  <td><NumInput label="Amount" value={l.amount} onChange={(v) => setRev((ls) => ls.map((x, j) => (j === i ? { ...x, amount: v ?? 0 } : x)))} /></td>
                  <td>
                    <select className={styles.select} value={l.owner ?? ''} aria-label={`Owner of ${l.ledger}`} onChange={(e) => setRev((ls) => ls.map((x, j) => (j === i ? { ...x, owner: e.target.value || null } : x)))}>
                      <option value="">No owner</option>
                      {state.team.map((t) => <option key={t.name} value={t.name}>{t.name}</option>)}
                      {l.owner && !state.team.some((t) => t.name === l.owner) && <option value={l.owner}>{l.owner} (not on the team)</option>}
                    </select>
                  </td>
                  <td><button className={styles.linkBtnDanger} onClick={() => setRev((ls) => ls.filter((_, j) => j !== i))}>Remove</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <button className={styles.ghostBtn} onClick={() => setRev((ls) => [...ls, { ledger: 'New revenue', type: 'Direct', amount: 0 }])}>Add a revenue line</button>
      </section>

      <section className={styles.card}>
        <div className={styles.cardHead}>
          <h2 className={styles.cardTitle}>Team</h2>
          <button className={styles.ghostBtn} onClick={() => update((st) => ({ ...st, team: [...st.team, { name: 'New person', role: '', hoursType: 'Active', engagement: 'payroll', annualCTC: null, weeklyHours: null, include: true }] }))}>Add a person</button>
        </div>
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead><tr><th>Name</th><th>Role</th><th>Hours</th><th>Engagement</th><th>Annual CTC (₹)</th><th>Hours a week</th><th>Counted</th><th /></tr></thead>
            <tbody>
              {state.team.map((p, i) => (
                <tr key={i}>
                  <td><input className={styles.cellInput} value={p.name} aria-label="Name" onChange={(e) => setPerson(i, { name: e.target.value })} /></td>
                  <td><input className={styles.cellInput} value={p.role} aria-label="Role" onChange={(e) => setPerson(i, { role: e.target.value })} /></td>
                  <td><select className={styles.select} value={p.hoursType} aria-label="Hours type" onChange={(e) => setPerson(i, { hoursType: e.target.value as Person['hoursType'] })}><option>Active</option><option>Passive</option></select></td>
                  <td><select className={styles.select} value={p.engagement} aria-label="Engagement" onChange={(e) => setPerson(i, { engagement: e.target.value as Person['engagement'] })}>
                    <option value="payroll">ESV payroll</option><option value="retainer">Hereafter retainer</option><option value="none">Not counted</option>
                  </select></td>
                  <td><NumInput label="Annual CTC" min={0} nullable value={p.annualCTC} disabled={p.engagement !== 'payroll'} onChange={(v) => setPerson(i, { annualCTC: v })} /></td>
                  <td><NumInput label="Hours a week" min={0} nullable value={p.weeklyHours} width="5.5rem" onChange={(v) => setPerson(i, { weeklyHours: v })} /></td>
                  <td><input type="checkbox" checked={p.include} aria-label="Counted" onChange={(e) => setPerson(i, { include: e.target.checked })} /></td>
                  <td><button className={styles.linkBtnDanger} onClick={() => update((st) => ({ ...st, team: st.team.filter((_, j) => j !== i) }))}>Remove</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className={styles.note}>An empty &ldquo;Hours a week&rdquo; uses the default ({state.settings.hoursPerWeek}). A payroll person with no CTC gets the average for the salary split.</p>
      </section>

      <div className={styles.grid2}>
        <section className={styles.card}>
          <h2 className={styles.cardTitle}>Import and export</h2>
          <p className={styles.cardText}>The whole model as one JSON file. Keep exported files somewhere private: they hold every salary.</p>
          <div className={styles.actions}>
            <button className={styles.ghostBtn} onClick={exportJson}>Export JSON</button>
            <label className={styles.ghostBtn}>
              Import JSON
              <input type="file" accept="application/json,.json" hidden onChange={async (e) => {
                const f = e.target.files?.[0]; e.target.value = ''
                if (!f) return
                try {
                  const next = parseState(JSON.parse(await f.text()))
                  if (!window.confirm('Replace the whole model with this file? Everyone using ESV Expense will see it.')) return
                  onReplace(next); setImportError(null)
                } catch (err) { setImportError(err instanceof SyntaxError ? 'That file is not valid JSON.' : (err as Error).message) }
              }} />
            </label>
          </div>
          {importError && <p className={styles.error} role="alert">{importError}</p>}
        </section>
        <ChangePassword />
      </div>
    </div>
  )
}

function ChangePassword() {
  const router = useRouter()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  return (
    <form className={styles.card} onSubmit={async (e) => {
      e.preventDefault()
      if (next.length < 10) return setMsg({ ok: false, text: 'The new password must be at least 10 characters.' })
      setBusy(true); setMsg(null)
      try {
        await setExpensePassword(current, next)
        setCurrent(''); setNext('')
        setMsg({ ok: true, text: 'Password changed. Everyone else will need the new one.' })
        router.refresh()
      } catch (err) { setMsg({ ok: false, text: describeError(err).message }) }
      finally { setBusy(false) }
    }}>
      <h2 className={styles.cardTitle}>Change the password</h2>
      <p className={styles.cardText}>Ends every open session, so founders and admins will need the new password.</p>
      <div className={styles.fieldGrid}>
        <label className={styles.field}>Current password<input className={styles.input} type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required /></label>
        <label className={styles.field}>New password<input className={styles.input} type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} required /></label>
      </div>
      {msg && <p className={msg.ok ? styles.success : styles.error} role={msg.ok ? 'status' : 'alert'}>{msg.text}</p>}
      <button className={styles.primaryBtn} type="submit" disabled={busy || !current || !next}>{busy ? 'Changing…' : 'Change password'}</button>
    </form>
  )
}
