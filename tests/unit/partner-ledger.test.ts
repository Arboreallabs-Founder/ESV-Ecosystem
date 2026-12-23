import { describe, expect, it } from 'vitest'
import { buildLedgerStatement, buildSimpleAccount } from '@/lib/partner-ledger'
import type { PartnerLedgerEntry, PartnerLedgerEntryType } from '@/lib/types'

let n = 0
const line = (
  entry_type: PartnerLedgerEntryType, amount: number, entry_date: string,
  gst: number | null = null, tds: number | null = null, reference: string | null = null,
): PartnerLedgerEntry => ({
  id: `e${++n}`, partner_id: 'p', entry_type, amount, entry_date, gst_amount: gst, tds_amount: tds,
  reference, active_deal_id: null, note: null, created_by: null, created_at: '2026-12-23T00:00:00Z',
})

// Robin's reconciled account, newest first, as the server returns it.
const robin = [
  line('adjustment', 63200, '2026-12-09'),
  line('payout', 60000, '2026-10-05', 10800, 6000, 'HDFC 171'),
  line('payout', 9723, '2026-06-19', 1750.14, 972.3, 'HDFC 66'),
  line('payout', 90000, '2026-04-10', 16200, 9000, 'HDFC 18'),
  line('payout', 225000, '2026-03-12', 40500, 22500, 'HSBC 379'),
  line('payout', 90000, '2026-01-28', 16200, 9000, 'HSBC 296'),
  line('payout', 75000, '2026-01-28', 13500, 7500, 'HSBC 297'),
  line('buy_in', 1000000, '2025-11-06'),
]

describe('buildLedgerStatement', () => {
  it("closes Robin's account at the partnership fee outstanding, to the paisa", () => {
    const s = buildLedgerStatement(robin)
    expect(s.closing).toBe(936800)
    expect(s.totalDebit).toBe(1648673.14)
    expect(s.totalCredit).toBe(711873.14)
    expect(paise(s.tally)).toBe(paise(s.totalCredit) + paise(s.closing))
    expect(s.rows.filter((r) => r.voucher === 'Payment').reduce((t, r) => t + paise(r.debit), 0)).toBe(59370084)
  })
  it('runs oldest first, with the balance following each row', () => {
    const s = buildLedgerStatement(robin)
    expect(s.rows[0]).toMatchObject({ particulars: 'To Partnership fee', debit: 1000000, balance: 1000000 })
    expect(s.rows.at(-1)!.balance).toBe(s.closing)
    expect(s.rows.every((r) => (r.debit === 0) !== (r.credit === 0))).toBe(true)
  })
  it('nets a payout to nil and puts its receipt on the bank row only', () => {
    const s = buildLedgerStatement([line('payout', 100, '2026-01-01', 18, 10, 'UTR1')])
    expect(s.closing).toBe(0)
    expect(s.rows.map((r) => [r.debit, r.credit, r.reference])).toEqual([
      [0, 100, null], [0, 18, null], [10, 0, null], [108, 0, 'UTR1'],
    ])
  })
  it('takes only the base of a payment off the balance, and shows an overpayment as credit', () => {
    const s = buildLedgerStatement([line('buy_in', 100, '2026-01-01'), line('payment', 150, '2026-01-02', 27, 15)])
    expect(s.closing).toBe(-50)
    expect(s.rows.at(-1)).toMatchObject({ voucher: 'Receipt', credit: 162 })
  })
  it('handles an empty account', () => {
    expect(buildLedgerStatement([])).toEqual({ rows: [], totalDebit: 0, totalCredit: 0, closing: 0, tally: 0 })
  })
})

describe('buildSimpleAccount', () => {
  it('has one row per entry and ends where the full ledger closes', () => {
    const rows = buildSimpleAccount(robin)
    expect(rows).toHaveLength(robin.length)
    expect(rows.at(-1)!.feeLeft).toBe(buildLedgerStatement(robin).closing)
  })
  it('shows what the bank moved, and nothing for a charge or a set-off', () => {
    const rows = buildSimpleAccount(robin)
    expect(rows[0].bank).toBeNull()
    expect(rows.at(-1)!.bank).toBeNull()
    expect(rows.find((r) => r.entry.reference === 'HDFC 66')!.bank).toBe(10500.84)
  })
  it('takes a payment off the partnership fee but not a payout', () => {
    const rows = buildSimpleAccount([
      line('buy_in', 100, '2026-01-01'), line('payout', 40, '2026-01-02'), line('payment', 30, '2026-01-03'),
    ])
    expect(rows.map((r) => r.feeLeft)).toEqual([100, 100, 70])
  })
})

function paise(v: number) { return Math.round(v * 100) }
