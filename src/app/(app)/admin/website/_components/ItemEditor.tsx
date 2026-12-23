'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import { previewWebsiteItem, saveWebsiteDraft } from '@/app/actions/website'
import { describeError } from '@/lib/client-errors'
import {
  blankItem, COLLECTIONS, COVERAGE_TYPES, eventEnds, eventWhen, POST_LINKS, problemsWith, sameItem, shortDate, startOf,
  type AnyItem, type Collection, type Photo, type Post, type PressItem, type SiteFiles, type UpcomingItem,
} from '@/lib/website/content'
import { Area, Blocks, Field, Lines, Pairs, PhotoField, Photos, Select, Text, Toggle, type PhotoContext } from './Fields'
import styles from '../website.module.css'

type Patch = (p: AnyItem) => void

export default function ItemEditor({ collection: c, id, item, isLive, files, team, uploads, siteUrl, orgId, onClose, onSaved }: {
  collection: Collection; id: string | null; item: AnyItem | null; isLive: boolean; files: SiteFiles
  team: { slug: string; name: string }[]; uploads: Record<string, string>; siteUrl: string; orgId: string
  onClose: () => void; onSaved: () => void
}) {
  const [first] = useState<AnyItem>(() => structuredClone(item ?? blankItem(c)))
  const [data, setData] = useState<AnyItem>(first)
  const [view, setView] = useState<'page' | 'list'>('list')
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const patch: Patch = (p) => setData((d) => ({ ...d, ...p }))
  const problems = problemsWith(c, data)
  const dirty = !sameItem(first, data)

  function close() {
    if (!dirty || window.confirm('Close without saving? What you changed will be lost.')) onClose()
  }
  function save() {
    setError(null)
    start(async () => {
      try { await saveWebsiteDraft({ collection: c, id, data }); onSaved() } catch (err) { setError(describeError(err).message) }
    })
  }

  const photo: PhotoContext | null = COLLECTIONS[c].folder ? { folder: COLLECTIONS[c].folder, siteUrl, uploads, orgId } : null
  const hasPage = c === 'past' || c === 'story'
  const title = `${id ? 'Edit' : 'New'} ${COLLECTIONS[c].one.toLowerCase()}`

  return (
    // onMouseDown, so a drag that ends on the backdrop does not throw away what was typed.
    <div className={styles.overlay} onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className={styles.editor} role="dialog" aria-modal="true" aria-label={title}>
        <header className={styles.editorHead}>
          <h2 className={styles.editorTitle}>{title}</h2>
          <button className={styles.closeBtn} onClick={close} aria-label="Close">×</button>
        </header>
        <div className={styles.editorBody}>
          <div className={styles.form}>
            {c === 'upcoming' && <UpcomingForm x={data as unknown as UpcomingItem} patch={patch} team={team} files={files} />}
            {c === 'past' && photo && <PastForm x={data} patch={patch} photo={photo} />}
            {c === 'story' && photo && <StoryForm x={data} patch={patch} photo={photo} byHand={isLive && !data.card} />}
            {c === 'opening' && <OpeningForm x={data} patch={patch} />}
            {c === 'press' && <PressForm x={data as unknown as PressItem} patch={patch} stories={files.press.stories} />}
          </div>
          <Preview collection={c} id={id} data={data} view={hasPage ? view : 'list'} siteUrl={siteUrl}
            tabs={hasPage ? <>
              <button type="button" className={view === 'list' ? styles.viewOn : styles.view} onClick={() => setView('list')}>In the list</button>
              <button type="button" className={view === 'page' ? styles.viewOn : styles.view} onClick={() => setView('page')}>Its own page</button>
            </> : null} />
        </div>
        <footer className={styles.editorFoot}>
          <p className={error ? styles.footError : styles.footNote} role={error ? 'alert' : undefined}>
            {error ?? (problems.length ? `Before it can be published: ${problems[0].charAt(0).toLowerCase()}${problems[0].slice(1)}${problems.length > 1 ? `, and ${problems.length - 1} more` : ''}.` : 'Ready to publish once saved.')}
          </p>
          <div className={styles.footActions}>
            <button className={styles.ghostBtn} onClick={close}>Cancel</button>
            <button className={styles.primaryBtn} onClick={save} disabled={pending || (!dirty && !!id)}>{pending ? 'Saving…' : 'Save draft'}</button>
          </div>
        </footer>
      </div>
    </div>
  )
}

