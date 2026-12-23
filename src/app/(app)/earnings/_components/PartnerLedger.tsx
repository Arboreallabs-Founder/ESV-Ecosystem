'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { alertError } from '@/lib/client-errors'
import { addPartnerLedgerEntry, deletePartnerLedgerEntry } from '@/app/actions/partners'
import { buildLedgerStatement, buildSimpleAccount } from '@/lib/partner-ledger'
import { LEDGER_ENTRY_TYPES, LEDGER_ENTRY_LABELS, LEDGER_ENTRY_HINTS } from '@/lib/types'
import type {
  PartnerLedgerEntry, PartnerLedgerEntryType, PartnerLedgerSummary,
} from '@/lib/types'
import Stat from './Stat'
import styles from '../earnings.module.css'

/**
 * A partner's account with us, as a debit/credit statement with a running balance. How each line posts
 * is in src/lib/partner-ledger.ts.
 *
 * One component for both sides, like the earnings view — the partner reads it on /earnings, an
 * admin reads and writes it on /admin/partners/[id]. A second copy would be a second answer to
 * "what does Robin's account say", and the two would stop matching the first time either was
 * edited.
 *
 * Every balance is summed from the lines by the database, never stored, so the total under the
 * table and the table itself cannot disagree.
 */
export default function PartnerLedger({
  partnerId,
  partnerName,
  entries,
  summary,
  earned,
  canEdit = false,
  voice = 'first',
}: {
  partnerId: string
  partnerName: string
  entries: PartnerLedgerEntry[]
  summary: PartnerLedgerSummary
  /** Total earned across deals, from get_partner_earnings. What settles against it lives here. */
  earned: number
  canEdit?: boolean
  voice?: 'first' | 'third'
}) {
  const router = useRouter()
  const [adding, setAdding] = useState(false)
  const [simple, setSimple] = useState(true)
  const [pending, start] = useTransition()

  const [entryType, setEntryType] = useState<PartnerLedgerEntryType>('payment')
  const [amount, setAmount] = useState('')
  const [gst, setGst] = useState('')
  const [tds, setTds] = useState('')
  const [entryDate, setEntryDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [reference, setReference] = useState('')
  const [note, setNote] = useState('')

  const they = voice === 'first' ? 'Your' : 'Their'
  // Earned, less what has already been settled by a payout or an adjustment.
  const owedToPartner = earned - summary.earnings_settled
  const statement = buildLedgerStatement(entries)
  // Only a line that moves cash can carry tax: the partnership fee has no GST, and a set-off pays nothing.
  const taxed = entryType === 'payout' || entryType === 'payment'

  function submit() {
    const parsed = Number(amount.replace(/[,\s₹]/g, ''))
    start(async () => {
      try {
        const gstParsed = !taxed || gst.trim() === '' ? null : Number(gst.replace(/[,\s₹]/g, ''))
        const tdsParsed = !taxed || tds.trim() === '' ? null : Number(tds.replace(/[,\s₹]/g, ''))
        await addPartnerLedgerEntry({
          partnerId,
          entryType,
          amount: parsed,
          gstAmount: gstParsed,
          tdsAmount: tdsParsed,
          entryDate,
          reference: reference || null,
          note: note || null,
        })
        setAdding(false); setAmount(''); setGst(''); setTds(''); setReference(''); setNote('')
        router.refresh()
      } catch (err) { alertError(err) }
    })
  }

  function remove(e: PartnerLedgerEntry) {
    if (!confirm(`Delete this ${LEDGER_ENTRY_LABELS[e.entry_type].toLowerCase()} of ${inr(e.amount)}?`)) return
    start(async () => {
      try { await deletePartnerLedgerEntry(e.id, partnerId); router.refresh() }
      catch (err) { alertError(err) }
    })
  }

  return (
    <section className={styles.section}>
      <div className={styles.sectionHead}>
        <h2 className={styles.sectionTitle}>{they} account</h2>
        <div className={styles.sectionActions}>
          {entries.length > 0 && (
            <div className={styles.segment} role="group" aria-label="Account view">
              <button type="button" aria-pressed={simple} onClick={() => setSimple(true)}>Simple</button>
              <button type="button" aria-pressed={!simple} onClick={() => setSimple(false)}>Full ledger</button>
            </div>
          )}
          {canEdit && !adding && (
            <button type="button" className={styles.ledgerAddBtn} onClick={() => setAdding(true)}>
              + Add an entry
            </button>
          )}
        </div>
      </div>

      <div className={styles.stats}>
        <Stat
          label="Partnership fee outstanding"
          value={inr(summary.buy_in_outstanding)}
          hint={summary.buy_in_outstanding < 0 ? 'Overpaid. This is owed back.' : undefined}
          accent
        />
        <Stat label="Partnership fee" value={inr(summary.buy_in_total)} />
        <Stat label="Paid against it" value={inr(summary.paid_total + summary.adjusted_total)} />
        <Stat
          label="Earnings still owed"
          value={inr(owedToPartner)}
          hint={`${inr(earned)} earned, ${inr(summary.earnings_settled)} settled`}
        />
        {summary.payout_total > 0 && (
          <Stat label="Cash paid out" value={inr(summary.payout_cash)} hint="After adding GST and deducting TDS" />
        )}
      </div>

      {adding && canEdit && (
        <div className={styles.ledgerForm}>
          <div className={styles.ledgerField}>
            <label className={styles.ledgerLabel} htmlFor="le-type">Entry</label>
            <select id="le-type" className={styles.ledgerInput} value={entryType}
                    onChange={(e) => setEntryType(e.target.value as PartnerLedgerEntryType)}>
              {LEDGER_ENTRY_TYPES.map((t) => (
                <option key={t} value={t}>{LEDGER_ENTRY_LABELS[t]}</option>
              ))}
            </select>
          </div>
          <div className={styles.ledgerField}>
            <label className={styles.ledgerLabel} htmlFor="le-amount">Amount (₹)</label>
            <input id="le-amount" className={styles.ledgerInput} inputMode="numeric"
                   value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="e.g. 500000" />
          </div>
          {taxed && (<>
          <div className={styles.ledgerField}>
            <label className={styles.ledgerLabel} htmlFor="le-gst">
              GST (optional)
              {/* Writes the figure, not the rate: an invoice states an amount, and rates get
                  rounded and split across CGST/SGST in ways that do not reproduce cleanly. */}
              <button
                type="button"
                className={styles.ledgerGstFill}
                onClick={() => {
                  const base = Number(amount.replace(/[,\s₹]/g, ''))
                  if (Number.isFinite(base) && base > 0) setGst(Math.round(base * 0.18).toString())
                }}
              >
                18%
              </button>
            </label>
            <input id="le-gst" className={styles.ledgerInput} inputMode="numeric"
                   value={gst} onChange={(e) => setGst(e.target.value)} placeholder="e.g. 48240" />
          </div>
          <div className={styles.ledgerField}>
            <label className={styles.ledgerLabel} htmlFor="le-tds">
              TDS (optional)
              <button
                type="button"
                className={styles.ledgerGstFill}
                onClick={() => {
                  const base = Number(amount.replace(/[,\s₹]/g, ''))
                  if (Number.isFinite(base) && base > 0) setTds((Math.round(base * 10) / 100).toString())
                }}
              >
                10%
              </button>
            </label>
            <input id="le-tds" className={styles.ledgerInput} inputMode="numeric"
                   value={tds} onChange={(e) => setTds(e.target.value)} placeholder="e.g. 22500" />
          </div>
          </>)}
          <div className={styles.ledgerField}>
            <label className={styles.ledgerLabel} htmlFor="le-date">Date</label>
            <input id="le-date" type="date" className={styles.ledgerInput}
                   value={entryDate} onChange={(e) => setEntryDate(e.target.value)} />
          </div>
          <div className={styles.ledgerField}>
            <label className={styles.ledgerLabel} htmlFor="le-ref">
              Receipt / UTR{entryType === 'payout' ? '' : ' (optional)'}
            </label>
            <input id="le-ref" className={styles.ledgerInput} value={reference}
                   onChange={(e) => setReference(e.target.value)} placeholder="e.g. UTR123456789" />
          </div>
          <div className={`${styles.ledgerField} ${styles.ledgerFieldWide}`}>
            <label className={styles.ledgerLabel} htmlFor="le-note">Note (optional)</label>
            <input id="le-note" className={styles.ledgerInput} value={note}
                   onChange={(e) => setNote(e.target.value)} placeholder="What this covers" />
          </div>
          <div className={styles.ledgerFormActions}>
            <button type="button" className={styles.ledgerCancel} onClick={() => setAdding(false)} disabled={pending}>Cancel</button>
            <button type="button" className={styles.ledgerSave} onClick={submit} disabled={pending}>
              {pending ? 'Saving…' : 'Add entry'}
            </button>
          </div>
          <p className={styles.ledgerHint}>{LEDGER_ENTRY_HINTS[entryType]}
            {entryType === 'payout' && ' A receipt number is required — it is what makes this reconcilable against the bank.'}
          </p>
        </div>
      )}

      {entries.length === 0 ? (
        <div className={styles.empty}>
          Nothing on {voice === 'first' ? 'your' : 'this'} account yet.
          {canEdit && ' Start with the partnership fee.'}
        </div>
      ) : simple ? (
        <div className={styles.panel}>
          <table className={`${styles.table} ${styles.tableSimple}`}>
            <thead>
              <tr>
                <th scope="col">Date</th>
                <th scope="col">What happened</th>
                <th scope="col" className={styles.num}>Amount</th>
                <th scope="col" className={styles.num}>Through the bank</th>
                <th scope="col" className={styles.num}>Partnership fee left</th>
              </tr>
            </thead>
            <tbody>
              {buildSimpleAccount(entries).map((r) => (
                <tr key={r.entry.id}>
                  <td className={`${styles.muted} ${styles.nowrap}`}>{formatDate(r.entry.entry_date)}</td>
                  <td className={styles.dealName}>{r.what}</td>
                  <td className={styles.num}>{inr(r.entry.amount)}</td>
                  <td className={`${styles.num} ${r.bank == null ? styles.muted : ''}`}>{r.bank == null ? '–' : inr(r.bank)}</td>
                  <td className={styles.num}>{inr(r.feeLeft)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className={styles.panel}>
          <table className={`${styles.table} ${styles.ledgerTable}`}>
            <caption className={styles.ledgerCaption}>
              <strong>{partnerName}</strong> · account in ESV&apos;s books · {formatDate(statement.rows[0].entry.entry_date)}
              {' to '}{formatDate(statement.rows[statement.rows.length - 1].entry.entry_date)}
            </caption>
            <thead>
              <tr>
                <th scope="col">Date</th>
                <th scope="col">Particulars</th>
                <th scope="col">Voucher</th>
                <th scope="col">Reference</th>
                <th scope="col" className={styles.num}>Debit (₹)</th>
                <th scope="col" className={styles.num}>Credit (₹)</th>
                <th scope="col" className={styles.num}>Balance (₹)</th>
                {canEdit && <th scope="col"><span className={styles.srOnly}>Delete</span></th>}
              </tr>
            </thead>
            <tbody>
              {statement.rows.map((r) => (
                <tr key={r.key} className={`${r.first ? styles.ledgerFirst : ''} ${r.last ? styles.ledgerLast : ''}`}>
                  <td className={`${styles.muted} ${styles.nowrap}`}>{r.first ? formatDate(r.entry.entry_date) : ''}</td>
                  <td>
                    <span className={r.first ? styles.dealName : undefined}>{r.particulars}</span>
                    {r.first && r.entry.note && <div className={styles.ledgerNote}>{r.entry.note}</div>}
                  </td>
                  <td className={styles.muted}>{r.voucher}</td>
                  <td className={styles.muted}>{r.reference ?? ''}</td>
                  <td className={styles.num}>{r.debit ? money(r.debit) : ''}</td>
                  <td className={styles.num}>{r.credit ? money(r.credit) : ''}</td>
                  <td className={styles.num}>{balance(r.balance)}</td>
                  {canEdit && (
                    <td>
                      {r.first && (
                        <button type="button" className={styles.ledgerDelete} disabled={pending}
                                onClick={() => remove(r.entry)} title="Delete this entry"
                                aria-label={`Delete ${LEDGER_ENTRY_LABELS[r.entry.entry_type].toLowerCase()} of ${inr(r.entry.amount)}`}>×</button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td /><td colSpan={3}>Total</td>
                <td className={styles.num}>{money(statement.totalDebit)}</td>
                <td className={styles.num}>{money(statement.totalCredit)}</td>
                <td />{canEdit && <td />}
              </tr>
              {/* Carried down on the lighter side, so the two columns agree. */}
              <tr>
                <td /><td colSpan={3}>Closing balance c/d</td>
                <td className={styles.num}>{statement.closing < 0 ? money(-statement.closing) : ''}</td>
                <td className={styles.num}>{statement.closing > 0 ? money(statement.closing) : ''}</td>
                <td className={styles.num}>{balance(statement.closing)}</td>
                {canEdit && <td />}
              </tr>
              <tr className={styles.ledgerTally}>
                <td /><td colSpan={3} />
                <td className={styles.num}>{money(statement.tally)}</td>
                <td className={styles.num}>{money(statement.tally)}</td>
                <td />{canEdit && <td />}
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      {entries.length > 0 && (simple ? (
      <p className={styles.ledgerFoot}>
        Amount is the fee itself. Through the bank is what was actually transferred, after adding GST
        and deducting TDS.
      </p>
      ) : (
      <p className={styles.ledgerFoot}>
        Debit is what {voice === 'first' ? 'you owe' : `${partnerName} owes`} ESV and what ESV has paid out.
        Credit is fees earned and money received. A Dr balance is owed to ESV; a Cr balance is owed
        to {voice === 'first' ? 'you' : partnerName}. Fees are entered when they are paid or set off, so
        any not yet settled appear only under &ldquo;Earnings still owed&rdquo;.
      </p>
      ))}
    </section>
  )
}

/** Statement figures: to the paisa, without the symbol the column heading already carries. */
function money(n: number): string {
  return n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

function balance(n: number): string {
  if (n === 0) return 'Nil'
  return `${money(Math.abs(n))} ${n > 0 ? 'Dr' : 'Cr'}`
}

/** Negative amounts keep their sign — an overpaid partnership fee is money owed back, not a zero. */
function inr(n: number): string {
  // Paise only when there are some, so a figure never rounds away from the bank statement.
  const digits = Number.isInteger(n) ? 0 : 2
  return n.toLocaleString('en-IN', {
    style: 'currency', currency: 'INR', minimumFractionDigits: digits, maximumFractionDigits: digits,
  })
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
}
