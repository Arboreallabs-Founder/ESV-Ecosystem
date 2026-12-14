import { describe, expect, it } from 'vitest'
import { analyse, change, managementAdjustments, parseState, periodDays, plan, priceAt, programme, quote, rateCard, type ModelState } from '@/lib/finance/model'

/*
 * The ESV Expense engine, on made-up figures. The real ones (salaries, the P&L) are never in this
 * public repository; the spec's own test cases (§4) are checked against them locally, outside it.
 * Round numbers here so every expected value can be worked out by hand.
 */
const state: ModelState = parseState({
  settings: { hoursPerWeek: 50, billableShareOfActiveHours: 1, targetMargin: 0.4, gstRate: 0.18, hereafterRetainerPerMonth: 10000, rentPerYear: 365000, electricityPerYear: 36500 },
  periods: [
    { id: 'Now', start: '2026-04-01', end: '2026-05-05', isCurrent: true },   // 35 days, 5 weeks
    { id: 'Before', start: '2025-04-01', end: '2025-05-05', isCurrent: false },
  ],
  expenses: {
    Now: [
      { ledger: 'Salary', category: 'Salary', amount: 450000, oneOff: false, include: true },
      { ledger: 'Rent', category: 'Overhead', amount: 30000, oneOff: false, include: true },
      { ledger: 'Legal', category: 'Overhead', amount: 99999, oneOff: true, include: false },
    ],
    Before: [{ ledger: 'Salary', category: 'Salary', amount: 400000, oneOff: false, include: true }],
  },
  revenue: { Now: [{ ledger: 'Fees', type: 'Direct', amount: 100000, owner: 'A2' }, { ledger: 'Interest', type: 'Indirect', amount: 5000 }], Before: [] },
  team: [
    { name: 'A1', role: '', hoursType: 'Active', engagement: 'payroll', annualCTC: 200, weeklyHours: null, include: true },
    { name: 'A2', role: '', hoursType: 'Active', engagement: 'payroll', annualCTC: null, weeklyHours: null, include: true },   // blank: gets the average
    { name: 'P1', role: '', hoursType: 'Passive', engagement: 'payroll', annualCTC: 100, weeklyHours: null, include: true },
    { name: 'R1', role: '', hoursType: 'Passive', engagement: 'retainer', annualCTC: null, weeklyHours: 40, include: true },
    { name: 'R2', role: '', hoursType: 'Passive', engagement: 'retainer', annualCTC: null, weeklyHours: null, include: false },
    { name: 'X', role: '', hoursType: 'Active', engagement: 'none', annualCTC: 999, weeklyHours: null, include: true },
  ],
  pipeline: [
    { deal: 'Big', type: 'Fundraise', raiseSize: 1000000, raisedSoFar: 400000, successFee: 0.05, transactionFee: 0.05, flatFee: null, probability: 0.5, owner: 'A1' },
    { deal: 'Small', type: 'Engagement', raiseSize: null, raisedSoFar: null, successFee: null, transactionFee: null, flatFee: 20000, probability: 1 },
  ],
  programme: { name: 'P', weeks: 2, teachingDaysPerWeek: 5, holidays: 0, associatesTeaching: 2, studentsPerAssociate: 1, plannedPricePerStudent: 50000,
    scenarios: [{ name: 'S', teachingHoursPerDay: 1, prepPerTeachingHour: 1, coordinatorHoursPerDay: 1, directCosts: 1000, margin: 0.5 }] },
})
const now = state.periods[0], before = state.periods[1]
const a = analyse(state, now)

describe('period and cost base', () => {
  it('counts days inclusively', () => {
    expect(periodDays(now)).toBe(35)
    expect(a.weeks).toBe(5)
  })
  it('adds rent up to the annual figure and electricity, to the current year only', () => {
    const [rent, elec] = managementAdjustments(now, state.expenses.Now, state.settings)
    expect(rent.amount).toBeCloseTo(35000 - 30000)
    expect(elec.amount).toBeCloseTo(3500)
    expect(a.costBase).toBeCloseTo(450000 + 30000 + 5000 + 3500)   // Legal is left out
    expect(analyse(state, before).lines).toHaveLength(1)
  })
})