/** The live page with the draft in it, drawn at desktop width and scaled to fit. Follows the form a moment behind. */
function Preview({ collection, id, data, view, siteUrl, tabs }: {
  collection: Collection; id: string | null; data: AnyItem; view: 'page' | 'list'; siteUrl: string; tabs: React.ReactNode
}) {
  const [html, setHtml] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [scale, setScale] = useState(0.5)
  const box = useRef<HTMLDivElement>(null), frame = useRef<HTMLIFrameElement>(null), lastView = useRef(view), scroll = useRef<number | null>(null)

  useEffect(() => {
    let stale = false
    const timer = setTimeout(async () => {
      try {
        const next = await previewWebsiteItem({ collection, id, data, view })
        if (stale) return
        // Typing keeps your place; switching page starts at the item again.
        scroll.current = lastView.current === view ? frame.current?.contentWindow?.scrollY ?? null : null
        lastView.current = view
        setHtml(next); setError(null)
      } catch (err) { if (!stale) setError(describeError(err).message) }
    }, 700)
    return () => { stale = true; clearTimeout(timer) }
  }, [collection, id, data, view])

  useEffect(() => {
    if (!box.current) return
    const ro = new ResizeObserver(([e]) => setScale(e.contentRect.width / 1200))
    ro.observe(box.current)
    return () => ro.disconnect()
  }, [])

  function settle() {
    const win = frame.current?.contentWindow
    if (!win) return
    const target = win.document.querySelector('[data-cms-focus]')
    win.scrollTo(0, scroll.current || (target ? target.getBoundingClientRect().top + win.scrollY - 240 : 0))
  }

  return (
    <div className={styles.preview}>
      <div className={styles.previewHead}><span>Preview</span><div className={styles.views}>{tabs}</div></div>
      <div className={styles.previewBox} ref={box}>
        {html
          // Same origin so it can be scrolled to the item; scripts stay off, and are stripped besides.
          ? <iframe ref={frame} title={`Preview on ${siteUrl}`} sandbox="allow-same-origin" srcDoc={html} onLoad={settle}
              style={{ width: 1200, height: `${100 / scale}%`, transform: `scale(${scale})` }} />
          : !error && <p className={styles.previewNote}>Loading the website…</p>}
        {error && <p className={styles.previewNote}>{error}</p>}
      </div>
    </div>
  )
}

// ── One form per kind of item ────────────────────────────────────────────────

const MODES = [{ value: 'offline', label: 'In person' }, { value: 'online', label: 'Online' }]

function UpcomingForm({ x, patch, team, files }: { x: UpcomingItem; patch: Patch; team: { slug: string; name: string }[]; files: SiteFiles }) {
  const [date, setDate] = useState(x.ends?.slice(0, 10) ?? '')
  const [from, setFrom] = useState(() => startOf(x.when))
  const [to, setTo] = useState(x.ends && x.ends.slice(11, 16) !== '23:59' ? x.ends.slice(11, 16) : '')
  // The three pickers write the line visitors read. It can still be reworded below.
  const when = (d: string, f: string, t: string) => {
    setDate(d); setFrom(f); setTo(t)
    patch({ when: eventWhen(d, f, t), ends: d ? eventEnds(d, f, t) : '' })
  }
  const speakers = x.speakers ?? []
  return (
    <>
      <Select label="What to show" value={x.kind} onChange={(kind) => patch({ kind })}
        options={[{ value: 'card', label: 'An event with a date' }, { value: 'tba', label: 'A "to be announced" line' }]} />
      <Text label="Title" value={x.title} onChange={(title) => patch({ title })} placeholder={x.kind === 'tba' ? 'To be announced' : 'The Startup Mixer, Edition 6'} />
      <Select label="In person or online" value={x.mode} onChange={(mode) => patch({ mode })} options={MODES} />
      {x.kind === 'tba' ? (
        <>
          <Text label="Kind of event" value={x.type} onChange={(type) => patch({ type })} placeholder="Investor session" />
          <Text label="Line under the title" value={x.meta} onChange={(meta) => patch({ meta })} placeholder="Location to be announced" />
        </>
      ) : (
        <>
          <div className={styles.three}>
            <Text label="Date" type="date" value={date} onChange={(v) => when(v, from, to)} />
            <Text label="Starts" type="time" value={from} onChange={(v) => when(date, v, to)} />
            <Text label="Ends" type="time" value={to} onChange={(v) => when(date, from, v)} />
          </div>
          <Text label="Date as visitors see it" value={x.when} onChange={(w) => patch({ when: w })} hint="Filled in from the date and times. The event leaves the website by itself once it is over." />
          <Area label="Description" value={x.text} onChange={(t) => patch({ text: t })} rows={4} />
          <Pairs label="Details" value={x.facts ?? []} onChange={(facts) => patch({ facts })} names={['Label', 'Detail']} add="Add a detail" />
          <Text label="Registration link" type="url" value={x.register?.url} onChange={(url) => patch({ register: { ...x.register, url } })} placeholder="https://luma.com/…" hint="Leave empty to show no Register button." />
          <Select label="Second button" value={x.about?.href ?? ''} onChange={(href) => patch({ about: href ? { href, label: x.about?.label || 'About the event' } : undefined })}
            options={[{ value: '', label: 'None' },
              ...files.events.past.map((p) => ({ value: `event-${p.id}.html`, label: `Past event: ${p.title}` })),
              ...(x.about?.href && !files.events.past.some((p) => `event-${p.id}.html` === x.about?.href) ? [{ value: x.about.href, label: x.about.href }] : [])]} />
          {x.about && <Text label="Words on the second button" value={x.about.label} onChange={(label) => patch({ about: { ...x.about, label } })} />}
          <Field label="Featured speakers" hint="People with their own page on the website. Name guests in the description.">
            {speakers.map((s, i) => {
              const set = (p: Partial<typeof s>) => patch({ speakers: speakers.map((o, k) => (k === i ? { ...o, ...p } : o)) })
              return (
                <div key={i} className={styles.group}>
                  <Select label="Person" value={s.team} onChange={(slug) => set({ team: slug, name: team.find((t) => t.slug === slug)?.name ?? s.name })}
                    options={[{ value: '', label: 'Choose' }, ...team.map((t) => ({ value: t.slug, label: t.name }))]} />
                  <Text label="Name as shown" value={s.name} onChange={(name) => set({ name })} />
                  <Text label="One line about them" value={s.role} onChange={(r) => set({ role: r })} />
                  <button type="button" className={styles.linkBtn} onClick={() => patch({ speakers: speakers.filter((_, k) => k !== i) })}>Remove speaker</button>
                </div>
              )
            })}
            <button type="button" className={styles.addBtn} onClick={() => patch({ speakers: [...speakers, { team: '', name: '', role: '' }] })}>+ Add a speaker</button>
          </Field>
          <Toggle label="Part of a series" checked={!!x.recurring} onChange={(recurring) => patch({ recurring })} />
        </>
      )}
    </>
  )
}

