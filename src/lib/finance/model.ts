/*
 * The ESV cost and revenue model: what an hour costs, what to charge, and how far revenue is from
 * break-even. Pure functions, no React and no data: the figures (salaries, P&L, pipeline) live only
 * in the database, behind the ESV Expense module's password (20261214000000), because this
 * repository is public.
 *
 * Mirrors "ESV_Cost_Revenue_Model_Spec.md" (Dec 2026) and the Excel model it came from. Section
 * numbers below are the spec's. Full precision throughout; round only for display. Every division
 * is guarded: a zero denominator gives 0, never NaN or Infinity.
 */

export type Settings = {
  hoursPerWeek: number
  /** Share of active hours that can be billed, 0 to 1. */
  billableShareOfActiveHours: number
  /** Margin on price, 0 to 1: price = cost / (1 - margin). */
  targetMargin: number
  gstRate: number
  hereafterRetainerPerMonth: number
  rentPerYear: number
  electricityPerYear: number
}

export type Period = { id: string; start: string; end: string; isCurrent: boolean }

export type ExpenseLine = { ledger: string; category: 'Salary' | 'Overhead'; amount: number; oneOff: boolean; include: boolean }
export type RevenueLine = { ledger: string; type: 'Direct' | 'Indirect'; amount: number; /** Who brought it in: a team member's name, or none. */ owner?: string | null }

export type Engagement = 'payroll' | 'retainer' | 'none'
export type Person = {
  name: string
  role: string
  hoursType: 'Active' | 'Passive'
  engagement: Engagement
  annualCTC: number | null
  /** null: works settings.hoursPerWeek. */
  weeklyHours: number | null
  include: boolean
}

export type Deal = {
  deal: string
  type: 'Fundraise' | 'Engagement'
  raiseSize: number | null
  raisedSoFar: number | null
  successFee: number | null
  transactionFee: number | null
  flatFee: number | null
  probability: number
  /** Who brings it in: a team member's name, or none. */
  owner?: string | null
}

export type Scenario = {
  name: string
  teachingHoursPerDay: number
  prepPerTeachingHour: number
  coordinatorHoursPerDay: number
  directCosts: number
  margin: number
}
export type Programme = {
  name: string
  weeks: number
  teachingDaysPerWeek: number
  holidays: number
  associatesTeaching: number
  studentsPerAssociate: number
  plannedPricePerStudent: number
  scenarios: Scenario[]
}

export type QuoteInputs = {
  method: 'activeOnly' | 'activePlusPassive'
  activeHours: number
  passiveHours: number
  expenses: number
  margin: number
  addGST: boolean
}
export type SavedQuote = { id: string; name: string; createdAt: string; periodId: string; inputs: QuoteInputs; result: QuoteResult }

export type ModelState = {
  version: 1
  settings: Settings
  periods: Period[]
  selectedPeriodId: string
  expenses: Record<string, ExpenseLine[]>
  revenue: Record<string, RevenueLine[]>
  team: Person[]
  pipeline: Deal[]
  programme: Programme
  quotes: SavedQuote[]
}

// ─── Helpers ───────────────────────────────────────────────────────────────
const div = (a: number, b: number) => (b === 0 || !Number.isFinite(b) ? 0 : a / b)
const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0)
const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : 0)

// ─── 3.1 Period ────────────────────────────────────────────────────────────
export function periodDays(p: Period): number {
  const ms = Date.parse(`${p.end}T00:00:00Z`) - Date.parse(`${p.start}T00:00:00Z`)
  return Number.isFinite(ms) ? Math.max(0, Math.round(ms / 86_400_000) + 1) : 0
}

/** The period before this one (by start date), for "change against the prior year". */
export function priorPeriod(periods: Period[], id: string): Period | null {
  const sorted = [...periods].sort((a, b) => a.start.localeCompare(b.start))
  const i = sorted.findIndex((p) => p.id === id)
  return i > 0 ? sorted[i - 1] : null
}

export function currentPeriod(periods: Period[]): Period | null {
  return periods.find((p) => p.isCurrent) ?? null
}

// ─── 2.3 Management adjustments ────────────────────────────────────────────
export const RENT_ADJUSTMENT = 'Rent adjustment to annual rent'
export const ELECTRICITY = 'Electricity (ESV share)'