describe('people', () => {
  it('counts only included payroll and retainer people, at their own hours', () => {
    expect(a.people.map((p) => p.name)).toEqual(['A1', 'A2', 'P1', 'R1'])
    expect(a.activeHours).toBe(500)
    expect(a.passiveHours).toBe(250 + 200)
  })
  it('splits salary by CTC (blank = average), gives the retainer share to counted retainer staff, and adds up', () => {
    const by = Object.fromEntries(a.people.map((p) => [p.name, p]))
    // Weights 200, 150 (average of 200 and 100), 100 → 450.
    expect(by.A1.salaryShare).toBeCloseTo(450000 * 200 / 450)
    expect(by.A2.salaryShare).toBeCloseTo(450000 * 150 / 450)
    // One of two retainer people counted: half of 10,000 a month.
    expect(a.retainerPool).toBeCloseTo(10000 * a.months / 2)
    expect(by.R1.retainerShare).toBeCloseTo(a.retainerPool)
    expect(by.R1.salaryShare).toBe(0)
    expect(a.people.reduce((s, p) => s + p.cost, 0)).toBeCloseTo(a.costBase, 6)
  })
  it('fully loaded = own cost + passive carried', () => {
    expect(a.fullyLoadedActiveHour).toBeCloseTo(a.ownCostPerActiveHour + a.passiveCarriedPerActiveHour, 9)
    expect(a.fullyLoadedActiveHour).toBeCloseTo(a.costBase / 500)
  })
  it('a lower billable share spreads cost over fewer hours', () => {
    const b = analyse({ ...state, settings: { ...state.settings, billableShareOfActiveHours: 0.5 } }, now)
    expect(b.fullyLoadedActiveHour).toBeCloseTo(a.fullyLoadedActiveHour * 2)
  })
  it('never divides by zero', () => {
    const empty = analyse({ ...state, team: [] }, now)
    for (const v of [empty.ownCostPerActiveHour, empty.costPerPassiveHour, empty.fullyLoadedActiveHour, empty.blendedHour, empty.revenueCover]) {
      expect(Number.isFinite(v)).toBe(true)
    }
  })
})

describe('pricing', () => {
  it('prices on margin, not markup', () => {
    expect(priceAt(600, 0.4)).toBeCloseTo(1000)
    expect(priceAt(600, 1)).toBe(0)
    expect(rateCard(a, state.settings)[0].pricePerHour).toBeCloseTo(a.fullyLoadedActiveHour / 0.6)
  })
  it('quotes both ways; expenses pass through without margin', () => {
    const q = quote(a, state.settings, { method: 'activeOnly', activeHours: 10, passiveHours: 99, expenses: 500, margin: 0.5, addGST: true })
    expect(q.labourCost).toBeCloseTo(10 * a.fullyLoadedActiveHour)   // passive hours ignored
    expect(q.priceBeforeGST).toBeCloseTo(q.labourCost * 2 + 500)
    expect(q.totalToInvoice).toBeCloseTo(q.priceBeforeGST * 1.18)
    const q2 = quote(a, state.settings, { method: 'activePlusPassive', activeHours: 10, passiveHours: 4, expenses: 0, margin: 0, addGST: false })
    expect(q2.labourCost).toBeCloseTo(10 * a.ownCostPerActiveHour + 4 * a.costPerPassiveHour)
    expect(q2.gst).toBe(0)
  })
  it('programme scenarios', () => {
    const [r] = programme(a, state.settings, state.programme)
    expect(r.teachingDays).toBe(10)
    expect(r.activeHours).toBe(2 * 10 * 2)
    expect(r.passiveHours).toBe(10)
    expect(r.revenue).toBe(100000)
    expect(r.totalCost).toBeCloseTo(r.labourCost + 1000)
    expect(r.pricePerStudentAtTarget).toBeCloseTo((r.labourCost / 0.5 + 1000) / 2)
    // At the break-even limit, profit is zero.
    const atLimit = programme(a, state.settings, { ...state.programme, scenarios: [{ ...state.programme.scenarios[0], teachingHoursPerDay: r.maxActiveHoursPerDayAtBreakEven, prepPerTeachingHour: 0 }] })[0]
    expect(atLimit.profit).toBeCloseTo(0, 4)
  })
})

describe('revenue planning', () => {
  const p = plan(a, state.settings, state.pipeline, state.revenue.Now)
  it('break-even is the annual cost run-rate', () => {
    expect(p.annualBreakEven).toBeCloseTo(a.costBase * 365 / 35)
    expect(p.stillNeeded).toBeCloseTo(p.annualBreakEven - 105000)
  })
  it('fees: the done part is already earned; flat fees all to come; weighted by probability', () => {
    const [big, small] = p.deals
    expect(big.totalFee).toBeCloseTo(100000)
    expect(big.feeEarned).toBeCloseTo(40000)
    expect(big.feeToCome).toBeCloseTo(60000)
    expect(big.weighted).toBeCloseTo(30000)
    expect(small.feeToCome).toBe(20000)
    expect(p.pipelineToCome).toBeCloseTo(80000)
    expect(p.concentrated.map((d) => d.deal)).toEqual(['Big'])   // 75% of the pipeline
  })
  it('totals earned revenue and the pipeline per owner, unowned together, largest first', () => {
    expect(p.byOwner).toEqual([
      { owner: 'A2', earned: 100000, deals: 0, feeToCome: 0, weighted: 0 },
      { owner: 'A1', earned: 0, deals: 1, feeToCome: 60000, weighted: 30000 },
      { owner: null, earned: 5000, deals: 1, feeToCome: 20000, weighted: 20000 },
    ])
    expect(plan(a, state.settings, state.pipeline).byOwner.every((o) => o.earned === 0)).toBe(true)
  })
  it('compares with the prior year', () => {
    expect(change(80, 100)).toBeCloseTo(-0.2)
    expect(change(1, 0)).toBeNull()
  })
})

describe('import', () => {
  it('refuses a file that is not a model', () => {
    expect(() => parseState({ foo: 1 })).toThrow(/not an ESV Expense model/)
    expect(() => parseState({ ...state, periods: [{ id: 'X', start: 'soon', end: '2026-01-01', isCurrent: true }] })).toThrow(/YYYY-MM-DD/)
  })
})
