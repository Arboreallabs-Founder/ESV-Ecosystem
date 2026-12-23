'use server'

import { createHash, randomUUID } from 'node:crypto'
import { revalidatePath, updateTag } from 'next/cache'
import sharp from 'sharp'
import { UserFacingError, dbFailure } from '@/lib/action-errors'
import { requireRole } from '@/lib/guards'
import {
  applyChanges, blankItem, canEditCollection, COLLECTIONS, describeChange, eventEnds, eventWhen, FILE_PATHS, isCollection, itemId,
  listOf, longDate, photosOf, problemsWith, sameItem, tidy, titleOf, toFile, todayIst, uniqueId, UPLOAD, uploadPath,
  type AnyItem, type Change, type Collection, type Photo, type SiteFiles, type UpcomingItem,
} from '@/lib/website/content'
import { fetchPublishes, hasWebsite, MEDIA_BUCKET, signUploads, type WebsiteDraft } from '@/lib/website/data'
import {
  canReachGithub, commitFiles, deployState, explainGithub, headSha, readPressInUse, readSiteFiles, WEBSITE_TAG, WEBSITE_URL,
  type CommitFile, type DeployState,
} from '@/lib/website/github'
import { PREVIEW_PAGE, previewHtml, sitePhoto } from '@/lib/website/render'

const PATH = '/admin/website'

/** Founders, admins and HR of the organisation the website belongs to. RLS says the same. */
async function requireEditor(collection?: Collection) {
  const ctx = await requireRole(['founder', 'admin', 'hr'])
  if (!ctx.orgId || !(await hasWebsite())) throw new Error('Forbidden')
  if (collection && (!isCollection(collection) || !canEditCollection(ctx.role, collection))) throw new Error('Forbidden')
  return { ...ctx, orgId: ctx.orgId }
}
async function requirePublisher() {
  const ctx = await requireRole(['founder', 'admin'])
  if (!ctx.orgId || !(await hasWebsite())) throw new Error('Forbidden')
  if (!canReachGithub()) throw new UserFacingError('Publishing is not set up yet: the website key (WEBSITE_GITHUB_TOKEN) has not been added.')
  return { ...ctx, orgId: ctx.orgId }
}

async function siteNow(): Promise<SiteFiles> {
  try { return await readSiteFiles({ live: true }) } catch (err) {
    console.error('[website] read failed:', err)
    throw new UserFacingError('Could not read the website\'s content. Try again in a minute.')
  }
}
const onSite = (files: SiteFiles, c: Collection, id: string): AnyItem | null =>
  (listOf(files, c).find((x) => itemId(x) === id) as AnyItem | undefined) ?? null

type Client = Awaited<ReturnType<typeof requireEditor>>['supabase']
const DRAFT = 'id, collection, item_id, action, data, base, updated_at'
type DraftRow = Omit<WebsiteDraft, 'editor'>

async function draftFor(supabase: Client, c: Collection, id: string): Promise<DraftRow | null> {
  const { data, error } = await supabase.from('website_drafts').select(DRAFT).eq('collection', c).eq('item_id', id).maybeSingle()
  if (error) throw dbFailure('read that draft', error)
  return data as DraftRow | null
}
async function removeUploads(supabase: Client, items: (AnyItem | null)[], keep: (AnyItem | null)[] = []) {
  const paths = (xs: (AnyItem | null)[]) => xs.flatMap((x) => (x ? photosOf(x) : [])).map((p) => uploadPath(p.photo)).filter((p) => p !== null)
  const kept = new Set(paths(keep)), gone = paths(items).filter((p) => !kept.has(p))
  if (gone.length) await supabase.storage.from(MEDIA_BUCKET).remove(gone)   // best effort: a leftover file is private and harmless
}

// ── Drafts ───────────────────────────────────────────────────────────────────

