'use client'

import { rateCard, type Analysis, type ModelState } from '@/lib/finance/model'
import { NumInput, Warning, inr } from './ui'
import type { Update } from './ExpenseApp'
import styles from '../expense.module.css'

export default function RateCardTab({ state, a, update }: { state: ModelState; a: Analysis; update: Update }) {
  const s = state.settings
  const rows = rateCard(a, s)
  const max = Math.max(1, ...rows.map((r) => r.pricePerHour))
  return (
    <div className={styles.stack}>
      <section className={styles.card}>
        <div className={styles.cardHead}>
          <h2 className={styles.cardTitle}>Rate card, {a.period.id}</h2>
          <label className={styles.inline}>Target margin
            <NumInput label="Target margin" percent value={s.targetMargin} width="6rem" onChange={(v) => update((st) => ({ ...st, settings: { ...st.settings, targetMargin: v ?? 0 } }))} />
          </label>
        </div>
        {s.targetMargin >= 0.95 && <Warning>A margin of 95% or more makes prices meaningless.</Warning>}
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead><tr><th>Hour type</th><th className={styles.num}>Cost an hour</th><th className={styles.num}>Price an hour</th><th className={styles.num}>Price a week ({s.hoursPerWeek} h)</th><th className={styles.num}>Price a month</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key} className={r.key === 'blended' ? styles.rowMuted : ''}>
                  <td className={styles.strong}>{r.label}</td>
                  <td className={styles.num}>{inr(r.cost)}</td>
                  <td className={`${styles.num} ${styles.strong}`}>{inr(r.pricePerHour)}</td>
                  <td className={styles.num}>{inr(r.pricePerWeek)}</td>
                  <td className={styles.num}>{inr(r.pricePerMonth)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className={styles.note}>
          Margin is on the price, not a markup: price = cost ÷ (1 − margin). Charge the fully loaded rate when only active hours are tracked;
          charge own cost plus passive hours when the work takes visible support time. Prices are before GST.
        </p>
      </section>

      <section className={styles.card}>
        <h2 className={styles.cardTitle}>Cost and price an hour</h2>
        <div className={styles.bars}>
          {rows.map((r) => (
            <div key={r.key} className={styles.pairRow}>
              <div className={styles.barLabel}>{r.label}</div>
              <div className={styles.pair}>
                <div className={styles.barTrack}><span style={{ width: `${(r.cost / max) * 100}%`, background: r.key === 'passive' ? 'var(--color-warning)' : 'var(--color-primary)', opacity: 0.55 }} /></div>
                <div className={styles.barTrack}><span style={{ width: `${(r.pricePerHour / max) * 100}%`, background: r.key === 'passive' ? 'var(--color-warning)' : 'var(--color-primary)' }} /></div>
              </div>
              <div className={styles.barValue}>{inr(r.cost)} → {inr(r.pricePerHour)}</div>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}
