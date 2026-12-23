'use client'

import { useState } from 'react'
import Avatar from '@/app/_components/Avatar'
import styles from './board.module.css'

type Person = { id: string; name: string; photo_url: string | null }

/** Who is on an entry. Opened from the card, the list and the entry itself; also asks for someone
    when an entry with nobody on it is moved, and then lets the move carry on. */
export default function AssignDialog({ title, assigned, people, meId, movingTo, onAdd, onRemove, onClose }: {
  title: string
  assigned: string[]
  people: Person[]
  meId?: string
  /** Set when a move is waiting on this: picking one person finishes it. */
  movingTo?: string | null
  onAdd: (userId: string) => void
  onRemove: (userId: string) => void
  onClose: () => void
}) {
  const [query, setQuery] = useState('')
  const q = query.trim().toLowerCase()
  const shown = people
    .filter((p) => !q || p.name.toLowerCase().includes(q))
    .sort((a, b) => Number(b.id === meId) - Number(a.id === meId) || a.name.localeCompare(b.name))

  return (
    <div className={`${styles.overlay} ${styles.overlayTop}`} onMouseDown={(e) => e.target === e.currentTarget && onClose()}
         onKeyDown={(e) => { if (e.key === 'Escape') onClose() }}>
      <div className={`${styles.modal} ${styles.assignModal}`} role="dialog" aria-modal="true" aria-label={`Assign ${title}`}>
        <div className={styles.dialogTitle}>{movingTo ? 'Who is taking this?' : 'Assign'}</div>
        <p className={styles.dialogSub}>
          {movingTo ? <>Pick someone for <strong>{title}</strong> and it will move to {movingTo}.</> : <strong>{title}</strong>}
        </p>
        <input className={styles.input} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search people" aria-label="Search people" autoFocus />
        <div className={styles.personList}>
          {shown.map((p) => {
            const on = assigned.includes(p.id)
            return (
              <button key={p.id} type="button" className={`${styles.personRow} ${on ? styles.personRowOn : ''}`} aria-pressed={on}
                      onClick={() => (on ? onRemove(p.id) : onAdd(p.id))}>
                <Avatar name={p.name} photoUrl={p.photo_url} size="sm" />
                <span className={styles.personName}>{p.name}{p.id === meId && <span className={styles.personYou}> (you)</span>}</span>
                <span className={styles.personMark} aria-hidden="true">{on ? '✓' : '+'}</span>
              </button>
            )
          })}
          {shown.length === 0 && <div className={styles.emptyCol}>Nobody by that name</div>}
        </div>
        <div className={styles.modalActions}>
          <button type="button" className={movingTo ? styles.cancelBtn : styles.submitBtn} onClick={onClose}>{movingTo ? 'Cancel' : 'Done'}</button>
        </div>
      </div>
    </div>
  )
}
