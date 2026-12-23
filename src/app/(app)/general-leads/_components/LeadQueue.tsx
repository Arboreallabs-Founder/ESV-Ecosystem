'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { describeError } from '@/lib/client-errors'
import { closeGeneralLead, convertGeneralLead, raiseGeneralLeadFor } from '@/app/actions/general-leads'
import { GENERAL_LEAD_KINDS, GENERAL_LEAD_KIND_META } from '@/lib/types'
import type { GeneralLead, GeneralLeadKind, GeneralLeadStatus } from '@/lib/types'
import { formatDateTimeIst } from '@/lib/format-datetime'
import FilterTabs from '@/app/_components/FilterTabs'
import { WikiButton } from '@/app/_components/WikiPanel'
import styles from '../general-leads.module.css'

const TABS: Array<{ value: GeneralLeadStatus; label: string }> = [
  { value: 'open', label: 'New' }, { value: 'converted', label: 'Converted' }, { value: 'closed', label: 'Closed' },
]
const EMPTY: Record<GeneralLeadStatus, string> = {
  open: 'Nothing waiting. A lead a partner sends arrives here.',
  converted: 'Nothing converted yet.',
  closed: 'Nothing closed yet.',
}
type Dialog = { type: 'convert' | 'close'; lead: GeneralLead } | { type: 'raise' } | null

export default function LeadQueue({ leads, ready, partners, people }: {
  leads: GeneralLead[]
  ready: boolean
  partners: Array<{ id: string; name: string }>
  people: Array<{ id: string; name: string }>
}) {
  const [tab, setTab] = useState<GeneralLeadStatus>('open')
  const [dialog, setDialog] = useState<Dialog>(null)
  const shown = leads.filter((l) => l.status === tab)

  return (
    <div>
      <header className={styles.header}>
        <div>
          <div className={styles.titleRow}>
            <h1 className={styles.pageTitle}>General leads</h1>
            <WikiButton sectionKey="generalLeads" />
          </div>
          <p className={styles.pageSub}>Anything a partner sends us that is not yet a company, an investor or a project. Turn each one into what it needs to be.</p>
        </div>
        {ready && <button className={styles.ghostBtn} onClick={() => setDialog({ type: 'raise' })}>+ Add for a partner</button>}
      </header>

      {!ready && <div className={styles.error}>General leads needs its database migration (20261223075532) before it can be used.</div>}

      <FilterTabs
        tabs={TABS.map((t) => ({ ...t, count: leads.filter((l) => l.status === t.value).length }))}
        value={tab}
        onChange={(v) => setTab(v as GeneralLeadStatus)}
      />

      {shown.length === 0 ? <div className={styles.empty}>{EMPTY[tab]}</div> : (
        <div className={styles.list}>
          {shown.map((l) => (
            <article key={l.id} className={styles.card}>
              <div className={styles.cardHead}>
                <span className={styles.partner}>{partners.find((p) => p.id === l.partner_id)?.name ?? 'Partner'}</span>
                <span className={styles.meta}>{formatDateTimeIst(l.created_at)}</span>
              </div>
              <p className={styles.body}>{l.body}</p>
              {l.status === 'open' && (
                <div className={styles.actions}>
                  <button className={styles.primaryBtn} onClick={() => setDialog({ type: 'convert', lead: l })}>Convert</button>
                  <button className={styles.ghostBtn} onClick={() => setDialog({ type: 'close', lead: l })}>Close with a reply</button>
                </div>
              )}
              {l.status === 'converted' && l.converted_to && (
                <p className={styles.reply}>
                  {GENERAL_LEAD_KIND_META[l.converted_to].label}:{' '}
                  {l.converted_link ? <Link href={l.converted_link} className={styles.link}>{l.converted_name}</Link> : l.converted_name}
                  {l.handler?.name && ` · by ${l.handler.name}`}
                </p>
              )}
              {l.status === 'closed' && (
                <p className={styles.reply}><strong>Reply:</strong> {l.reply}{l.handler?.name && ` · by ${l.handler.name}`}</p>
              )}
            </article>
          ))}
        </div>
      )}

      {dialog && <LeadDialog dialog={dialog} partners={partners} people={people} onClose={() => setDialog(null)} />}
    </div>
  )
}

