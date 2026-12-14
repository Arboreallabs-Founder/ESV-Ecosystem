'use client'

import { change, ELECTRICITY, RENT_ADJUSTMENT, type Analysis, type ModelState } from '@/lib/finance/model'
import { Change, Donut, Tile, Warning, hrs, inr, inrShort, pct } from './ui'
import type { Update } from './ExpenseApp'
import styles from '../expense.module.css'

const ADJUSTMENTS = new Set([RENT_ADJUSTMENT, ELECTRICITY])

export default function Dashboard({ state, a, prior, update }: { state: ModelState; a: Analysis; prior: Analysis | null; update: Update }) {
  const s = state.settings
  const active = a.people.filter((p) => p.hoursType === 'Active')
  const passive = a.people.filter((p) => p.hoursType === 'Passive')
  const maxCost = Math.max(1, ...a.people.map((p) => p.cost))
  const lines = a.lines.map((l, i) => ({ ...l, i, adjustment: ADJUSTMENTS.has(l.ledger) && i >= (state.expenses[a.period.id]?.length ?? 0) }))
    .sort((x, y) => Math.abs(y.amount) - Math.abs(x.amount))
  const maxLine = Math.max(1, ...lines.map((l) => Math.abs(l.amount)))
  const loadedTotal = a.fullyLoadedActiveHour || 1

  function toggle(i: number) {
    update((st) => ({
      ...st,
      expenses: { ...st.expenses, [a.period.id]: st.expenses[a.period.id].map((l, j) => (j === i ? { ...l, include: !l.include } : l)) },
    }))
  }

  return (
    <div className={styles.stack}>
      {s.billableShareOfActiveHours < 1 && (
        <Warning>Only {pct(s.billableShareOfActiveHours)} of active hours are billable, so every rate is spread over fewer hours.</Warning>
      )}
      {a.billableActiveHours === 0 && <Warning>No billable active hours in this period, so the hourly rates show as ₹0.</Warning>}

      <div className={styles.tiles}>
        <Tile label="Fully loaded active hour" value={inr(a.fullyLoadedActiveHour)} sub="Break-even rate for every billed active hour" accent="active">
          <Change value={change(a.fullyLoadedActiveHour, prior?.fullyLoadedActiveHour)} goodWhen="lower" />
        </Tile>
        <Tile label="Own cost per active hour" value={inr(a.ownCostPerActiveHour)} sub="Active team's own share" accent="active">
          <Change value={change(a.ownCostPerActiveHour, prior?.ownCostPerActiveHour)} goodWhen="lower" />
        </Tile>
        <Tile label="Passive hour" value={inr(a.costPerPassiveHour)} sub="Support and back office" accent="passive">
          <Change value={change(a.costPerPassiveHour, prior?.costPerPassiveHour)} goodWhen="lower" />
        </Tile>
        <Tile label="Revenue per active hour" value={inr(a.revenuePerActiveHour)} sub={`${pct(a.revenueCover)} of the fully loaded cost`}>
          <Change value={change(a.revenuePerActiveHour, prior?.revenuePerActiveHour)} goodWhen="higher" />
        </Tile>
        <Tile label="Monthly burn" value={inrShort(a.monthlyBurn)} sub={`Net ${a.netProfit < 0 ? 'loss' : 'profit'} ${inrShort(Math.abs(a.netProfit))} this period`}>
          <Change value={change(a.monthlyBurn, prior?.monthlyBurn)} goodWhen="lower" />
        </Tile>
      </div>

      <div className={styles.grid2}>
        <section className={styles.card}>
          <h2 className={styles.cardTitle}>Active and passive</h2>
          <div className={styles.split}>
            {([['Active', active, a.activeTeamCost, a.ownCostPerActiveHour, a.activeHours, 'var(--color-primary)'], ['Passive', passive, a.passiveTeamCost, a.costPerPassiveHour, a.passiveHours, 'var(--color-warning)']] as const).map(([label, people, cost, rate, hours, color]) => (
              <div key={label} className={styles.splitCol}>
                <div className={styles.splitHead} style={{ color }}>{label}</div>
                <div className={styles.splitNames}>{people.map((p) => p.name.split(' ')[0]).join(', ') || 'Nobody counted'}</div>
                <dl className={styles.facts}>
                  <div><dt>Hours a week</dt><dd>{hrs(people.reduce((x, p) => x + p.hours, 0) / (a.weeks || 1))}</dd></div>
                  <div><dt>Hours this period</dt><dd>{hrs(hours)}</dd></div>
                  <div><dt>Cost carried</dt><dd>{inrShort(cost)}</dd></div>
                  <div><dt>Cost per hour</dt><dd>{inr(rate)}</dd></div>
                </dl>
              </div>
            ))}
          </div>
          <div className={styles.donutRow}>
            <Donut parts={[{ value: a.activeHours, color: 'var(--color-primary)', label: 'Active hours' }, { value: a.passiveHours, color: 'var(--color-warning)', label: 'Passive hours' }]} />
            <div className={styles.legend}>
              <span><i style={{ background: 'var(--color-primary)' }} />Active {a.totalHours ? pct(a.activeHours / a.totalHours) : '0%'} of hours</span>
              <span><i style={{ background: 'var(--color-warning)' }} />Passive {a.totalHours ? pct(a.passiveHours / a.totalHours) : '0%'}</span>
              <span className={styles.muted}>Blended hour {inr(a.blendedHour)}, for reference only</span>
            </div>
          </div>
        </section>

        <section className={styles.card}>
          <h2 className={styles.cardTitle}>What a fully loaded hour is made of</h2>
          <div className={styles.stackBar} role="img" aria-label={`Own cost ${inr(a.ownCostPerActiveHour)} plus passive carried ${inr(a.passiveCarriedPerActiveHour)}`}>
            <span style={{ width: `${(a.ownCostPerActiveHour / loadedTotal) * 100}%`, background: 'var(--color-primary)' }} />
            <span style={{ width: `${(a.passiveCarriedPerActiveHour / loadedTotal) * 100}%`, background: 'var(--color-warning)' }} />
          </div>
          <div className={styles.legend}>
            <span><i style={{ background: 'var(--color-primary)' }} />Own cost {inr(a.ownCostPerActiveHour)}</span>
            <span><i style={{ background: 'var(--color-warning)' }} />Passive carried {inr(a.passiveCarriedPerActiveHour)}</span>
            <span><b>= {inr(a.fullyLoadedActiveHour)}</b> an active hour</span>
          </div>
          <dl className={styles.facts} style={{ marginTop: '1.25rem' }}>
            <div><dt>Cost base</dt><dd>{inr(a.costBase)}</dd></div>
            <div><dt>Salary pool</dt><dd>{inr(a.salaryPool)}</dd></div>
            <div><dt>Overhead pool</dt><dd>{inr(a.overheadPool)}</dd></div>
            <div><dt>Hereafter retainer assigned</dt><dd>{inr(a.retainerPool)}</dd></div>
            <div><dt>Period</dt><dd>{a.days} days · {hrs(a.weeks)} weeks</dd></div>
            <div><dt>Revenue</dt><dd>{inr(a.revenue)}</dd></div>
          </dl>
        </section>
      </div>

      <section className={styles.card}>
        <h2 className={styles.cardTitle}>Team</h2>
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead><tr><th>Person</th><th>Hours</th><th className={styles.num}>Hours</th><th className={styles.num}>Salary</th><th className={styles.num}>Overhead</th><th className={styles.num}>Retainer</th><th className={styles.num}>Cost</th><th className={styles.num}>Per hour</th></tr></thead>
            <tbody>
              {a.people.map((p) => (
                <tr key={p.name}>
                  <td><div className={styles.strong}>{p.name}</div><div className={styles.muted}>{p.role}</div></td>
                  <td><span className={p.hoursType === 'Active' ? styles.pillActive : styles.pillPassive}>{p.hoursType}</span></td>
                  <td className={styles.num}>{hrs(p.hours)}</td>
                  <td className={styles.num}>{inr(p.salaryShare)}</td>
                  <td className={styles.num}>{inr(p.overheadShare)}</td>
                  <td className={styles.num}>{inr(p.retainerShare)}</td>
                  <td className={styles.num} style={{ background: `rgba(var(--color-primary-rgb), ${(0.06 + 0.3 * p.cost / maxCost).toFixed(3)})` }}>{inr(p.cost)}</td>
                  <td className={styles.num}>{inr(p.costPerHour)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr><td colSpan={2}>Total</td><td className={styles.num}>{hrs(a.totalHours)}</td><td colSpan={3} /><td className={styles.num}>{inr(a.people.reduce((x, p) => x + p.cost, 0))}</td><td /></tr></tfoot>
          </table>
        </div>
        <p className={styles.note}>Salary is split by CTC, the Hereafter retainer goes to retainer staff, and everything else is split by hours. People not counted are set under Settings and data.</p>
      </section>

      <section className={styles.card}>
        <h2 className={styles.cardTitle}>Expenses, {a.period.id}</h2>
        <div className={styles.bars}>
          {lines.map((l) => (
            <div key={`${l.ledger}-${l.i}`} className={`${styles.barRow} ${l.include ? '' : styles.barRowOff}`}>
              <label className={styles.barLabel}>
                <input type="checkbox" checked={l.include} disabled={l.adjustment} onChange={() => toggle(l.i)} aria-label={`Include ${l.ledger}`} />
                <span>{l.ledger}</span>
                {l.oneOff && <span className={styles.tag}>One-off</span>}
                {l.adjustment && <span className={styles.tag}>Management adjustment</span>}
              </label>
              <div className={styles.barTrack}><span style={{ width: `${(Math.abs(l.amount) / maxLine) * 100}%`, background: l.category === 'Salary' ? 'var(--color-primary)' : 'var(--color-accent)' }} /></div>
              <div className={styles.barValue}>{inr(l.amount)}</div>
            </div>
          ))}
        </div>
        <p className={styles.note}>Untick a line to leave it out of the cost base; every rate updates. Management adjustments (rent to ₹{(s.rentPerYear / 1e5).toFixed(0)} L a year, electricity) are added to the current year and set under Settings and data.</p>
      </section>
    </div>
  )
}