export function managementAdjustments(period: Period, lines: ExpenseLine[], s: Settings): ExpenseLine[] {
  const days = periodDays(period)
  const bookedRent = sum(lines.filter((l) => l.ledger === 'Rent').map((l) => num(l.amount)))
  return [
    { ledger: RENT_ADJUSTMENT, category: 'Overhead', amount: num(s.rentPerYear) * days / 365 - bookedRent, oneOff: false, include: true },
    { ledger: ELECTRICITY, category: 'Overhead', amount: num(s.electricityPerYear) * days / 365, oneOff: false, include: true },
  ]
}

// ─── 3.2 to 3.8 Analysis of one period ─────────────────────────────────────
export type PersonResult = {
  name: string; role: string; hoursType: 'Active' | 'Passive'; engagement: Engagement
  hours: number; salaryShare: number; overheadShare: number; retainerShare: number; cost: number; costPerHour: number
}

export type Analysis = {
  period: Period
  days: number; weeks: number; months: number
  /** The period's lines, with the management adjustments added when it is the current period. */
  lines: ExpenseLine[]
  costBase: number; salaryPool: number; overheadPool: number; retainerPool: number
  activeHours: number; billableActiveHours: number; passiveHours: number; totalHours: number
  people: PersonResult[]
  activeTeamCost: number; passiveTeamCost: number
  ownCostPerActiveHour: number; costPerPassiveHour: number; passiveCarriedPerActiveHour: number
  fullyLoadedActiveHour: number; blendedHour: number
  revenue: number; revenuePerActiveHour: number; revenueCover: number; monthlyBurn: number; netProfit: number
}

export function analyse(state: Pick<ModelState, 'settings' | 'expenses' | 'revenue' | 'team'>, period: Period): Analysis {
  const s = state.settings
  const days = periodDays(period)
  const weeks = days / 7
  const months = days / (365 / 12)

  // 3.2 Cost base
  const base = state.expenses[period.id] ?? []
  const lines = period.isCurrent ? [...base, ...managementAdjustments(period, base, s)] : [...base]
  const included = lines.filter((l) => l.include)
  const costBase = sum(included.map((l) => num(l.amount)))
  const salaryPool = sum(included.filter((l) => l.category === 'Salary').map((l) => num(l.amount)))
  const overheadPool = costBase - salaryPool

  // 3.3, 3.4 Who is counted, and their hours
  const counted = state.team.filter((p) => p.include && (p.engagement === 'payroll' || p.engagement === 'retainer'))
  const hoursOf = (p: Person) => (p.weeklyHours ?? num(s.hoursPerWeek)) * weeks
  const activeHours = sum(counted.filter((p) => p.hoursType === 'Active').map(hoursOf))
  const billableActiveHours = activeHours * num(s.billableShareOfActiveHours)
  const passiveHours = sum(counted.filter((p) => p.hoursType === 'Passive').map(hoursOf))
  const totalHours = activeHours + passiveHours

  // 3.5 Hereafter retainer: only the counted people's share is theirs; the rest stays in overhead.
  const retainerAll = state.team.filter((p) => p.engagement === 'retainer').length
  const retainerCounted = counted.filter((p) => p.engagement === 'retainer').length
  const retainerPool = retainerAll === 0 ? 0 : num(s.hereafterRetainerPerMonth) * months * retainerCounted / retainerAll

  // 3.6 Salary by CTC (blanks get the average; all blank is an equal split), overhead by hours
  const payroll = counted.filter((p) => p.engagement === 'payroll')
  const ctcs = payroll.map((p) => num(p.annualCTC)).filter((c) => c > 0)
  const avgCTC = ctcs.length ? sum(ctcs) / ctcs.length : 1
  const weight = (p: Person) => (num(p.annualCTC) > 0 ? num(p.annualCTC) : avgCTC)
  const W = sum(payroll.map(weight))
  const people: PersonResult[] = counted.map((p) => {
    const hours = hoursOf(p)
    const salaryShare = p.engagement === 'payroll' ? div(salaryPool * weight(p), W) : 0
    const overheadShare = div((overheadPool - retainerPool) * hours, totalHours)
    const retainerShare = p.engagement === 'retainer' ? div(retainerPool, retainerCounted) : 0
    const cost = salaryShare + overheadShare + retainerShare
    return { name: p.name, role: p.role, hoursType: p.hoursType, engagement: p.engagement, hours, salaryShare, overheadShare, retainerShare, cost, costPerHour: div(cost, hours) }
  })

  // 3.7 Rates
  const activeTeamCost = sum(people.filter((p) => p.hoursType === 'Active').map((p) => p.cost))
  const passiveTeamCost = sum(people.filter((p) => p.hoursType === 'Passive').map((p) => p.cost))
  const fullyLoadedActiveHour = div(costBase, billableActiveHours)

  // 3.8 Business health
  const revenue = sum((state.revenue[period.id] ?? []).map((r) => num(r.amount)))
  const revenuePerActiveHour = div(revenue, billableActiveHours)

  return {
    period, days, weeks, months, lines,
    costBase, salaryPool, overheadPool, retainerPool,
    activeHours, billableActiveHours, passiveHours, totalHours,
    people, activeTeamCost, passiveTeamCost,
    ownCostPerActiveHour: div(activeTeamCost, billableActiveHours),
    costPerPassiveHour: div(passiveTeamCost, passiveHours),
    passiveCarriedPerActiveHour: div(passiveTeamCost, billableActiveHours),
    fullyLoadedActiveHour,
    blendedHour: div(costBase, totalHours),
    revenue, revenuePerActiveHour,
    revenueCover: div(revenuePerActiveHour, fullyLoadedActiveHour),
    monthlyBurn: div(costBase, months),
    netProfit: revenue - costBase,
  }
}