function PostForm({ post, patch, photo }: { post: Post; patch: Patch; photo: PhotoContext }) {
  const set = (p: Partial<Post>) => patch({ post: { ...post, ...p } })
  const known = POST_LINKS.some(([, href]) => href === post.cta[1])
  return (
    <>
      <h3 className={styles.formTitle}>The story</h3>
      <Text label="Headline" value={post.title} onChange={(title) => set({ title })} />
      <Area label="Introduction" value={post.lede} onChange={(lede) => set({ lede })} rows={3} />
      <Blocks value={post.blocks} onChange={(blocks) => set({ blocks })} />
      <Photos label="More photos" value={post.photos} onChange={(photos) => set({ photos })} ctx={photo} />
      <Text label="Closing line" value={post.close} onChange={(close) => set({ close })} placeholder="Building something bold in deep tech?" />
      <Select label="Button at the end" value={post.cta[1]} onChange={(href) => set({ cta: POST_LINKS.find(([, h]) => h === href) ?? post.cta })}
        options={[...POST_LINKS.map(([label, value]) => ({ value, label })), ...(known ? [] : [{ value: post.cta[1], label: post.cta[0] }])]} />
    </>
  )
}

function PastForm({ x, patch, photo }: { x: AnyItem; patch: Patch; photo: PhotoContext }) {
  const s = (k: string) => String(x[k] ?? '')
  return (
    <>
      <Text label="Event" value={s('title')} onChange={(title) => patch({ title })} />
      <div className={styles.two}>
        <Text label="When" value={s('when')} onChange={(when) => patch({ when })} placeholder="13 October 2026" />
        <Text label="Where" value={s('place')} onChange={(place) => patch({ place })} placeholder="New Delhi" />
        <Text label="Our part" value={s('role')} onChange={(role) => patch({ role })} placeholder="Speaker" />
        <Select label="In person or online" value={s('mode')} onChange={(mode) => patch({ mode })} options={MODES} />
      </div>
      <Area label="Short summary, for the list" value={s('text')} onChange={(text) => patch({ text })} rows={3} />
      <PhotoField label="Main photo" value={x as unknown as Photo} onChange={(p) => patch(p)} ctx={photo} />
      <Toggle label="Show the whole picture instead of cropping it (for posters)" checked={x.fit === 'contain'} onChange={(on) => patch({ fit: on ? 'contain' : undefined })} />
      <Toggle label="Part of a series" checked={!!x.recurring} onChange={(recurring) => patch({ recurring })} />
      <PostForm post={x.post as Post} patch={patch} photo={photo} />
    </>
  )
}

