import type { PartnerLedgerEntry } from '@/lib/types'

/**
 * Turns a partner's ledger lines into a double-column account statement.
 *
 * The account is the partner's, in ESV's books, and reads the same whoever is looking at it:
 *   Debit   what the partner owes us, and what we have paid them (cash, and TDS on their behalf)
 *   Credit  what we owe the partner (fees, and GST on them), and what they have paid us
 * A Dr balance is owed to ESV; a Cr balance is owed to the partner.
 *
 * One stored line can post several rows. A payout is an invoice settled, so it credits the fee and
 * its GST and debits the TDS and the bank, netting to nil. That is why the closing balance always
 * equals the partnership fee outstanding from get_partner_ledger_summary.
 */
export type StatementRow = {
  key: string
  entry: PartnerLedgerEntry
  /** First row of its entry: carries the note and the delete button. */
  first: boolean
  last: boolean
  particulars: string
  voucher: 'Journal' | 'Payment' | 'Receipt'
  reference: string | null
  debit: number
  credit: number
  /** Running balance after this row. Positive is Dr, negative is Cr. */
  balance: number
}

export type LedgerStatement = {
  rows: StatementRow[]
  totalDebit: number
  totalCredit: number
  /** Positive is Dr (owed to ESV), negative is Cr (owed to the partner). */
  closing: number
  /** What both columns add up to once the closing balance is carried down. */
  tally: number
}

type Posting = Pick<StatementRow, 'particulars' | 'voucher'> & { debit?: number; credit?: number; bank?: boolean }

// Summed in paise: rupee fractions such as 1750.14 drift when added as floats.
const paise = (n: number | null | undefined) => Math.round((n ?? 0) * 100)

function postings(e: PartnerLedgerEntry): Posting[] {
  const amount = paise(e.amount)
  const gst = paise(e.gst_amount)
  const tds = paise(e.tds_amount)
  const deal = e.deal?.title ? ` (${e.deal.title})` : ''
  switch (e.entry_type) {
    case 'buy_in':
      return [{ particulars: 'To Partnership fee', voucher: 'Journal', debit: amount }]
    case 'adjustment':
      return [{ particulars: `By Fees earned, set off against partnership fee${deal}`, voucher: 'Journal', credit: amount }]
    case 'payout':
      return [
        { particulars: `By Fees earned${deal}`, voucher: 'Journal', credit: amount },
        { particulars: 'By GST on fees', voucher: 'Journal', credit: gst },
        { particulars: 'To TDS deducted', voucher: 'Journal', debit: tds },
        { particulars: 'To Bank', voucher: 'Payment', debit: amount + gst - tds, bank: true },
      ]
    case 'payment':
      return [
        { particulars: 'To GST on partnership fee', voucher: 'Journal', debit: gst },
        { particulars: 'By TDS deducted by partner', voucher: 'Journal', credit: tds },
        { particulars: 'By Bank', voucher: 'Receipt', credit: amount + gst - tds, bank: true },
      ]
  }
}

/** Oldest first, a fee before anything set against it on the same day. */
function inOrder(entries: PartnerLedgerEntry[]): PartnerLedgerEntry[] {
  return [...entries].sort((a, b) =>
    a.entry_date.localeCompare(b.entry_date)
    || Number(b.entry_type === 'buy_in') - Number(a.entry_type === 'buy_in')
    || a.created_at.localeCompare(b.created_at)
    || (a.reference ?? '').localeCompare(b.reference ?? '')
    || a.id.localeCompare(b.id))
}

export function buildLedgerStatement(entries: PartnerLedgerEntry[]): LedgerStatement {
  let debit = 0
  let credit = 0
  const rows: StatementRow[] = []
  for (const entry of inOrder(entries)) {
    postings(entry)
      .filter((p) => (p.debit ?? 0) !== 0 || (p.credit ?? 0) !== 0)
      .forEach((p, i, all) => {
        debit += p.debit ?? 0
        credit += p.credit ?? 0
        rows.push({
          key: `${entry.id}-${i}`,
          entry,
          first: i === 0,
          last: i === all.length - 1,
          particulars: p.particulars,
          voucher: p.voucher,
          // The receipt number belongs to the bank row; a one-row entry carries its own.
          reference: p.bank || all.length === 1 ? entry.reference : null,
          debit: (p.debit ?? 0) / 100,
          credit: (p.credit ?? 0) / 100,
          balance: (debit - credit) / 100,
        })
      })
  }
  return {
    rows,
    totalDebit: debit / 100,
    totalCredit: credit / 100,
    closing: (debit - credit) / 100,
    tally: Math.max(debit, credit) / 100,
  }
}

export type SimpleRow = {
  entry: PartnerLedgerEntry
  what: string
  /** What the bank shows: after GST and TDS. Null when no money moved. */
  bank: number | null
  /** Partnership fee still to pay after this entry. */
  feeLeft: number
}

/** The same account, one plain line per entry and no debits or credits. */
export function buildSimpleAccount(entries: PartnerLedgerEntry[]): SimpleRow[] {
  let left = 0
  return inOrder(entries).map((entry) => {
    const amount = paise(entry.amount)
    if (entry.entry_type === 'buy_in') left += amount
    if (entry.entry_type === 'payment' || entry.entry_type === 'adjustment') left -= amount
    const deal = entry.deal?.title
    const movesCash = entry.entry_type === 'payout' || entry.entry_type === 'payment'
    return {
      entry,
      what: {
        buy_in: 'Partnership fee charged',
        payment: 'Partnership fee payment received',
        adjustment: `${deal ? `${deal} fee` : 'Fee'} put towards the partnership fee`,
        payout: `${deal ? `${deal} fee` : 'Fee'} paid`,
      }[entry.entry_type],
      bank: movesCash ? (amount + paise(entry.gst_amount) - paise(entry.tds_amount)) / 100 : null,
      feeLeft: left / 100,
    }
  })
}