// ─── 3.9 Change against the prior year ─────────────────────────────────────
export function change(current: number, prior: number | null | undefined): number | null {
  return prior == null || prior === 0 ? null : (current - prior) / prior
}

// ─── 3.10 Rate card ────────────────────────────────────────────────────────
export type RateRow = { key: string; label: string; cost: number; pricePerHour: number; pricePerWeek: number; pricePerMonth: number }

export function priceAt(cost: number, margin: number): number {
  return margin >= 1 ? 0 : div(cost, 1 - margin)
}

export function rateCard(a: Analysis, s: Settings, margin = s.targetMargin): RateRow[] {
  const row = (key: string, label: string, cost: number): RateRow => {
    const pricePerHour = priceAt(cost, margin)
    return { key, label, cost, pricePerHour, pricePerWeek: pricePerHour * s.hoursPerWeek, pricePerMonth: pricePerHour * s.hoursPerWeek * 52 / 12 }
  }
  return [
    row('loaded', 'Active hour, fully loaded', a.fullyLoadedActiveHour),
    row('own', 'Active hour, own cost', a.ownCostPerActiveHour),
    row('passive', 'Passive hour', a.costPerPassiveHour),
    row('blended', 'Blended hour (reference only)', a.blendedHour),
  ]
}

// ─── 3.11 Project quote ────────────────────────────────────────────────────
export type QuoteResult = {
  activeRate: number; passiveRate: number; labourCost: number; priceBeforeGST: number
  marginAmount: number; gst: number; totalToInvoice: number; effectivePricePerActiveHour: number
}

export function quote(a: Analysis, s: Settings, q: QuoteInputs): QuoteResult {
  const activeOnly = q.method === 'activeOnly'
  const activeRate = activeOnly ? a.fullyLoadedActiveHour : a.ownCostPerActiveHour
  const passiveRate = activeOnly ? 0 : a.costPerPassiveHour
  const activeHours = num(q.activeHours), passiveHours = num(q.passiveHours), expenses = num(q.expenses)
  const labourCost = activeHours * activeRate + passiveHours * passiveRate
  // Expenses pass through at cost, with no margin on them.
  const priceBeforeGST = priceAt(labourCost, num(q.margin)) + expenses
  const gst = q.addGST ? priceBeforeGST * num(s.gstRate) : 0
  return {
    activeRate, passiveRate, labourCost, priceBeforeGST,
    marginAmount: priceBeforeGST - labourCost - expenses,
    gst, totalToInvoice: priceBeforeGST + gst,
    effectivePricePerActiveHour: activeHours > 0 ? priceBeforeGST / activeHours : 0,
  }
}

