'use client'

import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useRouter } from 'next/navigation'
import { searchPages, type NavPage } from '@/lib/nav'
import styles from '@/app/app-shell.module.css'

/** Type a few letters, press Enter. Opened with Ctrl K or the field in the top bar. */
export default function GoToPage({ pages, onClose }: {
  pages: { page: NavPage; area: string }[]
  onClose: () => void
}) {
  const router = useRouter()
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState(0)
  const listRef = useRef<HTMLUListElement>(null)
  const hits = searchPages(query, pages)

  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [selected, query])

  function go(page: NavPage) {
    onClose()
    router.push(page.href)
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Escape') { e.preventDefault(); onClose() }
    // The field is the only stop, so Tab has nowhere to go but behind the dialog.
    if (e.key === 'Tab') e.preventDefault()
    if (hits.length === 0) return
    if (e.key === 'ArrowDown') { e.preventDefault(); setSelected((i) => (i + 1) % hits.length) }
    if (e.key === 'ArrowUp') { e.preventDefault(); setSelected((i) => (i + hits.length - 1) % hits.length) }
    if (e.key === 'Enter') { e.preventDefault(); go(hits[selected].page) }
  }

  return createPortal(
    <div className={styles.goScrim} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className={styles.goBox} role="dialog" aria-modal="true" aria-label="Go to a page">
        <input
          autoFocus
          className={styles.goInput}
          role="combobox"
          aria-expanded="true"
          aria-controls="go-results"
          aria-activedescendant={hits.length > 0 ? `go-${selected}` : undefined}
          aria-label="Page name"
          placeholder="Type a page name"
          autoComplete="off"
          value={query}
          onChange={(e) => { setQuery(e.target.value); setSelected(0) }}
          onKeyDown={onKeyDown}
        />
        <ul ref={listRef} id="go-results" className={styles.goList} role="listbox" aria-label="Pages">
          {hits.map(({ page, note }, i) => (
            <li
              key={page.href}
              id={`go-${i}`}
              role="option"
              aria-selected={i === selected}
              className={styles.goItem}
              onMouseMove={() => setSelected(i)}
              onClick={() => go(page)}
            >
              {page.label}
              {note && <span className={styles.goNote}>{note}</span>}
            </li>
          ))}
          {hits.length === 0 && <li className={styles.goNone}>No page matches that.</li>}
        </ul>
      </div>
    </div>,
    document.body,
  )
}
