'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { createPipeline, deletePipeline, setPipelineHidden, setPipelinePinned } from '@/app/actions/pipelines'
import { alertError } from '@/lib/client-errors'
import type { Pipeline } from '@/lib/types'
import styles from '../pipelines.module.css'

export default function PipelineList({ pipelines: initial, canManage, newCounts = {}, pinnedIds = [], hiddenIds = [] }: { pipelines: Pipeline[]; canManage: boolean; newCounts?: Record<string, number>; pinnedIds?: string[]; hiddenIds?: string[] }) {
  const router = useRouter()
  const [pipelines, setPipelines] = useState(initial)
  const [pins, setPins] = useState(() => new Set(pinnedIds))
  const [, startPinTransition] = useTransition()
  // Pinned first; otherwise the usual order.
  const ordered = [...pipelines].sort((a, b) => Number(pins.has(b.id)) - Number(pins.has(a.id)))
  function togglePin(id: string) {
    const pin = !pins.has(id)
    const set = (on: boolean) => setPins((prev) => { const n = new Set(prev); if (on) n.add(id); else n.delete(id); return n })
    set(pin)
    startPinTransition(async () => {
      try { await setPipelinePinned(id, pin) } catch (err) { set(!pin); alertError(err) }
    })
  }
  const [hidden, setHidden] = useState(() => new Set(hiddenIds))
  const [showHidden, setShowHidden] = useState(false)
  const shown = ordered.filter((p) => !hidden.has(p.id))
  const tucked = ordered.filter((p) => hidden.has(p.id))
  function toggleHidden(id: string) {
    const hide = !hidden.has(id)
    const set = (on: boolean) => setHidden((prev) => { const n = new Set(prev); if (on) n.add(id); else n.delete(id); return n })
    set(hide)
    startPinTransition(async () => {
      // The refresh brings the number in the menu into line.
      try { await setPipelineHidden(id, hide); router.refresh() } catch (err) { set(!hide); alertError(err) }
    })
  }
  const [showAdd, setShowAdd] = useState(false)
  const [name, setName] = useState('')
  const [desc, setDesc] = useState('')
  const [error, setError] = useState('')
  const [isPending, startTransition] = useTransition()

  const [deleteTarget, setDeleteTarget] = useState<Pipeline | null>(null)
  const [deleteConfirm, setDeleteConfirm] = useState('')
  const [deleteError, setDeleteError] = useState('')
  const [isDeleting, startDeleteTransition] = useTransition()

  function handleCreate(e: React.FormEvent) {
    e.preventDefault()
    if (!name.trim()) return
    setError('')
    startTransition(async () => {
      try {
        const id = await createPipeline(name, desc)
        setShowAdd(false)
        setName(''); setDesc('')
        router.push(`/pipelines/${id}`)
      } catch (err) {
        setError(String(err))
      }
    })
  }

  function openDelete(e: React.MouseEvent, p: Pipeline) {
    e.preventDefault()
    e.stopPropagation()
    setDeleteTarget(p)
    setDeleteConfirm('')
    setDeleteError('')
  }

  function handleDelete(e: React.FormEvent) {
    e.preventDefault()
    if (!deleteTarget) return
    setDeleteError('')
    startDeleteTransition(async () => {
      try {
        await deletePipeline(deleteTarget.id)
        setPipelines((prev) => prev.filter((p) => p.id !== deleteTarget.id))
        setDeleteTarget(null)
      } catch (err) {
        setDeleteError(String(err))
      }
    })
  }

  const card = (p: Pipeline) => (
    <div key={p.id} className={styles.cardWrapper}>
      <Link href={`/pipelines/${p.id}`} className={styles.card}>
        <div className={styles.cardName}>{p.name}</div>
        {p.description && <div className={styles.cardDesc}>{p.description}</div>}
        <div className={styles.cardMeta}>
          <span className={styles.metaItem}>{p.stages.length} stage{p.stages.length !== 1 ? 's' : ''}</span>
          <span className={styles.metaItem}>{p.entry_count} entr{p.entry_count !== 1 ? 'ies' : 'y'}</span>
          {newCounts[p.id] > 0 && <span className={styles.metaNew}>{newCounts[p.id]} new</span>}
        </div>
        <div className={styles.stageRow}>
          {p.stages.slice(0, 5).map((s) => (
            <span key={s.id} className={styles.stageChip} style={{ background: `${s.color}22`, color: s.color, borderColor: `${s.color}44` }}>
              {s.name}
            </span>
          ))}
          {p.stages.length > 5 && <span className={styles.stageMore}>+{p.stages.length - 5}</span>}
        </div>
      </Link>
      <div className={styles.cardTools}>
      <button type="button" className={`${styles.toolBtn} ${pins.has(p.id) ? styles.toolBtnOn : ''}`} aria-pressed={pins.has(p.id)}
              onClick={() => togglePin(p.id)} title={pins.has(p.id) ? 'Unpin' : 'Pin to the top of your list'} aria-label={`${pins.has(p.id) ? 'Unpin' : 'Pin'} ${p.name}`}>
        <svg width="15" height="15" viewBox="0 0 24 24" fill={pins.has(p.id) ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M9 3h6l-1 7 4 4H6l4-4-1-7Z" /><path d="M12 14v7" />
        </svg>
      </button>
      <button type="button" className={styles.toolBtn} onClick={() => toggleHidden(p.id)}
              title={hidden.has(p.id) ? 'Show in your list' : 'Hide from your list'} aria-label={`${hidden.has(p.id) ? 'Show' : 'Hide'} ${p.name}`}>
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" />{!hidden.has(p.id) && <path d="M4 4l16 16" />}
        </svg>
      </button>
      {canManage && (
        <button className={`${styles.toolBtn} ${styles.toolBtnDanger}`} onClick={(e) => openDelete(e, p)} title="Delete pipeline">
          ✕
        </button>
      )}
      </div>
    </div>
  )

  return (
    <div className={styles.page}>
      <div className={styles.header}>
        <div>
          <div className={styles.pageTitle}>Pipelines</div>
          <div className={styles.pageSub}>{shown.length} pipeline{shown.length !== 1 ? 's' : ''}{tucked.length > 0 && `, ${tucked.length} hidden`}</div>
        </div>
        {canManage && (
          <button className={styles.addBtn} onClick={() => setShowAdd(true)}>+ New Pipeline</button>
        )}
      </div>

      {pipelines.length === 0 ? (
        <div className={styles.empty}>
          No pipelines yet. Create one to start collecting form submissions.
        </div>
      ) : (
        <div className={styles.grid}>
          {shown.map(card)}
        </div>
      )}
      {pipelines.length > 0 && shown.length === 0 && <div className={styles.empty}>You have hidden every pipeline.</div>}
      {tucked.length > 0 && (
        <>
          <button type="button" className={styles.hiddenToggle} aria-expanded={showHidden} onClick={() => setShowHidden(!showHidden)}>
            {showHidden ? 'Put hidden pipelines away' : `Show ${tucked.length} hidden`}
          </button>
          {showHidden && <div className={`${styles.grid} ${styles.gridHidden}`}>{tucked.map(card)}</div>}
        </>
      )}

      {showAdd && (
        <div className={styles.overlay} onMouseDown={(e) => e.target === e.currentTarget && setShowAdd(false)}>
          <div className={styles.modal} onMouseDown={(e) => e.stopPropagation()}>
            <div className={styles.modalTitle}>New Pipeline</div>
            <form onSubmit={handleCreate}>
              <div className={styles.field}>
                <label className={styles.label}>Name *</label>
                <input className={styles.input} value={name} onChange={(e) => setName(e.target.value)} required autoFocus placeholder="e.g. Deal Intake" />
              </div>
              <div className={styles.field}>
                <label className={styles.label}>Description</label>
                <textarea className={styles.textarea} value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="What kinds of submissions does this track?" rows={3} />
              </div>
              {error && <p className={styles.errorMsg}>{error}</p>}
              <div className={styles.modalActions}>
                <button type="button" className={styles.cancelBtn} onClick={() => setShowAdd(false)}>Cancel</button>
                <button type="submit" className={styles.submitBtn} disabled={isPending}>{isPending ? 'Creating…' : 'Create Pipeline'}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {deleteTarget && (
        <div className={styles.overlay} onMouseDown={(e) => e.target === e.currentTarget && !isDeleting && setDeleteTarget(null)}>
          <div className={styles.modal} onMouseDown={(e) => e.stopPropagation()}>
            <div className={styles.modalTitle}>Delete Pipeline</div>
            <div className={styles.dangerBox}>
              <strong>This action is permanent and cannot be undone.</strong>
              <br /><br />
              Deleting <strong>{deleteTarget.name}</strong> will permanently destroy{' '}
              <strong>{deleteTarget.entry_count} deal{deleteTarget.entry_count !== 1 ? 's' : ''}</strong>,
              all stages, and all deal data inside it.
            </div>
            <form onSubmit={handleDelete}>
              <div className={styles.field}>
                <label className={styles.label}>Type <strong style={{ textTransform: 'none', letterSpacing: 0 }}>{deleteTarget.name}</strong> to confirm</label>
                <input
                  className={styles.input}
                  value={deleteConfirm}
                  onChange={(e) => setDeleteConfirm(e.target.value)}
                  placeholder={deleteTarget.name}
                  autoFocus
                  autoComplete="off"
                />
              </div>
              {deleteError && <p className={styles.errorMsg}>{deleteError}</p>}
              <div className={styles.modalActions}>
                <button type="button" className={styles.cancelBtn} onClick={() => setDeleteTarget(null)} disabled={isDeleting}>Cancel</button>
                <button
                  type="submit"
                  className={styles.deleteBtn}
                  disabled={isDeleting || deleteConfirm !== deleteTarget.name}
                >
                  {isDeleting ? 'Deleting…' : 'Delete Pipeline'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