// ─── 3.12 Programme pricing (active + passive method) ──────────────────────
export type ScenarioResult = {
  name: string
  teachingDays: number; cohort: number
  activeHoursPerAssociatePerDay: number; activeHours: number; passiveHours: number
  labourCost: number; totalCost: number; revenue: number; profit: number; marginOnPrice: number
  breakEvenPricePerStudent: number; pricePerStudentAtTarget: number; shareOfAssociateWeek: number
  maxActiveHoursPerDayAtTarget: number; maxActiveHoursPerDayAtBreakEven: number
}

export function programme(a: Analysis, s: Settings, p: Programme): ScenarioResult[] {
  const teachingDays = Math.max(0, num(p.weeks) * num(p.teachingDaysPerWeek) - num(p.holidays))
  const cohort = num(p.associatesTeaching) * num(p.studentsPerAssociate)
  const revenue = cohort * num(p.plannedPricePerStudent)
  const capacity = num(p.associatesTeaching) * teachingDays * a.ownCostPerActiveHour
  return p.scenarios.map((sc) => {
    const activeHoursPerAssociatePerDay = num(sc.teachingHoursPerDay) * (1 + num(sc.prepPerTeachingHour))
    const activeHours = num(p.associatesTeaching) * teachingDays * activeHoursPerAssociatePerDay
    const passiveHours = teachingDays * num(sc.coordinatorHoursPerDay)
    const labourCost = activeHours * a.ownCostPerActiveHour + passiveHours * a.costPerPassiveHour
    const directCosts = num(sc.directCosts)
    const totalCost = labourCost + directCosts
    const profit = revenue - totalCost
    const passiveCost = passiveHours * a.costPerPassiveHour
    return {
      name: sc.name, teachingDays, cohort, activeHoursPerAssociatePerDay, activeHours, passiveHours,
      labourCost, totalCost, revenue, profit,
      marginOnPrice: revenue > 0 ? profit / revenue : 0,
      breakEvenPricePerStudent: div(totalCost, cohort),
      pricePerStudentAtTarget: div(priceAt(labourCost, num(sc.margin)) + directCosts, cohort),
      shareOfAssociateWeek: div(activeHoursPerAssociatePerDay * num(p.teachingDaysPerWeek), num(s.hoursPerWeek)),
      maxActiveHoursPerDayAtTarget: Math.max(0, div((revenue - directCosts) * (1 - num(sc.margin)) - passiveCost, capacity)),
      maxActiveHoursPerDayAtBreakEven: Math.max(0, div(revenue - directCosts - passiveCost, capacity)),
    }
  })
}

// ─── 3.13 Revenue planning: break-even and pipeline (always the current year) ─
export type DealResult = Deal & { totalFee: number; feeEarned: number; feeToCome: number; weighted: number; concentration: number; noFee: boolean }
export type Plan = {
  period: Period
  annualBreakEven: number; monthlyBreakEven: number; earnedSoFar: number; stillNeeded: number
  monthsLeft: number; neededPerMonthLeft: number
  deals: DealResult[]; pipelineToCome: number; pipelineWeighted: number
  /** Negative is a surplus. */
  shortfall: number; shortfallWeighted: number
  breakEvenCover: number; billedHoursToCloseGap: number
  concentrated: DealResult[]
  /** Per owner: revenue earned this year, and the pipeline's fee to come and weighted. Lines and
      deals with no owner are together under null. Largest (earned plus to come) first. */
  byOwner: OwnerTotal[]
}

export function feeRate(d: Deal): number {
  return num(d.successFee) + num(d.transactionFee)
}

export type OwnerTotal = { owner: string | null; earned: number; deals: number; feeToCome: number; weighted: number }

