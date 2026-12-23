'use client'

import { useEffect, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import FilterTabs from '@/app/_components/FilterTabs'
import { WikiButton } from '@/app/_components/WikiPanel'
import {
  discardWebsiteDraft, keepWebsiteDraft, moveToPastEvents, publishWebsiteDrafts, removeWebsiteItem, undoWebsitePublish, websiteDeployState,
} from '@/app/actions/website'
import { describeError } from '@/lib/client-errors'
import { formatDateTimeIst } from '@/lib/format-datetime'
import {
  canEditCollection, canPublishWebsite, COLLECTIONS, describeChange, itemId, listOf, photosOf, problemsWith, sameItem, titleOf, uploadPath,
  type AnyItem, type Collection, type SiteFiles, type UpcomingItem,
} from '@/lib/website/content'
import type { WebsiteDraft, WebsitePublish } from '@/lib/website/data'
import type { DeployState } from '@/lib/website/github'
import ItemEditor from './ItemEditor'
import styles from '../website.module.css'

type Tab = 'events' | 'careers' | 'press' | 'history'
const SECTIONS: Record<Exclude<Tab, 'history'>, Collection[]> = {
  events: ['upcoming', 'past'], careers: ['opening', 'story'], press: ['press'],
}
const EMPTY: Record<Collection, string> = {
  upcoming: 'No upcoming events. The website says so until you add one.',
  past: 'No past events yet.',
  opening: 'No open roles. The website says there are none right now, and still takes intern applications.',
  story: 'No team stories yet.',
  press: 'No press coverage yet.',
}
const tabOf = (c: Collection): Tab => (Object.keys(SECTIONS) as Exclude<Tab, 'history'>[]).find((t) => SECTIONS[t].includes(c))!

type Row = {
  collection: Collection; id: string; item: AnyItem; live: AnyItem | null; draft: WebsiteDraft | null
  problems: string[]; conflict: boolean
}

/** What is on the site with the drafts laid over it: new ones first, then the site's own order. */
function rowsFor(files: SiteFiles, drafts: WebsiteDraft[], c: Collection): Row[] {
  const mine = drafts.filter((d) => d.collection === c)
  const make = (id: string, live: AnyItem | null, draft: WebsiteDraft | null): Row => ({
    collection: c, id, live, draft, item: draft?.data ?? live ?? draft?.base ?? {},
    problems: draft?.action === 'save' && draft.data ? problemsWith(c, draft.data) : [],
    conflict: !!draft && !sameItem(live, draft.base) && !sameItem(live, draft.data && { ...draft.data, id }),
  })
  const live = listOf(files, c).map((x) => make(itemId(x), x as unknown as AnyItem, mine.find((d) => d.item_id === itemId(x)) ?? null))
  const added = mine.filter((d) => !live.some((r) => r.id === d.item_id)).map((d) => make(d.item_id, null, d))
  return [...added, ...live]
}

function metaOf(c: Collection, x: AnyItem): string {
  const parts = c === 'upcoming' ? (x.kind === 'tba' ? [x.type, x.meta] : [x.when])
    : c === 'past' ? [x.when, x.place] : c === 'opening' ? [x.team, x.location, x.type]
    : c === 'story' ? [x.when] : [x.publication, x.dateLabel]
  return parts.filter(Boolean).join(' · ')
}
const isOver = (c: Collection, x: AnyItem, now: number) => c === 'upcoming' && !!x.ends && Date.parse(String(x.ends)) < now

export default function WebsiteClient({ files, drafts, publishes, team, uploads, siteUrl, orgId, role, canPublish, setUp, open }: {
  files: SiteFiles; drafts: WebsiteDraft[]; publishes: WebsitePublish[]; team: { slug: string; name: string }[]
  uploads: Record<string, string>; siteUrl: string; orgId: string; role: string; canPublish: boolean; setUp: boolean
  open: { collection: Collection; id: string } | null
}) {
  const router = useRouter()
  const [tab, setTab] = useState<Tab>(open ? tabOf(open.collection) : 'events')
  const [editing, setEditing] = useState<{ collection: Collection; id: string | null } | null>(
    open && canEditCollection(role, open.collection) ? open : null)
  const [message, setMessage] = useState<{ text: string; bad?: boolean } | null>(null)
  const [now] = useState(() => Date.now())
  const [pending, start] = useTransition()

  const all = (Object.keys(COLLECTIONS) as Collection[]).flatMap((c) => rowsFor(files, drafts, c))
  const waiting = all.filter((r) => r.draft)
  const ready = waiting.filter((r) => !r.problems.length && !r.conflict)
  const lead = canPublishWebsite(role)

  const run = (work: () => Promise<unknown>, done?: string) => start(async () => {
    setMessage(null)
    try { await work(); if (done) setMessage({ text: done }) } catch (err) { setMessage({ text: describeError(err).message, bad: true }) }
    router.refresh()
  })
  const publish = (rows: Row[]) => {
    const names = rows.map((r) => `• ${describeChange({ collection: r.collection, title: titleOf(r.collection, r.item), before: r.live, after: r.draft?.data ?? null })}`)
    if (!window.confirm(`Put this on the public website?\n\n${names.join('\n')}`)) return
    run(async () => {
      const res = await publishWebsiteDrafts(rows.map((r) => r.draft!.id))
      setMessage(!res.sha ? { text: 'The website already had these changes.' }
        : res.recorded ? { text: 'Published. The website is updating.' }
        : { text: 'Published, but it could not be added to the history, so it cannot be undone from here.', bad: true })
    })
  }

  const tabs = [
    ...(Object.keys(SECTIONS) as Exclude<Tab, 'history'>[]).map((t) => ({
      value: t, label: { events: 'Events', careers: 'Careers', press: 'Press' }[t],
      count: waiting.filter((r) => SECTIONS[t].includes(r.collection)).length || undefined,
    })),
    { value: 'history', label: 'History' },
  ]

  return (
    <div>
      <header className={styles.header}>
        <div>
          <div className={styles.titleRow}>
            <h1 className={styles.pageTitle}>Website</h1>
            <WikiButton sectionKey="website" />
          </div>
          <p className={styles.pageSub}>Events, careers and press on the public website. Changes stay here as drafts until they are published.</p>
        </div>
        <a className={styles.ghostBtn} href={siteUrl} target="_blank" rel="noopener noreferrer">Open the website ↗</a>
      </header>

      {!setUp && lead && (
        <div className={styles.notice}>You can write and preview drafts now. Publishing starts working once the website key is added (see docs/WEBSITE.md).</div>
      )}
      {publishes[0] && <DeployNote key={publishes[0].commit_sha} publish={publishes[0]} now={now} />}
      {message && <div className={message.bad ? styles.error : styles.notice} role="status">{message.text}</div>}

      {waiting.length > 0 && (
        <div className={styles.bar}>
          <p className={styles.barText}>
            <strong>{waiting.length} unpublished {waiting.length === 1 ? 'change' : 'changes'}</strong>
            {ready.length < waiting.length && <span> · {waiting.length - ready.length} not ready</span>}
          </p>
          {lead
            ? <button className={styles.primaryBtn} disabled={!canPublish || !ready.length || pending} onClick={() => publish(ready)}>
                {pending ? 'Working…' : ready.length === waiting.length ? 'Publish all' : `Publish ${ready.length} ready`}
              </button>
            : <span className={styles.barNote}>A founder or admin publishes these.</span>}
        </div>
      )}

      <FilterTabs tabs={tabs} value={tab} onChange={(v) => setTab(v as Tab)} />

      {tab === 'history'
        ? <History publishes={publishes} canUndo={canPublish && !pending} onUndo={(p) => {
            if (window.confirm(`Undo this on the public website?\n\n${p.changes.map((c) => `• ${describeChange(c)}`).join('\n')}`)) {
              run(() => undoWebsitePublish(p.id), 'Undone. The website is updating.')
            }
          }} />
        : SECTIONS[tab].map((c) => {
          const rows = rowsFor(files, drafts, c), editable = canEditCollection(role, c)
          return (
            <section key={c} className={styles.section}>
              <div className={styles.sectionHead}>
                <h2 className={styles.sectionTitle}>{COLLECTIONS[c].many}</h2>
                {editable && <button className={styles.addBtn} onClick={() => setEditing({ collection: c, id: null })}>+ {COLLECTIONS[c].add}</button>}
              </div>
              {rows.length === 0 ? <p className={styles.empty}>{EMPTY[c]}</p> : (
                <div className={styles.grid}>
                  {rows.map((r) => (
                    <ItemCard key={r.id} row={r} over={isOver(c, r.item, now)} editable={editable} busy={pending} siteUrl={siteUrl} uploads={uploads}
                      onEdit={() => setEditing({ collection: c, id: r.id })}
                      onPublish={canPublish ? () => publish([r]) : undefined}
                      onDiscard={() => { if (window.confirm(r.live ? 'Discard your changes and keep what is on the website?' : 'Delete this draft?')) run(() => discardWebsiteDraft(c, r.id)) }}
                      onKeep={() => run(() => keepWebsiteDraft(c, r.id))}
                      onRemove={() => run(() => removeWebsiteItem(c, r.id))}
                      onPast={() => run(() => moveToPastEvents(r.id), 'Moved to Past events as a draft. Add a photo and the story, then publish both changes.')}
                    />
                  ))}
                </div>
              )}
            </section>
          )
        })}

      {editing && (
        <ItemEditor
          key={`${editing.collection}:${editing.id}`}
          collection={editing.collection}
          id={editing.id}
          item={all.find((r) => r.collection === editing.collection && r.id === editing.id)?.item ?? null}
          isLive={all.some((r) => r.collection === editing.collection && r.id === editing.id && r.live)}
          files={files} team={team} uploads={uploads} siteUrl={siteUrl} orgId={orgId}
          onClose={() => { setEditing(null); if (open) router.replace('/admin/website') }}
          onSaved={() => { setEditing(null); setMessage({ text: 'Draft saved. Nothing on the website has changed yet.' }); if (open) router.replace('/admin/website'); router.refresh() }}
        />
      )}
    </div>
  )
}

function ItemCard({ row, over, editable, busy, siteUrl, uploads, onEdit, onPublish, onDiscard, onKeep, onRemove, onPast }: {
  row: Row; over: boolean; editable: boolean; busy: boolean; siteUrl: string; uploads: Record<string, string>
  onEdit: () => void; onPublish?: () => void; onDiscard: () => void; onKeep: () => void; onRemove: () => void; onPast: () => void
}) {
  const { collection: c, item, live, draft, problems, conflict } = row
  const removing = draft?.action === 'delete'
  const photo = photosOf(item)[0]?.photo, folder = COLLECTIONS[c].folder
  const src = !photo || !folder ? null : uploadPath(photo) ? uploads[photo] : `${siteUrl}/assets/${folder}/${photo}.webp`
  const chip = conflict ? ['Changed on the website', styles.warn] : removing ? ['Will be removed', styles.warn]
    : problems.length ? ['Not finished', styles.warn] : draft ? [live ? 'Edited' : 'New', styles.draft]
    : over ? ['Over, not shown', styles.off] : ['On the website', styles.live]
  return (
    <article className={styles.card}>
      {folder && (src
        // eslint-disable-next-line @next/next/no-img-element
        ? <img className={styles.thumb} src={src} alt="" loading="lazy" />
        : <div className={styles.thumb} />)}
      <div className={styles.cardBody}>
        <span className={`${styles.chip} ${chip[1]}`}>{chip[0]}</span>
        <h3 className={styles.cardTitle}>{titleOf(c, item)}</h3>
        <p className={styles.meta}>{metaOf(c, item)}</p>
        {conflict && <p className={styles.hint}>Someone changed this on the website after the draft was started. Keep the draft to replace it, or discard the draft.</p>}
        {!conflict && problems.length > 0 && <p className={styles.hint}>{problems[0]}{problems.length > 1 && `, and ${problems.length - 1} more`}.</p>}
        {draft && <p className={styles.by}>{draft.editor?.name ?? 'Someone'}, {formatDateTimeIst(draft.updated_at)}</p>}
        {editable && (
          <div className={styles.actions}>
            {draft && !conflict && !problems.length && onPublish && <button className={styles.linkStrong} disabled={busy} onClick={onPublish}>Publish</button>}
            {conflict && <button className={styles.linkStrong} disabled={busy} onClick={onKeep}>Keep the draft</button>}
            {!removing && <button className={styles.linkBtn} onClick={onEdit}>Edit</button>}
            {c === 'upcoming' && (item as unknown as UpcomingItem).kind === 'card' && !removing && over && <button className={styles.linkBtn} disabled={busy} onClick={onPast}>Move to past events</button>}
            {draft ? <button className={styles.linkBtn} disabled={busy} onClick={onDiscard}>{removing ? 'Keep it' : 'Discard'}</button>
              : <button className={styles.linkBtn} disabled={busy} onClick={onRemove}>Remove</button>}
          </div>
        )}
      </div>
    </article>
  )
}

/** Follows the latest publish until the site has it. Quiet once it is old news. */
function DeployNote({ publish, now }: { publish: WebsitePublish; now: number }) {
  const [state, setState] = useState<DeployState>('unknown')
  const recent = now - Date.parse(publish.published_at) < 20 * 60_000
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined, stopped = false, tries = 0
    async function check() {
      const s = await websiteDeployState(publish.commit_sha).catch((): DeployState => 'unknown')
      if (stopped) return
      setState(s)
      if (recent && s === 'building' && ++tries < 60) timer = setTimeout(check, 8000)
    }
    check()
    return () => { stopped = true; clearTimeout(timer) }
  }, [publish.commit_sha, recent])

  if (state === 'failed') {
    return <div className={styles.error} role="status">The last publish did not go live: the website could not be built, so visitors still see the version before it. Undo it from History, then tell a developer.</div>
  }
  if (!recent || state === 'unknown') return null
  return <div className={styles.notice} role="status">{state === 'live' ? 'The last publish is live on the website.' : 'The website is updating. This usually takes a minute or two.'}</div>
}

function History({ publishes, canUndo, onUndo }: { publishes: WebsitePublish[]; canUndo: boolean; onUndo: (p: WebsitePublish) => void }) {
  if (!publishes.length) return <p className={styles.empty}>Nothing has been published from here yet.</p>
  return (
    <ul className={styles.history}>
      {publishes.map((p) => (
        <li key={p.id} className={styles.historyRow}>
          <div>
            <p className={styles.historyTitle}>{p.summary}{p.undone_at && <span className={`${styles.chip} ${styles.off}`}>Undone</span>}</p>
            {p.changes.length > 1 && <ul className={styles.historyList}>{p.changes.map((c) => <li key={`${c.collection}:${c.id}`}>{describeChange(c)}</li>)}</ul>}
            <p className={styles.by}>{p.publisher?.name ?? 'Someone'}, {formatDateTimeIst(p.published_at)}</p>
          </div>
          {!p.undone_at && !p.undo_of && <button className={styles.ghostBtn} disabled={!canUndo} onClick={() => onUndo(p)}>Undo</button>}
        </li>
      ))}
    </ul>
  )
}
