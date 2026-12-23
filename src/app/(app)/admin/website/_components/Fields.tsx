'use client'

import { useId, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { UPLOAD, uploadPath, type Block, type Photo } from '@/lib/website/content'
import styles from '../website.module.css'

export function Field({ label, hint, children, htmlFor }: { label: string; hint?: string; children: React.ReactNode; htmlFor?: string }) {
  return (
    <div className={styles.field}>
      <label className={styles.label} htmlFor={htmlFor}>{label}</label>
      {children}
      {hint && <p className={styles.fieldHint}>{hint}</p>}
    </div>
  )
}
export function Text({ label, value, onChange, hint, type = 'text', placeholder }: {
  label: string; value: string | undefined; onChange: (v: string) => void; hint?: string; type?: string; placeholder?: string
}) {
  const id = useId()
  return (
    <Field label={label} hint={hint} htmlFor={id}>
      <input id={id} type={type} className={styles.input} value={value ?? ''} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
    </Field>
  )
}
export function Area({ label, value, onChange, rows, hint }: { label: string; value: string | undefined; onChange: (v: string) => void; rows: number; hint?: string }) {
  const id = useId()
  return (
    <Field label={label} hint={hint} htmlFor={id}>
      <textarea id={id} className={styles.input} rows={rows} value={value ?? ''} onChange={(e) => onChange(e.target.value)} />
    </Field>
  )
}
export function Select({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[] }) {
  const id = useId()
  return (
    <Field label={label} htmlFor={id}>
      <select id={id} className={styles.input} value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </Field>
  )
}
export function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return <label className={styles.toggle}><input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} /><span>{label}</span></label>
}

/** One point per line. */
export function Lines({ label, value, onChange, rows = 4 }: { label: string; value: string[]; onChange: (v: string[]) => void; rows?: number }) {
  return <Area label={label} hint="One point per line." rows={rows} value={value.join('\n')} onChange={(t) => onChange(t.split('\n'))} />
}

export function Pairs({ label, value, onChange, names, add }: {
  label: string; value: [string, string][]; onChange: (v: [string, string][]) => void; names: [string, string]; add: string
}) {
  const set = (i: number, k: 0 | 1, v: string) => onChange(value.map((p, n) => (n === i ? (k ? [p[0], v] : [v, p[1]]) : p)))
  return (
    <Field label={label}>
      {value.map((p, i) => (
        <div key={i} className={styles.pair}>
          <input className={styles.input} aria-label={names[0]} placeholder={names[0]} value={p[0]} onChange={(e) => set(i, 0, e.target.value)} />
          <input className={styles.input} aria-label={names[1]} placeholder={names[1]} value={p[1]} onChange={(e) => set(i, 1, e.target.value)} />
          <button type="button" className={styles.dropBtn} aria-label={`Remove ${p[0] || 'row'}`} onClick={() => onChange(value.filter((_, n) => n !== i))}>×</button>
        </div>
      ))}
      <button type="button" className={styles.addBtn} onClick={() => onChange([...value, ['', '']])}>+ {add}</button>
    </Field>
  )
}

/** Headed sections of a story. Paragraphs are split by an empty line. */
export function Blocks({ value, onChange }: { value: Block[]; onChange: (v: Block[]) => void }) {
  const set = (i: number, p: Partial<Block>) => onChange(value.map((b, n) => (n === i ? { ...b, ...p } : b)))
  const move = (i: number, by: number) => {
    const next = [...value]
    ;[next[i], next[i + by]] = [next[i + by], next[i]]
    onChange(next)
  }
  return (
    <Field label="Sections" hint="For a link in the text, write [the words](https://the-address).">
      {value.map((b, i) => (
        <div key={i} className={styles.group}>
          <Text label="Heading" value={b.h} onChange={(h) => set(i, { h })} />
          <Area label="Text" rows={5} hint="Leave an empty line between paragraphs." value={(b.p ?? []).join('\n\n')} onChange={(t) => set(i, { p: t.split('\n\n') })} />
          <Lines label="Bullet points (optional)" rows={2} value={b.list ?? []} onChange={(list) => set(i, { list })} />
          <div className={styles.actions}>
            {i > 0 && <button type="button" className={styles.linkBtn} onClick={() => move(i, -1)}>Move up</button>}
            {i < value.length - 1 && <button type="button" className={styles.linkBtn} onClick={() => move(i, 1)}>Move down</button>}
            <button type="button" className={styles.linkBtn} onClick={() => onChange(value.filter((_, n) => n !== i))}>Remove section</button>
          </div>
        </div>
      ))}
      <button type="button" className={styles.addBtn} onClick={() => onChange([...value, { h: '', p: [''] }])}>+ Add a section</button>
    </Field>
  )
}