/** Save an item as a draft. `id` is the item's id: null for one that has never been saved. */
export async function saveWebsiteDraft(input: { collection: Collection; id: string | null; data: AnyItem }): Promise<{ id: string }> {
  const { collection, data } = input
  const { supabase, userId, orgId } = await requireEditor(collection)
  if (JSON.stringify(data).length > 100_000) throw new UserFacingError('That is too much text for one item.')
  const clean = tidy(collection, data)
  delete clean.id

  const old = input.id ? await draftFor(supabase, collection, input.id) : null
  let id = input.id, base = old?.base ?? null
  if (!old || !base) {
    const files = await siteNow()
    if (!old && id) base = onSite(files, collection, id)
    if (!base) {
      // New: its address on the site comes from its title, until it is published.
      const { data: rows } = await supabase.from('website_drafts').select('item_id').eq('collection', collection)
      const taken = [...listOf(files, collection).map(itemId), ...(rows ?? []).map((r) => r.item_id as string).filter((x) => x !== input.id)]
      const name = collection === 'press' ? `${clean.publication ?? ''} ${clean.title ?? ''}` : titleOf(collection, clean)
      id = uniqueId(name, taken)
    }
  }
  const row = { collection, item_id: id!, action: 'save', data: clean, base, updated_by: userId, updated_at: new Date().toISOString() }
  const { data: saved, error } = old
    ? await supabase.from('website_drafts').update(row).eq('id', old.id).select('id').maybeSingle()
    : await supabase.from('website_drafts').insert({ ...row, org_id: orgId, created_by: userId }).select('id').maybeSingle()
  if (error) throw dbFailure('save that draft', error)
  if (!saved) throw new UserFacingError('That draft was published or discarded by someone else. Close it and start again.')
  if (old) await removeUploads(supabase, [old.data], [clean])
  revalidatePath(PATH)
  return { id: id! }
}

/** Ask for an item to come off the site. Happens when it is published, like any other change. */
export async function removeWebsiteItem(collection: Collection, id: string): Promise<void> {
  const { supabase, userId, orgId } = await requireEditor(collection)
  const base = onSite(await siteNow(), collection, id)
  if (!base) throw new UserFacingError('That is no longer on the website.')
  const old = await draftFor(supabase, collection, id)
  const row = { collection, item_id: id, action: 'delete', data: null, base, updated_by: userId, updated_at: new Date().toISOString() }
  const { error } = old
    ? await supabase.from('website_drafts').update(row).eq('id', old.id)
    : await supabase.from('website_drafts').insert({ ...row, org_id: orgId, created_by: userId })
  if (error) throw dbFailure('save that', error)
  if (old) await removeUploads(supabase, [old.data])
  revalidatePath(PATH)
}

export async function discardWebsiteDraft(collection: Collection, id: string): Promise<void> {
  const { supabase } = await requireEditor(collection)
  const old = await draftFor(supabase, collection, id)
  if (!old) return
  const { error } = await supabase.from('website_drafts').delete().eq('id', old.id)
  if (error) throw dbFailure('discard that draft', error)
  await removeUploads(supabase, [old.data])
  revalidatePath(PATH)
}

/** The site's copy changed after this draft was started. Keep the draft, and let it replace what is there now. */
export async function keepWebsiteDraft(collection: Collection, id: string): Promise<void> {
  const { supabase, userId, orgId } = await requireEditor(collection)
  const old = await draftFor(supabase, collection, id)
  if (!old) return
  const base = onSite(await siteNow(), collection, id)
  if (old.action === 'delete' && !base) return discardWebsiteDraft(collection, id)
  const { error } = await supabase.from('website_drafts').update({ base, updated_by: userId }).eq('id', old.id).eq('org_id', orgId)
  if (error) throw dbFailure('save that', error)
  revalidatePath(PATH)
}

/**
 * Start a website item from one of our own events. Only what is public by nature is copied: the title,
 * date, place and poster. The event's notes are internal and stay where they are.
 */
