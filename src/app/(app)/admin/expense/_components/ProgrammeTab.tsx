'use client'

import { programme, type Analysis, type ModelState, type Programme, type Scenario } from '@/lib/finance/model'
import { NumInput, Warning, hrs, inr, pct } from './ui'
import type { Update } from './ExpenseApp'
import styles from '../expense.module.css'

export default function ProgrammeTab({ state, a, update }: { state: ModelState; a: Analysis; update: Update }) {
  const p = state.programme
  const results = programme(a, state.settings, p)
  const setP = (patch: Partial<Programme>) => update((st) => ({ ...st, programme: { ...st.programme, ...patch } }))
  const setSc = (i: number, patch: Partial<Scenario>) => update((st) => ({
    ...st, programme: { ...st.programme, scenarios: st.programme.scenarios.map((sc, j) => (j === i ? { ...sc, ...patch } : sc)) },
  }))
  const cohort = p.associatesTeaching * p.studentsPerAssociate

  return (
    <div className={styles.stack}>
      <section className={styles.card}>
        <h2 className={styles.cardTitle}>Set-up</h2>
        <div className={styles.fieldGrid}>
          <label className={styles.field}>Programme<input className={styles.input} value={p.name} onChange={(e) => setP({ name: e.target.value })} /></label>
          <label className={styles.field}>Weeks<NumInput label="Weeks" min={0} value={p.weeks} onChange={(v) => setP({ weeks: v ?? 0 })} /></label>
          <label className={styles.field}>Teaching days a week<NumInput label="Teaching days a week" min={0} value={p.teachingDaysPerWeek} onChange={(v) => setP({ teachingDaysPerWeek: v ?? 0 })} /></label>
          <label className={styles.field}>Holidays<NumInput label="Holidays" min={0} value={p.holidays} onChange={(v) => setP({ holidays: v ?? 0 })} /></label>
          <label className={styles.field}>Associates teaching<NumInput label="Associates teaching" min={0} value={p.associatesTeaching} onChange={(v) => setP({ associatesTeaching: v ?? 0 })} /></label>
          <label className={styles.field}>Planned price per student (₹)<NumInput label="Planned price per student" min={0} value={p.plannedPricePerStudent} onChange={(v) => setP({ plannedPricePerStudent: v ?? 0 })} /></label>
        </div>
        <label className={styles.slider}>
          <span>Students per associate: <b>{p.studentsPerAssociate}</b> (cohort of {cohort})</span>
          <input type="range" min={0} max={12} step={1} value={p.studentsPerAssociate} onChange={(e) => setP({ studentsPerAssociate: Number(e.target.value) })} />
        </label>
        {cohort === 0 && <Warning>The cohort is 0, so there is no revenue and no price per student.</Warning>}
        <p className={styles.note}>Priced with active + passive hours: associates at own cost ({inr(a.ownCostPerActiveHour)} an hour), the coordinator at the passive rate ({inr(a.costPerPassiveHour)}), using {a.period.id} costs.</p>
      </section>

      <section className={styles.card}>
        <h2 className={styles.cardTitle}>Scenarios</h2>
        <div className={styles.tableWrap}>
          <table className={`${styles.table} ${styles.scenarioTable}`}>
            <thead><tr><th />{p.scenarios.map((sc, i) => (
              <th key={i}><input className={styles.cellInput} value={sc.name} aria-label="Scenario name" onChange={(e) => setSc(i, { name: e.target.value })} /></th>
            ))}</tr></thead>
            <tbody>
              <tr><td>Teaching hours a day</td>{p.scenarios.map((sc, i) => <td key={i}><NumInput label={`${sc.name} teaching hours`} min={0} value={sc.teachingHoursPerDay} onChange={(v) => setSc(i, { teachingHoursPerDay: v ?? 0 })} /></td>)}</tr>
              <tr><td>Prep per teaching hour</td>{p.scenarios.map((sc, i) => <td key={i}><NumInput label={`${sc.name} prep`} min={0} value={sc.prepPerTeachingHour} onChange={(v) => setSc(i, { prepPerTeachingHour: v ?? 0 })} /></td>)}</tr>
              <tr><td>Coordinator hours a day</td>{p.scenarios.map((sc, i) => <td key={i}><NumInput label={`${sc.name} coordinator`} min={0} value={sc.coordinatorHoursPerDay} onChange={(v) => setSc(i, { coordinatorHoursPerDay: v ?? 0 })} /></td>)}</tr>
              <tr><td>Direct costs (₹)</td>{p.scenarios.map((sc, i) => <td key={i}><NumInput label={`${sc.name} direct costs`} min={0} value={sc.directCosts} onChange={(v) => setSc(i, { directCosts: v ?? 0 })} /></td>)}</tr>
              <tr><td>Target margin</td>{p.scenarios.map((sc, i) => <td key={i}><NumInput label={`${sc.name} margin`} percent value={sc.margin} onChange={(v) => setSc(i, { margin: v ?? 0 })} /></td>)}</tr>
              <tr className={styles.sectionRow}><td colSpan={p.scenarios.length + 1}>Results</td></tr>
              <tr><td>Active hours (associates)</td>{results.map((r, i) => <td key={i} className={styles.num}>{hrs(r.activeHours)}</td>)}</tr>
              <tr><td>Passive hours (coordinator)</td>{results.map((r, i) => <td key={i} className={styles.num}>{hrs(r.passiveHours)}</td>)}</tr>
              <tr><td>Labour cost</td>{results.map((r, i) => <td key={i} className={styles.num}>{inr(r.labourCost)}</td>)}</tr>
              <tr><td>Revenue ({cohort} × {inr(p.plannedPricePerStudent)})</td>{results.map((r, i) => <td key={i} className={styles.num}>{inr(r.revenue)}</td>)}</tr>
              <tr className={styles.strong}><td>Profit or loss</td>{results.map((r, i) => <td key={i} className={`${styles.num} ${r.profit < 0 ? styles.neg : styles.pos}`}>{inr(r.profit)}</td>)}</tr>
              <tr><td>Margin on price</td>{results.map((r, i) => <td key={i} className={`${styles.num} ${r.marginOnPrice < 0 ? styles.neg : ''}`}>{pct(r.marginOnPrice, 1)}</td>)}</tr>
              <tr><td>Break-even price per student</td>{results.map((r, i) => <td key={i} className={styles.num}>{inr(r.breakEvenPricePerStudent)}</td>)}</tr>
              <tr><td>Price per student at target</td>{results.map((r, i) => <td key={i} className={styles.num}>{inr(r.pricePerStudentAtTarget)}</td>)}</tr>
              <tr><td>Most associate hours a day, at target</td>{results.map((r, i) => <td key={i} className={styles.num}>{r.maxActiveHoursPerDayAtTarget.toFixed(2)}</td>)}</tr>
              <tr><td>Most associate hours a day, at break-even</td>{results.map((r, i) => <td key={i} className={styles.num}>{r.maxActiveHoursPerDayAtBreakEven.toFixed(2)}</td>)}</tr>
              <tr><td>Share of each associate&apos;s week</td>{results.map((r, i) => <td key={i} className={styles.num}>{pct(r.shareOfAssociateWeek, 1)}</td>)}</tr>
            </tbody>
          </table>
        </div>
        <p className={styles.note}>
          &ldquo;Most associate hours a day&rdquo; is the teaching plus prep time a day the planned price can pay for. Prep and coordinator hours are
          planning assumptions until measured.
        </p>
      </section>
    </div>
  )
}