function StoryForm({ x, patch, photo, byHand }: { x: AnyItem; patch: Patch; photo: PhotoContext; byHand: boolean }) {
  const card = x.card as { title: string; text: string } | undefined
  return (
    <>
      {byHand && <p className={styles.formNote}>This story&apos;s card on the Careers page was laid out by a developer, so only its own page changes here.</p>}
      {card && (
        <>
          <Text label="Title on the Careers page" value={card.title} onChange={(title) => patch({ card: { ...card, title } })} />
          <Area label="Short summary, for the Careers page" value={card.text} onChange={(text) => patch({ card: { ...card, text } })} rows={3} />
        </>
      )}
      <Text label="When" value={String(x.when ?? '')} onChange={(when) => patch({ when })} placeholder="December 2026" />
      <PhotoField label="Main photo" value={x as unknown as Photo} onChange={(p) => patch(p)} ctx={photo} />
      <Pairs label="Quick facts" value={x.facts as [string, string][]} onChange={(facts) => patch({ facts })} names={['Label', 'Detail']} add="Add a fact" />
      <PostForm post={x.post as Post} patch={patch} photo={photo} />
    </>
  )
}

function OpeningForm({ x, patch }: { x: AnyItem; patch: Patch }) {
  const s = (k: string) => String(x[k] ?? '')
  return (
    <>
      <Text label="Role" value={s('title')} onChange={(title) => patch({ title })} placeholder="Investment Analyst" />
      <div className={styles.three}>
        <Text label="Team" value={s('team')} onChange={(team) => patch({ team })} placeholder="Investments" />
        <Text label="Location" value={s('location')} onChange={(location) => patch({ location })} />
        <Text label="Type" value={s('type')} onChange={(type) => patch({ type })} />
      </div>
      <Area label="Summary" value={s('summary')} onChange={(summary) => patch({ summary })} rows={3} />
      <Lines label="What they will do" value={(x.do as string[]) ?? []} onChange={(v) => patch({ do: v })} />
      <Lines label="What we are looking for" value={(x.bring as string[]) ?? []} onChange={(v) => patch({ bring: v })} />
      <Text label="Application link" type="url" value={s('apply')} onChange={(apply) => patch({ apply })} hint="Leave empty to use our careers form." />
    </>
  )
}

function PressForm({ x, patch, stories }: { x: PressItem; patch: Patch; stories: Record<string, string> }) {
  const fresh = x.newTopic !== undefined
  return (
    <>
      <Text label="Article link" type="url" value={x.url} onChange={(url) => patch({ url })} placeholder="https://…" />
      <Text label="Publication" value={x.publication} onChange={(publication) => patch({ publication })} placeholder="YourStory" />
      <Area label="Headline, exactly as published" value={x.title} onChange={(title) => patch({ title })} rows={2} />
      <div className={styles.two}>
        <Text label="Date" type="date" value={x.date} onChange={(date) => patch({ date, dateLabel: shortDate(date) })} />
        <Select label="Kind of coverage" value={x.coverageType} onChange={(v) => patch({ coverageType: v, typeLabel: COVERAGE_TYPES.find((t) => t.value === v)?.shown ?? x.typeLabel })}
          options={COVERAGE_TYPES.map((t) => ({ value: t.value, label: t.label }))} />
      </div>
      <Text label="Label visitors see" value={x.typeLabel} onChange={(typeLabel) => patch({ typeLabel })} />
      <Select label="Story it belongs to" value={fresh ? '+' : x.topic} onChange={(v) => patch(v === '+' ? { newTopic: '', topic: '' } : { newTopic: undefined, topic: v })}
        options={[{ value: '', label: 'Choose' }, ...Object.entries(stories).map(([value, label]) => ({ value, label })), { value: '+', label: 'A new story' }]} />
      {fresh && <Text label="Name of the new story" value={x.newTopic} onChange={(newTopic) => patch({ newTopic })} placeholder="Kyoora funding" />}
      <Text label="How we are mentioned" value={x.mentions} onChange={(mentions) => patch({ mentions })} placeholder="Earlyseed Ventures participated in the round" />
      <Toggle label="Feature it in the row at the top of the page" checked={x.featured} onChange={(featured) => patch({ featured })} />
      <Toggle label="I have opened the article, and it names Earlyseed Ventures or a co-founder" checked={x.verificationStatus === 'verified'}
        onChange={(on) => patch({ verificationStatus: on ? 'verified' : 'unverified' })} />
    </>
  )
}