function LeadDialog({ dialog, partners, people, onClose }: {
  dialog: NonNullable<Dialog>
  partners: Array<{ id: string; name: string }>
  people: Array<{ id: string; name: string }>
  onClose: () => void
}) {
  const router = useRouter()
  const [kind, setKind] = useState<GeneralLeadKind>('company')
  const [name, setName] = useState('')
  const [person, setPerson] = useState('')
  const [partner, setPartner] = useState('')
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    start(async () => {
      try {
        if (dialog.type === 'convert') await convertGeneralLead({ id: dialog.lead.id, kind, name, assigneeId: person || null })
        else if (dialog.type === 'close') await closeGeneralLead(dialog.lead.id, text)
        else await raiseGeneralLeadFor(partner, text)
        onClose()
        router.refresh()
      } catch (err) { setError(describeError(err).message) }
    })
  }

  const title = { convert: 'Convert this lead', close: 'Close with a reply', raise: 'Add a lead for a partner' }[dialog.type]
  const action = { convert: 'Convert', close: 'Send reply and close', raise: 'Add lead' }[dialog.type]

  return (
    // onMouseDown, so a drag that ends on the backdrop does not throw away what was typed.
    <div className={styles.overlay} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form className={styles.modal} onSubmit={submit} role="dialog" aria-modal="true" aria-label={title}>
        <h2 className={styles.modalTitle}>{title}</h2>
        {dialog.type !== 'raise' && <p className={styles.quote}>{dialog.lead.body}</p>}

        {dialog.type === 'convert' && (
          <>
            <div className={styles.kinds} role="radiogroup" aria-label="What it becomes">
              {GENERAL_LEAD_KINDS.map((k) => (
                <label key={k} className={`${styles.kind} ${kind === k ? styles.kindOn : ''}`}>
                  <input type="radio" name="kind" checked={kind === k} onChange={() => setKind(k)} />
                  <span>
                    <span className={styles.kindLabel}>{GENERAL_LEAD_KIND_META[k].label}</span>
                    <span className={styles.kindHint}>{GENERAL_LEAD_KIND_META[k].hint}</span>
                  </span>
                </label>
              ))}
            </div>
            <label className={styles.field}>
              <span className={styles.label}>{GENERAL_LEAD_KIND_META[kind].nameLabel}</span>
              <input className={styles.input} value={name} onChange={(e) => setName(e.target.value)} required autoFocus />
            </label>
            {kind === 'task' && (
              <label className={styles.field}>
                <span className={styles.label}>Who picks it up</span>
                <select className={styles.input} value={person} onChange={(e) => setPerson(e.target.value)} required>
                  <option value="">Choose someone</option>
                  {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </label>
            )}
          </>
        )}

        {dialog.type === 'raise' && (
          <label className={styles.field}>
            <span className={styles.label}>Which partner</span>
            <select className={styles.input} value={partner} onChange={(e) => setPartner(e.target.value)} required>
              <option value="">Choose a partner</option>
              {partners.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
        )}
        {dialog.type !== 'convert' && (
          <label className={styles.field}>
            <span className={styles.label}>{dialog.type === 'close' ? 'Your reply (the partner sees this)' : 'The lead'}</span>
            <textarea className={styles.textarea} rows={4} maxLength={4000} value={text} onChange={(e) => setText(e.target.value)} required />
          </label>
        )}

        {error && <div className={styles.error} role="alert">{error}</div>}
        <div className={styles.modalActions}>
          <button type="button" className={styles.ghostBtn} onClick={onClose}>Cancel</button>
          <button className={styles.primaryBtn} disabled={pending}>{pending ? 'Saving…' : action}</button>
        </div>
      </form>
    </div>
  )
}