export async function websiteDraftFromEvent(eventId: string): Promise<{ collection: Collection; id: string }> {
  const { supabase, orgId } = await requireEditor('upcoming')
  const { data: ev, error } = await supabase.from('bulletin_posts')
    .select('title, event_date, event_time, location, poster_url').eq('id', eventId).eq('post_type', 'event').maybeSingle()
  if (error) throw dbFailure('read that event', error)
  if (!ev) throw new UserFacingError('That event no longer exists.')
  const date = ev.event_date as string | null, time = (ev.event_time as string | null)?.slice(0, 5), place = (ev.location as string | null) ?? ''
  const collection: Collection = date && date < todayIst() ? 'past' : 'upcoming'

  // Pressing the button twice opens the same item rather than making a second one.
  const [files, { data: rows }] = await Promise.all([
    siteNow(), supabase.from('website_drafts').select('item_id, data').eq('collection', collection),
  ])
  const same = (t: unknown) => String(t ?? '').trim().toLowerCase() === ev.title.trim().toLowerCase()
  const draft = (rows ?? []).find((r) => same((r.data as AnyItem | null)?.title))
  if (draft) return { collection, id: draft.item_id as string }
  const live = listOf(files, collection).find((x) => same((x as { title?: string }).title))
  if (live) return { collection, id: itemId(live) }

  const data = blankItem(collection)
  data.title = ev.title
  if (collection === 'upcoming') {
    if (date) Object.assign(data, { when: eventWhen(date, time), ends: eventEnds(date) })
    data.facts = [['Where', place]]
  } else {
    Object.assign(data, { when: longDate(date!), place })
    const from = (ev.poster_url as string | null)?.split('/event-posters/')[1]?.split('?')[0]
    if (from) Object.assign(data, await copyPoster(supabase, orgId, decodeURIComponent(from), ev.title))
  }
  const { id } = await saveWebsiteDraft({ collection, id: null, data })
  return { collection, id }
}
async function copyPoster(supabase: Client, orgId: string, from: string, title: string): Promise<(Photo & { fit: string }) | null> {
  try {
    const { data: file } = await supabase.storage.from('event-posters').download(from)
    if (!file) return null
    const out = await sharp(Buffer.from(await file.arrayBuffer())).rotate().resize(1600, 1600, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 88 }).toBuffer({ resolveWithObject: true })
    const path = `${orgId}/${randomUUID()}.webp`
    const { error } = await supabase.storage.from(MEDIA_BUCKET).upload(path, out.data, { contentType: 'image/webp' })
    // "contain": a poster has words to its edges, so the site shows all of it instead of cropping.
    return error ? null : { photo: UPLOAD + path, alt: `Poster for ${title}`, size: [out.info.width, out.info.height], fit: 'contain' }
  } catch { return null }
}

/** An announcement that has happened: write it up as a past event, and take the announcement down. */
export async function moveToPastEvents(id: string): Promise<{ id: string }> {
  const { supabase } = await requireEditor('past')
  const [files, draft] = await Promise.all([siteNow(), draftFor(supabase, 'upcoming', id)])
  const live = onSite(files, 'upcoming', id)
  const from = ((draft?.data ?? live) as unknown as UpcomingItem | null)
  if (!from) throw new UserFacingError('That is no longer on the website.')
  const data = {
    ...blankItem('past'), title: from.title, mode: from.mode, text: from.text ?? '',
    when: from.ends ? longDate(from.ends.slice(0, 10)) : '', place: from.facts?.find(([k]) => k === 'Where')?.[1] ?? '',
    ...(from.recurring ? { recurring: true } : {}),
  }
  const saved = await saveWebsiteDraft({ collection: 'past', id: null, data })
  if (live) await removeWebsiteItem('upcoming', id)
  else await discardWebsiteDraft('upcoming', id)
  return saved
}

// ── Preview ──────────────────────────────────────────────────────────────────

const NO_PHOTO = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800"><rect width="100%" height="100%" fill="#E9E1D8"/></svg>')}`

