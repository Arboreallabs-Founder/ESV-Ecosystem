'use client'

import { useState } from 'react'
import { plan, type Analysis, type Deal, type ModelState } from '@/lib/finance/model'
import { NumInput, Tile, Warning, inr, inrShort, pct } from './ui'
import type { Update } from './ExpenseApp'
import styles from '../expense.module.css'

const BLANK: Deal = { deal: 'New deal', type: 'Fundraise', raiseSize: 0, raisedSoFar: 0, successFee: 0, transactionFee: 0, flatFee: null, probability: 1, owner: null }

export default function PlanTab({ state, current, update }: { state: ModelState; current: Analysis | null; update: Update }) {
  const [weighted, setWeighted] = useState(false)
  if (!current) {
    return <Warning>No period is marked as the current year. Mark one under Settings and data.</Warning>
  }
  const p = plan(current, state.settings, state.pipeline, state.revenue[current.period.id] ?? [])
  const pipeline = weighted ? p.pipelineWeighted : p.pipelineToCome
  const gap = weighted ? p.shortfallWeighted : p.shortfall
  const scale = Math.max(p.annualBreakEven, p.earnedSoFar + pipeline, 1)
  // Anyone on the team can own a deal; a name no longer on the team stays selectable until changed.
  const people = state.team.map((t) => t.name)
  const setDeal = (i: number, patch: Partial<Deal>) => update((st) => ({ ...st, pipeline: st.pipeline.map((d, j) => (j === i ? { ...d, ...patch } : d)) }))

  return (
    <div className={styles.stack}>
      <div className={styles.tiles}>
        <Tile label="Annual break-even" value={inrShort(p.annualBreakEven)} sub={`The cost run-rate for ${current.period.id}`} />
        <Tile label="Monthly break-even" value={inrShort(p.monthlyBreakEven)} />
        <Tile label="Earned so far" value={inrShort(p.earnedSoFar)} sub={`${pct(p.earnedSoFar / (p.annualBreakEven || 1))} of break-even`} />
        <Tile label="Still needed" value={inrShort(p.stillNeeded)} sub="By the end of the financial year" />
        <Tile label="Needed per month left" value={inrShort(p.neededPerMonthLeft)} sub={`${p.monthsLeft.toFixed(2)} months left`} />
      </div>

      <section className={styles.card}>
        <div className={styles.cardHead}>
          <h2 className={styles.cardTitle}>Earned, pipeline and gap</h2>
          <div className={styles.segment} role="radiogroup" aria-label="Pipeline view">
            <button role="radio" aria-checked={!weighted} className={!weighted ? styles.segmentOn : ''} onClick={() => setWeighted(false)}>Unweighted</button>
            <button role="radio" aria-checked={weighted} className={weighted ? styles.segmentOn : ''} onClick={() => setWeighted(true)}>Weighted by probability</button>
          </div>
        </div>
        <div className={styles.planBar}>
          <div className={styles.planTrack} role="img" aria-label={`Earned ${inr(p.earnedSoFar)}, pipeline ${inr(pipeline)}, ${gap >= 0 ? `gap ${inr(gap)}` : `surplus ${inr(-gap)}`}, break-even ${inr(p.annualBreakEven)}`}>
            <span style={{ width: `${(p.earnedSoFar / scale) * 100}%`, background: 'var(--color-primary)' }} />
            <span style={{ width: `${(pipeline / scale) * 100}%`, background: 'var(--color-primary-light)' }} />
            {gap > 0 && <span className={styles.gapSeg} style={{ width: `${(gap / scale) * 100}%` }} />}
          </div>
          <div className={`${styles.planMarker} ${p.annualBreakEven / scale > 0.85 ? styles.planMarkerEnd : ''}`} style={{ left: `${(p.annualBreakEven / scale) * 100}%` }}><span>Break-even</span></div>
        </div>
        <div className={styles.legend}>
          <span><i style={{ background: 'var(--color-primary)' }} />Earned {inr(p.earnedSoFar)}</span>
          <span><i style={{ background: 'var(--color-primary-light)' }} />Pipeline to come {inr(pipeline)}</span>
          {gap > 0 ? <span><i className={styles.gapSwatch} />Gap {inr(gap)}</span> : <span className={styles.pos}>Surplus {inr(-gap)}</span>}
        </div>
        <dl className={styles.facts} style={{ marginTop: '1rem' }}>
          <div><dt>Earned plus pipeline, as a share of break-even</dt><dd>{pct((p.earnedSoFar + pipeline) / (p.annualBreakEven || 1), 1)}</dd></div>
          <div><dt>{gap > 0 ? 'Billed active hours to close the gap' : 'Billed hours needed'}</dt><dd>{gap > 0 ? Math.round(weighted ? Math.max(0, gap) / ((current.fullyLoadedActiveHour / (1 - state.settings.targetMargin)) || 1) : p.billedHoursToCloseGap).toLocaleString('en-IN') : 'None'}</dd></div>
        </dl>
        {p.concentrated.map((d) => (
          <Warning key={d.deal}>{d.deal} is {pct(d.concentration)} of the pipeline. If it slips, most of the plan slips with it.</Warning>
        ))}
      </section>

      <section className={styles.card}>
        <div className={styles.cardHead}>
          <h2 className={styles.cardTitle}>Pipeline</h2>
          <button className={styles.ghostBtn} onClick={() => update((st) => ({ ...st, pipeline: [...st.pipeline, { ...BLANK }] }))}>Add a deal</button>
        </div>
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead><tr><th>Deal</th><th>Owner</th><th>Type</th><th>Raise (₹)</th><th>Raised so far (₹)</th><th>Success fee</th><th>Transaction fee</th><th>Flat fee (₹)</th><th>Probability</th><th className={styles.num}>Fee to come</th><th className={styles.num}>Weighted</th><th /></tr></thead>
            <tbody>
              {state.pipeline.map((d, i) => {
                const r = p.deals[i]
                const fundraise = d.type === 'Fundraise'
                return (
                  <tr key={i}>
                    <td><input className={styles.cellInput} value={d.deal} aria-label="Deal" onChange={(e) => setDeal(i, { deal: e.target.value })} /></td>
                    <td>
                      <select className={styles.select} value={d.owner ?? ''} aria-label={`Owner of ${d.deal}`} onChange={(e) => setDeal(i, { owner: e.target.value || null })}>
                        <option value="">No owner</option>
                        {people.map((n) => <option key={n} value={n}>{n}</option>)}
                        {d.owner && !people.includes(d.owner) && <option value={d.owner}>{d.owner} (not on the team)</option>}
                      </select>
                    </td>
                    <td>
                      <select className={styles.select} value={d.type} aria-label="Type" onChange={(e) => setDeal(i, e.target.value === 'Fundraise'
                        ? { type: 'Fundraise', flatFee: null, raiseSize: d.raiseSize ?? 0, raisedSoFar: d.raisedSoFar ?? 0, successFee: d.successFee ?? 0, transactionFee: d.transactionFee ?? 0 }
                        : { type: 'Engagement', flatFee: d.flatFee ?? 0, raiseSize: null, raisedSoFar: null, successFee: null, transactionFee: null })}>
                        <option>Fundraise</option><option>Engagement</option>
                      </select>
                    </td>
                    <td><NumInput label="Raise" min={0} value={d.raiseSize} nullable disabled={!fundraise} onChange={(v) => setDeal(i, { raiseSize: v })} /></td>
                    <td><NumInput label="Raised so far" min={0} value={d.raisedSoFar} nullable disabled={!fundraise} onChange={(v) => setDeal(i, { raisedSoFar: v })} /></td>
                    <td><NumInput label="Success fee" percent value={d.successFee} nullable disabled={!fundraise} width="5.5rem" onChange={(v) => setDeal(i, { successFee: v })} /></td>
                    <td><NumInput label="Transaction fee" percent value={d.transactionFee} nullable disabled={!fundraise} width="5.5rem" onChange={(v) => setDeal(i, { transactionFee: v })} /></td>
                    <td><NumInput label="Flat fee" min={0} value={d.flatFee} nullable disabled={fundraise} onChange={(v) => setDeal(i, { flatFee: v })} /></td>
                    <td><NumInput label="Probability" percent value={d.probability} width="5.5rem" onChange={(v) => setDeal(i, { probability: Math.min(1, Math.max(0, v ?? 0)) })} /></td>
                    <td className={styles.num}>{inr(r.feeToCome)}{r.feeEarned > 0 && <div className={styles.muted}>{inr(r.feeEarned)} earned</div>}</td>
                    <td className={styles.num}>{inr(r.weighted)}</td>
                    <td><button className={styles.linkBtnDanger} onClick={() => update((st) => ({ ...st, pipeline: st.pipeline.filter((_, j) => j !== i) }))}>Remove</button></td>
                  </tr>
                )
              })}
            </tbody>
            <tfoot><tr><td colSpan={9}>Total</td><td className={styles.num}>{inr(p.pipelineToCome)}</td><td className={styles.num}>{inr(p.pipelineWeighted)}</td><td /></tr></tfoot>
          </table>
        </div>
        {p.deals.filter((d) => d.noFee).map((d) => <Warning key={d.deal}>{d.deal} has no fee yet.</Warning>)}
        {p.byOwner.length > 0 && (
          <>
            <h3 className={styles.subTitle}>By owner, {current.period.id}</h3>
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead><tr><th>Owner</th><th className={styles.num}>Earned</th><th className={styles.num}>Deals</th><th className={styles.num}>Fee to come</th><th className={styles.num}>Weighted</th><th className={styles.num}>Earned plus to come</th><th className={styles.num}>Share of pipeline</th></tr></thead>
                <tbody>
                  {p.byOwner.map((o) => (
                    <tr key={o.owner ?? '-'}>
                      <td className={o.owner ? styles.strong : styles.muted}>{o.owner ?? 'No owner'}</td>
                      <td className={styles.num}>{inr(o.earned)}</td>
                      <td className={styles.num}>{o.deals}</td>
                      <td className={styles.num}>{inr(o.feeToCome)}</td>
                      <td className={styles.num}>{inr(o.weighted)}</td>
                      <td className={`${styles.num} ${styles.strong}`}>{inr(o.earned + o.feeToCome)}</td>
                      <td className={styles.num}>{pct(o.feeToCome / (p.pipelineToCome || 1))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className={styles.note}>Earned is the current year&apos;s revenue lines, by the owner set on each under Settings and data.</p>
          </>
        )}
        <p className={styles.note}>
          Fees are before GST. The fee on the part of a raise already done is assumed to be in revenue earned so far, so it isn&apos;t counted twice.
        </p>
      </section>
    </div>
  )
}