/** revenueLines: the current period's, for earned revenue by owner. */
export function plan(current: Analysis, s: Settings, pipeline: Deal[], revenueLines: RevenueLine[] = []): Plan {
  const annualBreakEven = div(current.costBase * 365, current.days)
  const earnedSoFar = current.revenue
  const stillNeeded = Math.max(0, annualBreakEven - earnedSoFar)
  const monthsLeft = Math.max(0, (365 - current.days) / (365 / 12))
  const base = pipeline.map((d) => {
    const flat = d.flatFee != null && num(d.flatFee) !== 0
    const totalFee = flat ? num(d.flatFee) : num(d.raiseSize) * feeRate(d)
    // Fees on the part already raised are assumed to be in revenue already (spec §9.1).
    const feeEarned = flat ? 0 : num(d.raisedSoFar) * feeRate(d)
    const feeToCome = totalFee - feeEarned
    return { ...d, totalFee, feeEarned, feeToCome, weighted: feeToCome * num(d.probability), noFee: totalFee === 0 }
  })
  const pipelineToCome = sum(base.map((d) => d.feeToCome))
  const pipelineWeighted = sum(base.map((d) => d.weighted))
  const deals: DealResult[] = base.map((d) => ({ ...d, concentration: div(d.feeToCome, pipelineToCome) }))
  const shortfall = stillNeeded - pipelineToCome
  const loadedPrice = priceAt(current.fullyLoadedActiveHour, num(s.targetMargin))
  return {
    period: current.period,
    annualBreakEven, monthlyBreakEven: annualBreakEven / 12, earnedSoFar, stillNeeded,
    monthsLeft, neededPerMonthLeft: monthsLeft > 0 ? stillNeeded / monthsLeft : 0,
    deals, pipelineToCome, pipelineWeighted,
    shortfall, shortfallWeighted: stillNeeded - pipelineWeighted,
    breakEvenCover: div(earnedSoFar + pipelineToCome, annualBreakEven),
    billedHoursToCloseGap: div(Math.max(0, shortfall), loadedPrice),
    concentrated: deals.filter((d) => d.concentration > 0.5),
    byOwner: byOwner(deals, revenueLines),
  }
}

function byOwner(deals: DealResult[], lines: RevenueLine[]): OwnerTotal[] {
  const m = new Map<string | null, OwnerTotal>()
  const row = (owner: string | null | undefined) => {
    const key = owner?.trim() || null
    if (!m.has(key)) m.set(key, { owner: key, earned: 0, deals: 0, feeToCome: 0, weighted: 0 })
    return m.get(key)!
  }
  for (const l of lines) row(l.owner).earned += num(l.amount)
  for (const d of deals) { const r = row(d.owner); r.deals += 1; r.feeToCome += d.feeToCome; r.weighted += d.weighted }
  return [...m.values()].sort((x, y) => (y.earned + y.feeToCome) - (x.earned + x.feeToCome))
}

// ─── The state as imported ─────────────────────────────────────────────────
/** Checks an imported or stored state and fills what is missing. Throws a sentence on anything unusable. */
export function parseState(raw: unknown): ModelState {
  const o = (raw ?? {}) as Partial<ModelState>
  if (typeof o !== 'object' || !o.settings || !Array.isArray(o.periods) || !Array.isArray(o.team) || !o.expenses) {
    throw new Error('That file is not an ESV Expense model: it needs settings, periods, expenses and team.')
  }
  if (o.periods.length === 0) throw new Error('The model needs at least one period.')
  for (const p of o.periods) {
    if (!p.id || !/^\d{4}-\d{2}-\d{2}$/.test(p.start) || !/^\d{4}-\d{2}-\d{2}$/.test(p.end)) {
      throw new Error(`Period "${p.id ?? '?'}" needs an id and start and end dates (YYYY-MM-DD).`)
    }
  }
  const selected = o.periods.some((p) => p.id === o.selectedPeriodId) ? o.selectedPeriodId! : (currentPeriod(o.periods) ?? o.periods[0]).id
  return {
    version: 1,
    settings: o.settings,
    periods: o.periods,
    selectedPeriodId: selected,
    expenses: o.expenses,
    revenue: o.revenue ?? {},
    team: o.team,
    pipeline: o.pipeline ?? [],
    programme: o.programme ?? { name: 'Programme', weeks: 0, teachingDaysPerWeek: 5, holidays: 0, associatesTeaching: 0, studentsPerAssociate: 0, plannedPricePerStudent: 0, scenarios: [] },
    quotes: o.quotes ?? [],
  }
}
