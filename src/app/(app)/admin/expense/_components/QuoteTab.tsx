'use client'

import { useState } from 'react'
import { quote, type Analysis, type ModelState, type QuoteInputs } from '@/lib/finance/model'
import { NumInput, Warning, inr, pct } from './ui'
import type { Update } from './ExpenseApp'
import styles from '../expense.module.css'

export default function QuoteTab({ state, a, update }: { state: ModelState; a: Analysis; update: Update }) {
  const s = state.settings
  const [name, setName] = useState('')
  const [q, setQ] = useState<QuoteInputs>({ method: 'activeOnly', activeHours: 0, passiveHours: 0, expenses: 0, margin: s.targetMargin, addGST: true })
  const [copied, setCopied] = useState(false)
  const r = quote(a, s, q)
  const set = (patch: Partial<QuoteInputs>) => setQ((x) => ({ ...x, ...patch }))

  const summary = [
    `${name.trim() || 'Project'}: quote (${a.period.id} rates)`,
    `${q.method === 'activeOnly' ? 'Active hours at the fully loaded rate' : 'Active hours at own cost, plus passive hours'}`,
    `Active hours: ${q.activeHours} at ${inr(r.activeRate)}${q.method === 'activeOnly' ? '' : `; passive hours: ${q.passiveHours} at ${inr(r.passiveRate)}`}`,
    `Labour cost: ${inr(r.labourCost)}`,
    `Margin (${pct(q.margin)} of price): ${inr(r.marginAmount)}`,
    `Expenses at cost: ${inr(q.expenses)}`,
    `Price before GST: ${inr(r.priceBeforeGST)}`,
    q.addGST ? `GST at ${pct(s.gstRate)}: ${inr(r.gst)}` : 'No GST added',
    `Total to invoice: ${inr(r.totalToInvoice)}`,
    q.activeHours > 0 ? `Effective price per active hour: ${inr(r.effectivePricePerActiveHour)}` : '',
  ].filter(Boolean).join('\n')

  return (
    <div className={styles.stack}>
      <div className={styles.grid2}>
        <section className={styles.card}>
          <h2 className={styles.cardTitle}>The work</h2>
          <label className={styles.field}>Project name
            <input className={styles.input} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Fundraise advisory, Q1" />
          </label>
          <div className={styles.segment} role="radiogroup" aria-label="Pricing method">
            <button role="radio" aria-checked={q.method === 'activeOnly'} className={q.method === 'activeOnly' ? styles.segmentOn : ''} onClick={() => set({ method: 'activeOnly' })}>Active hours only</button>
            <button role="radio" aria-checked={q.method === 'activePlusPassive'} className={q.method === 'activePlusPassive' ? styles.segmentOn : ''} onClick={() => set({ method: 'activePlusPassive' })}>Active + passive hours</button>
          </div>
          <p className={styles.note}>
            {q.method === 'activeOnly'
              ? `Active hours at the fully loaded rate (${inr(a.fullyLoadedActiveHour)}), which already carries support cost.`
              : `Active hours at own cost (${inr(a.ownCostPerActiveHour)}) and passive hours at ${inr(a.costPerPassiveHour)}. Support cost is only recovered on the passive hours you log.`}
          </p>
          <div className={styles.fieldGrid}>
            <label className={styles.field}>Active hours<NumInput label="Active hours" min={0} value={q.activeHours} onChange={(v) => set({ activeHours: v ?? 0 })} /></label>
            <label className={styles.field}>Passive hours<NumInput label="Passive hours" min={0} value={q.passiveHours} disabled={q.method === 'activeOnly'} onChange={(v) => set({ passiveHours: v ?? 0 })} /></label>
            <label className={styles.field}>Expenses, passed through at cost (₹)<NumInput label="Expenses" min={0} value={q.expenses} onChange={(v) => set({ expenses: v ?? 0 })} /></label>
            <label className={styles.field}>Margin<NumInput label="Margin" percent value={q.margin} onChange={(v) => set({ margin: v ?? 0 })} /></label>
          </div>
          <label className={styles.check}><input type="checkbox" checked={q.addGST} onChange={(e) => set({ addGST: e.target.checked })} /> Add GST at {pct(s.gstRate)}</label>
          {q.margin >= 0.95 && <Warning>A margin of 95% or more makes the price meaningless.</Warning>}
        </section>

        <section className={styles.card}>
          <h2 className={styles.cardTitle}>The quote</h2>
          <dl className={styles.receipt}>
            <div><dt>Labour cost</dt><dd>{inr(r.labourCost)}</dd></div>
            <div><dt>Margin ({pct(q.margin)} of price)</dt><dd>{inr(r.marginAmount)}</dd></div>
            <div><dt>Expenses at cost</dt><dd>{inr(q.expenses)}</dd></div>
            <div className={styles.receiptTotal}><dt>Price before GST</dt><dd>{inr(r.priceBeforeGST)}</dd></div>
            <div><dt>GST</dt><dd>{inr(r.gst)}</dd></div>
            <div className={styles.receiptGrand}><dt>Total to invoice</dt><dd>{inr(r.totalToInvoice)}</dd></div>
            <div><dt>Effective price per active hour</dt><dd>{q.activeHours > 0 ? inr(r.effectivePricePerActiveHour) : 'No active hours'}</dd></div>
          </dl>
          <div className={styles.actions}>
            <button className={styles.ghostBtn} onClick={async () => { try { await navigator.clipboard.writeText(summary); setCopied(true); setTimeout(() => setCopied(false), 1600) } catch { /* clipboard blocked */ } }}>
              {copied ? 'Copied' : 'Copy quote summary'}
            </button>
            <button className={styles.primaryBtn} disabled={q.activeHours + q.passiveHours === 0} onClick={() => update((st) => ({
              ...st,
              quotes: [{ id: crypto.randomUUID(), name: name.trim() || 'Untitled project', createdAt: new Date().toISOString(), periodId: a.period.id, inputs: q, result: r }, ...st.quotes],
            }))}>Save to projects</button>
          </div>
        </section>
      </div>

      <section className={styles.card}>
        <h2 className={styles.cardTitle}>Saved projects</h2>
        {state.quotes.length === 0 ? <p className={styles.muted}>Nothing saved yet.</p> : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead><tr><th>Project</th><th>Saved</th><th>Method</th><th className={styles.num}>Hours</th><th className={styles.num}>Price before GST</th><th className={styles.num}>Total to invoice</th><th /></tr></thead>
              <tbody>
                {state.quotes.map((sq) => (
                  <tr key={sq.id}>
                    <td className={styles.strong}>{sq.name}</td>
                    <td className={styles.muted}>{new Date(sq.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })} · {sq.periodId} rates</td>
                    <td>{sq.inputs.method === 'activeOnly' ? 'Active only' : 'Active + passive'}</td>
                    <td className={styles.num}>{sq.inputs.activeHours}{sq.inputs.method === 'activeOnly' ? '' : ` + ${sq.inputs.passiveHours}`}</td>
                    <td className={styles.num}>{inr(sq.result.priceBeforeGST)}</td>
                    <td className={styles.num}>{inr(sq.result.totalToInvoice)}</td>
                    <td className={styles.num}>
                      <button className={styles.linkBtn} onClick={() => { setName(sq.name); setQ(sq.inputs) }}>Open</button>{' '}
                      <button className={styles.linkBtnDanger} onClick={() => update((st) => ({ ...st, quotes: st.quotes.filter((x) => x.id !== sq.id) }))}>Remove</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}