/** The real page from the live site, with this item drawn into it. Nothing leaves this app. */
export async function previewWebsiteItem(input: { collection: Collection; id: string | null; data: AnyItem; view: 'page' | 'list' }): Promise<string> {
  const { collection, view } = input
  await requireEditor(collection)
  const item = tidy(collection, input.data)
  item.id = input.id ?? 'preview'
  const blank = (p: Photo) => { if (!p.photo || !p.size?.[0] || !p.size?.[1]) Object.assign(p, { size: [1200, 800] }) }
  if (collection === 'past' || collection === 'story') blank(item as unknown as Photo)
  const [files, signed] = await Promise.all([readSiteFiles().catch(() => siteNow()), signUploads([item])])
  const own = view === 'page'
    ? collection === 'past' ? `/event-${files.events.past[0]?.id}` : collection === 'story' ? `/life-${files.stories.stories[0]?.id}` : null : null
  let page: string
  try {
    const res = await fetch(WEBSITE_URL + (own ?? PREVIEW_PAGE[collection]), { cache: 'no-store', signal: AbortSignal.timeout(15_000) })
    if (!res.ok) throw new Error(String(res.status))
    page = await res.text()
  } catch { throw new UserFacingError('Could not load the website to preview this. Your draft is safe; try again in a minute.') }
  return previewHtml(page, WEBSITE_URL, collection, item, {
    view: own ? 'page' : 'list', careers: String(files.openings.careers ?? ''), stories: files.press.stories,
    url: (folder, photo) => (photo ? signed[photo] ?? (uploadPath(photo) ? NO_PHOTO : sitePhoto(folder, photo)) : NO_PHOTO),
  })
}

// ── Publishing ───────────────────────────────────────────────────────────────

/** Turn a draft's uploads into the site's own files: resized, WebP, named after the item and its contents. */
async function preparePhotos(supabase: Client, c: Collection, id: string, item: AnyItem): Promise<CommitFile[]> {
  const files: CommitFile[] = []
  for (const p of photosOf(item)) {
    const path = uploadPath(p.photo)
    if (!path) continue
    const { data: file, error } = await supabase.storage.from(MEDIA_BUCKET).download(path)
    if (error || !file) throw new UserFacingError(`A photo in "${titleOf(c, item)}" could not be read. Open it, add the photo again, and publish.`)
    let out
    try {
      out = await sharp(Buffer.from(await file.arrayBuffer())).rotate().resize(1200, 1200, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 82 }).toBuffer({ resolveWithObject: true })
    } catch { throw new UserFacingError(`A photo in "${titleOf(c, item)}" is not an image we can use. Replace it and publish again.`) }
    const name = `${id}-${createHash('sha256').update(out.data).digest('hex').slice(0, 8)}`
    p.photo = name
    p.size = [out.info.width, out.info.height]
    files.push({ path: `assets/${COLLECTIONS[c].folder}/${name}.webp`, content: out.data })
  }
  return files
}

async function guardPress(ref: string, changes: Change[]) {
  const gone = changes.filter((ch) => ch.collection === 'press' && !ch.after)
  if (!gone.length) return
  const used = await readPressInUse(ref)
  if (gone.some((ch) => used.has(ch.id))) {
    throw new UserFacingError('That article is also listed on a team member\'s page, so it cannot be removed from here yet. A developer needs to take it off their page first.')
  }
}

/** Commit, then record. Returns null when the site already matches. */
async function publishChanges(ctx: Awaited<ReturnType<typeof requirePublisher>>, head: string, files: SiteFiles, changes: Change[], photos: CommitFile[], undoOf: string | null) {
  await guardPress(head, changes)
  const { files: next, applied } = applyChanges(files, changes)
  const changed = (Object.keys(FILE_PATHS) as (keyof SiteFiles)[]).filter((k) => !sameItem(files[k], next[k]))
  if (!changed.length) return null
  const lines = applied.map(describeChange)
  const summary = (undoOf ? 'Undid: ' : '') + (lines.length === 1 ? lines[0] : `${lines.length} changes`)
  const sha = await commitFiles(head, `${summary}\n\n${lines.map((l) => `- ${l}`).join('\n')}\n\nPublished from Ecosystem.`,
    [...changed.map((k) => ({ path: FILE_PATHS[k], content: toFile(next[k]) })), ...photos])
  updateTag(WEBSITE_TAG)
  const { error } = await ctx.supabase.from('website_publishes').insert({
    org_id: ctx.orgId, commit_sha: sha, summary, changes: applied, undo_of: undoOf, published_by: ctx.userId,
  })
  if (error) console.error('[website] published, but not recorded:', sha, error.message)
  return { sha, recorded: !error }
}

