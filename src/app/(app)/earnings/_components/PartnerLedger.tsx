'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { alertError } from '@/lib/client-errors'
import { addPartnerLedgerEntry, deletePartnerLedgerEntry } from '@/app/actions/partners'
import { buildLedgerStatement } from '@/lib/partner-ledger'
import { LEDGER_ENTRY_TYPES, LEDGER_ENTRY_LABELS, LEDGER_ENTRY_HINTS } from '@/lib/types'
import type {
  PartnerLedgerEntry, PartnerLedgerEntryType, PartnerLedgerSummary,
} from '@/lib/types'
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
    <section className={styles.ledgerSection}>
      <div className={styles.ledgerHead}>
        <h2 className={styles.sectionTitle}>{they} account</h2>
        {canEdit && !adding && (
          <button type="button" className={styles.ledgerAddBtn} onClick={() => setAdding(true)}>
            + Add an entry
          </button>
        )}
      </div>

      <div className={styles.ledgerBalances}>
        <Balance
          label="Partnership fee outstanding"
          value={summary.buy_in_outstanding}
          hint={summary.buy_in_outstanding < 0 ? 'Overpaid — this is owed back.' : undefined}
          accent
        />
        <Balance label="Partnership fee" value={summary.buy_in_total} />
        <Balance label="Paid against it" value={summary.paid_total + summary.adjusted_total} />
        <Balance
          label="Earnings still owed"
          value={owedToPartner}
          hint={`${inr(earned)} earned, ${inr(summary.earnings_settled)} settled`}
        />
        {(summary.payout_gst_total > 0 || summary.payout_tds_total > 0) && (
          <Balance
            label="Cash paid out"
            value={summary.payout_cash}
            hint={`${inr(summary.payout_total)} + ${inr(summary.payout_gst_total)} GST`
              + (summary.payout_tds_total > 0 ? ` − ${inr(summary.payout_tds_total)} TDS` : '')
              + ' — cash, not a balance'}
          />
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
      ) : (
        <div className={styles.ledgerWrap}>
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
                <th scope="col" className={styles.ledgerNum}>Debit (₹)</th>
                <th scope="col" className={styles.ledgerNum}>Credit (₹)</th>
                <th scope="col" className={styles.ledgerNum}>Balance (₹)</th>
                {canEdit && <th scope="col"><span className={styles.srOnly}>Delete</span></th>}
              </tr>
            </thead>
            <tbody>
              {statement.rows.map((r) => (
                <tr key={r.key} className={r.first ? styles.ledgerFirst : undefined}>
                  <td className={styles.ledgerDate}>{r.first ? formatDate(r.entry.entry_date) : ''}</td>
                  <td>
                    <span className={r.first ? styles.dealName : undefined}>{r.particulars}</span>
                    {r.first && r.entry.note && <div className={styles.ledgerNote}>{r.entry.note}</div>}
                  </td>
                  <td className={styles.muted}>{r.voucher}</td>
                  <td className={styles.muted}>{r.reference ?? ''}</td>
                  <td className={styles.ledgerNum}>{r.debit ? money(r.debit) : ''}</td>
                  <td className={styles.ledgerNum}>{r.credit ? money(r.credit) : ''}</td>
                  <td className={styles.ledgerNum}>{balance(r.balance)}</td>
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
                <td className={styles.ledgerNum}>{money(statement.totalDebit)}</td>
                <td className={styles.ledgerNum}>{money(statement.totalCredit)}</td>
                <td />{canEdit && <td />}
              </tr>
              {/* Carried down on the lighter side, so the two columns agree. */}
              <tr>
                <td /><td colSpan={3}>Closing balance c/d</td>
                <td className={styles.ledgerNum}>{statement.closing < 0 ? money(-statement.closing) : ''}</td>
                <td className={styles.ledgerNum}>{statement.closing > 0 ? money(statement.closing) : ''}</td>
                <td className={styles.ledgerNum}>{balance(statement.closing)}</td>
                {canEdit && <td />}
              </tr>
              <tr className={styles.ledgerTally}>
                <td /><td colSpan={3} />
                <td className={styles.ledgerNum}>{money(statement.tally)}</td>
                <td className={styles.ledgerNum}>{money(statement.tally)}</td>
                <td />{canEdit && <td />}
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      <p className={styles.ledgerFoot}>
        Debit is what {voice === 'first' ? 'you owe' : `${partnerName} owes`} ESV and what ESV has paid out.
        Credit is fees earned and money received. A Dr balance is owed to ESV; a Cr balance is owed
        to {voice === 'first' ? 'you' : partnerName}. Fees are entered when they are paid or set off, so
        any not yet settled appear only under &ldquo;Earnings still owed&rdquo;.
      </p>
    </section>
  )
}

function Balance({ label, value, hint, accent }: {
  label: string; value: number; hint?: string; accent?: boolean
}) {
  return (
    <div className={styles.ledgerBalance}>
      <span className={styles.ledgerBalanceLabel}>{label}</span>
      <span className={accent ? styles.ledgerBalanceAccent : styles.ledgerBalanceValue}>{inr(value)}</span>
      {hint && <span className={styles.ledgerBalanceHint}>{hint}</span>}
    </div>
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
  return n.toLocaleString('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 })
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
}