// ── Photos ───────────────────────────────────────────────────────────────────

export type PhotoContext = { folder: 'events' | 'careers'; siteUrl: string; uploads: Record<string, string>; orgId: string }
const MAX_SIDE = 1600

/** Shrunk in the browser first: a phone photo is far bigger than the site needs. */
async function upload(file: File, orgId: string): Promise<{ photo: string; size: [number, number]; url: string }> {
  let bitmap: ImageBitmap
  try { bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }) } catch {
    throw new Error('This browser cannot read that file. Use a JPG or PNG.')
  }
  const k = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * k); canvas.height = Math.round(bitmap.height * k)
  const g = canvas.getContext('2d')!
  g.fillStyle = '#fff'   // a see-through PNG becomes a JPEG on white, not on black
  g.fillRect(0, 0, canvas.width, canvas.height)
  g.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.92))
  if (!blob) throw new Error('That photo could not be prepared. Try another one.')
  const path = `${orgId}/${crypto.randomUUID()}.jpg`
  const { error } = await createClient().storage.from('website-media').upload(path, blob, { contentType: 'image/jpeg' })
  if (error) throw new Error('The photo did not upload. Try again.')
  return { photo: UPLOAD + path, size: [canvas.width, canvas.height], url: URL.createObjectURL(blob) }
}

export function PhotoField({ label, value, onChange, ctx, onRemove }: {
  label: string; value: Photo; onChange: (p: Partial<Photo>) => void; ctx: PhotoContext; onRemove?: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [local, setLocal] = useState<Record<string, string>>({})
  const src = !value.photo ? null : local[value.photo] ?? (uploadPath(value.photo) ? ctx.uploads[value.photo] : `${ctx.siteUrl}/assets/${ctx.folder}/${value.photo}.webp`)

  async function pick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setError(''); setBusy(true)
    try {
      const up = await upload(file, ctx.orgId)
      setLocal((l) => ({ ...l, [up.photo]: up.url }))
      onChange({ photo: up.photo, size: up.size })
    } catch (err) { setError(err instanceof Error ? err.message : 'The photo did not upload. Try again.') }
    setBusy(false)
  }

  return (
    <Field label={label}>
      <div className={styles.photo}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {src ? <img src={src} alt="" className={styles.photoImg} /> : <div className={styles.photoImg} />}
        <div className={styles.photoSide}>
          <div className={styles.actions}>
            <label className={styles.pickBtn}>
              {busy ? 'Uploading…' : value.photo ? 'Replace' : 'Choose a photo'}
              <input type="file" accept="image/*" onChange={pick} disabled={busy} className={styles.file} />
            </label>
            {onRemove && <button type="button" className={styles.linkBtn} onClick={onRemove}>Remove</button>}
          </div>
          <input className={styles.input} aria-label="What the photo shows" placeholder="What the photo shows" value={value.alt} onChange={(e) => onChange({ alt: e.target.value })} />
          <p className={styles.fieldHint}>Read aloud to people who cannot see it.</p>
        </div>
      </div>
      {error && <p className={styles.error} role="alert">{error}</p>}
    </Field>
  )
}

export function Photos({ label, value, onChange, ctx }: { label: string; value: Photo[]; onChange: (v: Photo[]) => void; ctx: PhotoContext }) {
  return (
    <>
      {value.map((p, i) => (
        <PhotoField key={i} label={`${label} ${i + 1}`} value={p} ctx={ctx}
          onChange={(c) => onChange(value.map((o, n) => (n === i ? { ...o, ...c } : o)))}
          onRemove={() => onChange(value.filter((_, n) => n !== i))} />
      ))}
      {value.length < 4 && <button type="button" className={`${styles.addBtn} ${styles.addPhoto}`} onClick={() => onChange([...value, { photo: '', alt: '', size: [0, 0] }])}>+ Add a photo to the story</button>}
    </>
  )
}