export type PublishResult = { sha: string | null; count: number; recorded: boolean }

/** Put these drafts on the website, all in one go or not at all. */
export async function publishWebsiteDrafts(draftIds: string[]): Promise<PublishResult> {
  const ctx = await requirePublisher()
  const { supabase } = ctx
  const { data, error } = await supabase.from('website_drafts').select(DRAFT).in('id', draftIds.slice(0, 100)).order('updated_at')
  if (error) throw dbFailure('read those drafts', error)
  const drafts = (data ?? []) as DraftRow[]
  if (!drafts.length) throw new UserFacingError('There is nothing to publish. Someone may have published it already.')

  try {
    const head = await headSha()
    const files = await readSiteFiles({ ref: head, live: true })
    const changes: Change[] = [], photos: CommitFile[] = []
    for (const d of drafts) {
      const title = titleOf(d.collection, d.data ?? d.base)
      const now = onSite(files, d.collection, d.item_id)
      const after = d.action === 'delete' ? null : structuredClone(d.data!)
      if (after) {
        const problems = problemsWith(d.collection, after)
        if (problems.length) throw new UserFacingError(`"${title}" is not ready: ${problems[0]}.`)
        photos.push(...await preparePhotos(supabase, d.collection, d.item_id, after))
      }
      if (sameItem(now, after && { ...after, id: d.item_id })) continue   // already there
      if (!sameItem(now, d.base)) {
        throw new UserFacingError(`"${title}" was changed on the website after this draft was started. Open it and choose which version to keep.`)
      }
      changes.push({ collection: d.collection, id: d.item_id, after })
    }
    const done = await publishChanges(ctx, head, files, changes, photos, null)

    // Only as it was published: an edit saved in the last few seconds stays a draft.
    for (const d of drafts) {
      const { data: gone } = await supabase.from('website_drafts').delete().eq('id', d.id).eq('updated_at', d.updated_at).select('id')
      if (gone?.length) await removeUploads(supabase, [d.data])
    }
    revalidatePath(PATH)
    return { sha: done?.sha ?? null, count: changes.length, recorded: done?.recorded ?? true }
  } catch (err) { throw explainGithub(err) }
}

/** Put back what a publish replaced. Refused where something has changed since. */
export async function undoWebsitePublish(publishId: string): Promise<PublishResult> {
  const ctx = await requirePublisher()
  const target = (await fetchPublishes()).find((p) => p.id === publishId)
  if (!target || target.undone_at) throw new UserFacingError('That has already been undone.')
  try {
    const head = await headSha()
    const files = await readSiteFiles({ ref: head, live: true })
    const changes = [...target.changes].reverse().map((ch): Change => {
      if (!sameItem(onSite(files, ch.collection, ch.id), ch.after)) {
        throw new UserFacingError(`"${ch.title}" has changed on the website since then, so this cannot be undone in one step. Edit it instead.`)
      }
      return { collection: ch.collection, id: ch.id, after: ch.before, index: ch.index }
    })
    const done = await publishChanges(ctx, head, files, changes, [], publishId)
    const { error } = await ctx.supabase.from('website_publishes').update({ undone_at: new Date().toISOString() }).eq('id', publishId)
    if (error) console.error('[website] undone, but not marked:', error.message)
    revalidatePath(PATH)
    return { sha: done?.sha ?? null, count: changes.length, recorded: done?.recorded ?? true }
  } catch (err) { throw explainGithub(err) }
}

export async function websiteDeployState(sha: string): Promise<DeployState> {
  await requireEditor()
  if (!/^[0-9a-f]{40}$/.test(sha)) return 'unknown'
  return deployState(sha)
}
