'use client'

import { useState } from 'react'
import styles from '../expense.module.css'

// ─── Formatting (Indian grouping, lakh and crore) ──────────────────────────
const fmt0 = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 })
const fmt2 = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** ₹1,12,29,999. Losses in parentheses: (₹1,28,177). */
export function inr(n: number, decimals: 0 | 2 = 0): string {
  const v = Number.isFinite(n) ? n : 0
  const s = `₹${(decimals ? fmt2 : fmt0).format(Math.abs(v))}`
  return v < 0 && Math.round(Math.abs(v)) > 0 ? `(${s})` : s
}

/** ₹82.0 L, ₹1.12 Cr; below a lakh, the full figure. */
export function inrShort(n: number): string {
  const v = Number.isFinite(n) ? n : 0, a = Math.abs(v)
  const s = a >= 1e7 ? `₹${(a / 1e7).toFixed(2)} Cr` : a >= 1e5 ? `₹${(a / 1e5).toFixed(1)} L` : `₹${fmt0.format(a)}`
  return v < 0 && a >= 0.5 ? `(${s})` : s
}

export function pct(n: number, decimals = 0): string {
  return `${(Number.isFinite(n) ? n * 100 : 0).toFixed(decimals)}%`
}

export function hrs(n: number): string {
  return Number.isInteger(Math.round(n * 100) / 100) ? fmt0.format(n) : fmt2.format(n)
}

// ─── Inputs ────────────────────────────────────────────────────────────────
/**
 * A number field that keeps what is typed (so "0." or a cleared box doesn't jump) and reports the
 * number. percent: shown as 40, stored as 0.40. nullable: an empty box is null.
 */
export function NumInput({ value, onChange, percent, nullable, min, step, label, width, disabled }: {
  value: number | null
  onChange: (v: number | null) => void
  percent?: boolean
  nullable?: boolean
  min?: number
  step?: number
  label: string
  width?: string
  disabled?: boolean
}) {
  const shown = (v: number | null) => (v == null ? '' : String(percent ? Math.round(v * 1e6) / 1e4 : v))
  const [text, setText] = useState(shown(value))
  // The value changed from outside (another field, an import): show it, unless it is what's typed.
  const [seen, setSeen] = useState(value)
  if (seen !== value) {
    setSeen(value)
    const parsed = text.trim() === '' ? null : Number(text)
    const typed = parsed == null ? null : percent ? parsed / 100 : parsed
    if (typed !== value) setText(shown(value))
  }
  return (
    <span className={styles.numWrap} style={width ? { width } : undefined}>
      <input
        className={styles.numInput}
        type="number"
        inputMode="decimal"
        aria-label={label}
        value={text}
        min={min}
        step={step ?? 'any'}
        disabled={disabled}
        onChange={(e) => {
          setText(e.target.value)
          const t = e.target.value.trim()
          if (t === '') { onChange(nullable ? null : 0); return }
          const n = Number(t)
          if (Number.isFinite(n)) onChange(percent ? n / 100 : n)
        }}
      />
      {percent && <span className={styles.numSuffix}>%</span>}
    </span>
  )
}

// ─── Display ───────────────────────────────────────────────────────────────
/** Change against the prior period: green when it's good (lower for costs, higher for revenue). */
export function Change({ value, goodWhen }: { value: number | null; goodWhen: 'lower' | 'higher' }) {
  if (value == null) return <span className={styles.changeNone}>No prior period</span>
  const good = goodWhen === 'lower' ? value < 0 : value > 0
  const arrow = value > 0 ? '▲' : value < 0 ? '▼' : '·'
  return (
    <span className={good ? styles.changeGood : value === 0 ? styles.changeNone : styles.changeBad}>
      {arrow} {pct(Math.abs(value), 1)} vs prior year
    </span>
  )
}

export function Tile({ label, value, sub, children, accent }: { label: string; value: string; sub?: string; children?: React.ReactNode; accent?: 'active' | 'passive' }) {
  return (
    <div className={`${styles.tile} ${accent === 'active' ? styles.tileActive : accent === 'passive' ? styles.tilePassive : ''}`}>
      <div className={styles.tileLabel}>{label}</div>
      <div className={styles.tileValue}>{value}</div>
      {sub && <div className={styles.tileSub}>{sub}</div>}
      {children}
    </div>
  )
}

export function Warning({ children }: { children: React.ReactNode }) {
  return <div className={styles.warning} role="note">{children}</div>
}

/** A ring split into parts, for active vs passive hours. */
export function Donut({ parts, size = 132 }: { parts: Array<{ value: number; color: string; label: string }>; size?: number }) {
  const total = parts.reduce((s, p) => s + Math.max(0, p.value), 0)
  const r = 15.9155, c = 2 * Math.PI * r
  let offset = 0
  return (
    <svg viewBox="0 0 42 42" width={size} height={size} role="img" aria-label={parts.map((p) => `${p.label} ${total ? pct(p.value / total) : '0%'}`).join(', ')}>
      <circle cx="21" cy="21" r={r} fill="none" stroke="var(--color-border)" strokeWidth="6" opacity="0.35" />
      {total > 0 && parts.map((p) => {
        const len = (Math.max(0, p.value) / total) * c
        const el = <circle key={p.label} cx="21" cy="21" r={r} fill="none" stroke={p.color} strokeWidth="6"
                           strokeDasharray={`${len} ${c - len}`} strokeDashoffset={-offset} transform="rotate(-90 21 21)" />
        offset += len
        return el
      })}
    </svg>
  )
}
