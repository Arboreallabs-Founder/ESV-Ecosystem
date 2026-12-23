/**
 * The public website's content, as this app edits it: the shape of each kind of item, what it needs
 * before it can go live, and how a change is applied to the site's files.
 *
 * Pure and shared by the browser and the server. The files themselves live in the website's repo
 * (tools/events/events.json and so on), whose build scripts are what turn them into pages.
 */

export type Collection = 'upcoming' | 'past' | 'opening' | 'story' | 'press'
export type Photo = { photo: string; alt: string; size: [number, number] }
export type Block = { h: string; p?: string[]; list?: string[] }
export type Post = { title: string; lede: string; blocks: Block[]; close: string; cta: [string, string]; photos: Photo[] }

export type UpcomingItem = {
  id: string; kind: 'card' | 'tba'; title: string; mode: 'offline' | 'online'
  // card
  when?: string; ends?: string; recurring?: boolean; text?: string; facts?: [string, string][]
  register?: { url: string; for?: string }; about?: { label: string; href: string }
  speakers?: { team: string; name: string; role: string }[]
  // tba
  type?: string; meta?: string
}
export type PastItem = Photo & {
  id: string; title: string; when: string; place: string; mode: 'offline' | 'online'; role: string; text: string
  recurring?: boolean; fit?: 'contain'; post: Post
}
export type StoryItem = Photo & { id: string; when: string; facts: [string, string][]; card?: { title: string; text: string }; post: Post }
export type OpeningItem = {
  id?: string; title: string; team?: string; location?: string; type?: string; summary: string
  do?: string[]; bring?: string[]; apply?: string
}
export type PressItem = {
  id: string; publication: string; title: string; date: string; dateLabel: string; url: string; topic: string
  coverageType: string; typeLabel: string; featured: boolean; mentions: string; verificationStatus: string
  /** Name of a story that is not on the site yet. Becomes an entry in "stories" when published. */
  newTopic?: string
}
export type Item = UpcomingItem | PastItem | StoryItem | OpeningItem | PressItem
export type AnyItem = Record<string, unknown>

export type SiteFiles = {
  events: { upcoming?: UpcomingItem[]; past: PastItem[] } & AnyItem
  press: { stories: Record<string, string>; items: PressItem[] } & AnyItem
  stories: { stories: StoryItem[] } & AnyItem
  openings: { openings: OpeningItem[] } & AnyItem
}
export const FILE_PATHS: Record<keyof SiteFiles, string> = {
  events: 'tools/events/events.json',
  press: 'tools/press/press.json',
  stories: 'tools/careers/stories.json',
  openings: 'tools/careers/openings.json',
}

export const COLLECTIONS: Record<Collection, { one: string; many: string; add: string; folder: 'events' | 'careers' | null }> = {
  upcoming: { one: 'Upcoming event', many: 'Upcoming', add: 'Add upcoming event', folder: null },
  past: { one: 'Past event', many: 'Past events', add: 'Add past event', folder: 'events' },
  opening: { one: 'Open role', many: 'Open roles', add: 'Add role', folder: null },
  story: { one: 'Team story', many: 'Team stories', add: 'Add story', folder: 'careers' },
  press: { one: 'Press article', many: 'Press', add: 'Add article', folder: null },
}
export const isCollection = (v: unknown): v is Collection => typeof v === 'string' && v in COLLECTIONS

const LEADS = ['founder', 'admin']
export const canPublishWebsite = (role: string | null | undefined) => LEADS.includes(role ?? '')
export const canEditCollection = (role: string | null | undefined, c: Collection) =>
  LEADS.includes(role ?? '') || (role === 'hr' && c !== 'press')

/** A photo waiting in our storage, rather than one already on the site. */
export const UPLOAD = 'upload:'
export const uploadPath = (photo: string | undefined) => (photo?.startsWith(UPLOAD) ? photo.slice(UPLOAD.length) : null)

/** Every photo in an item: the main one, then the gallery. */
export function photosOf(item: AnyItem): Photo[] {
  const post = item.post as Post | undefined
  return [...(item.photo ? [item as unknown as Photo] : []), ...(post?.photos ?? []).filter((p) => p.photo)]
}

export function slugify(text: string): string {
  const s = text.normalize('NFKD').replace(/[\u0300-\u036f'\u2019]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '')
  return s || 'item'
}
export function uniqueId(text: string, taken: Iterable<string>): string {
  const base = slugify(text), used = new Set(taken)
  if (!used.has(base)) return base
  let n = 2
  while (used.has(`${base}-${n}`)) n++
  return `${base}-${n}`
}

/** Roles added by hand in the file have no id. */
export const itemId = (item: Item): string => item.id ?? slugify((item as OpeningItem).title ?? '')

export function listOf(files: SiteFiles, c: Collection): Item[] {
  switch (c) {
    case 'upcoming': return files.events.upcoming ?? []
    case 'past': return files.events.past
    case 'opening': return files.openings.openings
    case 'story': return files.stories.stories
    case 'press': return files.press.items
  }
}

export function titleOf(c: Collection, item: AnyItem | null | undefined): string {
  if (!item) return 'Untitled'
  const post = item.post as Post | undefined
  const card = item.card as { title?: string } | undefined
  const t = c === 'story' ? (card?.title || post?.title) : item.title
  return (typeof t === 'string' && t.trim()) || 'Untitled'
}

/** Equal whatever order the keys are in, so a file reformatted by hand is not read as an edit. */
export function sameItem(a: unknown, b: unknown): boolean {
  return canonical(a) === canonical(b)
}
function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`
  if (v && typeof v === 'object') {
    return `{${Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([k, x]) => `${JSON.stringify(k)}:${canonical(x)}`).join(',')}}`
  }
  return JSON.stringify(v ?? null)
}

// ── Dates ────────────────────────────────────────────────────────────────────
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

/** "5 March 2026", from "2026-03-05". */
export function longDate(date: string): string {
  const [y, m, d] = date.split('-').map(Number)
  return y && m && d ? `${d} ${MONTHS[m - 1]} ${y}` : ''
}
/** "5 Mar 2026", as the press list writes it. */
export const shortDate = (date: string) => longDate(date).replace(/ ([A-Z][a-z]{2})[a-z]* /, ' $1 ')

/** "Wednesday 2 December 2026, 4 to 6 pm". */
export function eventWhen(date: string, from?: string, to?: string): string {
  if (!longDate(date)) return ''
  const day = `${DAYS[new Date(`${date}T00:00:00Z`).getUTCDay()]} ${longDate(date)}`
  const clock = (t: string) => {
    const [h, m] = t.split(':').map(Number)
    return { text: `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''}`, half: h < 12 ? 'am' : 'pm' }
  }
  if (!from) return day
  const a = clock(from), b = to ? clock(to) : null
  if (!b) return `${day}, ${a.text} ${a.half}`
  return `${day}, ${a.text}${a.half === b.half ? '' : ` ${a.half}`} to ${b.text} ${b.half}`
}
/** The start time back out of that line ("16:00"), or '' when it was worded some other way. */
export function startOf(when: string | undefined): string {
  const m = when?.match(/,\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?(?:\s*to\s*\d{1,2}(?::\d{2})?\s*(am|pm))?$/i)
  const half = (m?.[3] ?? m?.[4])?.toLowerCase()
  if (!m || !half || Number(m[1]) > 12) return ''
  return `${String((Number(m[1]) % 12) + (half === 'pm' ? 12 : 0)).padStart(2, '0')}:${m[2] ?? '00'}`
}
/** When the announcement comes off the site: the end time, or the end of the day. */
export const eventEnds = (date: string, from?: string, to?: string) =>
  `${date}T${to && (!from || to > from) ? to : '23:59'}:00+05:30`

export const todayIst = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10)

// ── A new item ───────────────────────────────────────────────────────────────
export const PITCH: [string, string] = ['Pitch to us', 'https://ecosystem.earlyseedventures.com/apply']
export const POST_LINKS: [string, string][] = [
  PITCH,
  ['Invest with us', 'invest.html'],
  ['See upcoming events', 'events.html#upcoming'],
  ['See our bootcamps', 'bootcamps.html'],
  ['See our openings', 'careers.html#openings'],
  ['Write to us', 'mailto:info@earlyseedventures.com'],
]
export const COVERAGE_TYPES: { value: string; label: string; shown: string }[] = [
  { value: 'editorial', label: 'News article', shown: 'News' },
  { value: 'roundup', label: 'Roundup', shown: 'Roundup' },
  { value: 'press-release', label: 'Press release', shown: 'Press release' },
  { value: 'sponsored', label: 'Sponsored', shown: 'Partner content' },
  { value: 'aggregator', label: 'News aggregator', shown: 'News aggregator' },
]

export function blankItem(c: Collection): AnyItem {
  const post = (cta: [string, string]): Post => ({ title: '', lede: '', blocks: [{ h: '', p: [''] }], close: '', cta, photos: [] })
  switch (c) {
    case 'upcoming': return { kind: 'card', title: '', when: '', ends: '', mode: 'offline', text: '', facts: [['Where', '']], speakers: [] }
    case 'past': return { title: '', when: '', place: '', mode: 'offline', role: '', text: '', photo: '', alt: '', size: [0, 0], post: post(PITCH) }
    case 'opening': return { title: '', team: '', location: 'Mumbai', type: 'Full-time', summary: '', do: [''], bring: [''] }
    case 'story': return { when: '', photo: '', alt: '', size: [0, 0], facts: [['What', '']], card: { title: '', text: '' }, post: post(['See our openings', 'careers.html#openings']) }
    case 'press': return { publication: '', title: '', date: '', dateLabel: '', url: '', topic: '', coverageType: 'editorial', typeLabel: 'News', featured: false, mentions: '', verificationStatus: 'unverified' }
  }
}

/** Trim, and drop the empty rows a form leaves behind. Unknown fields are kept: the site's files carry notes. */
export function tidy(c: Collection, raw: AnyItem): AnyItem {
  const trim = (v: unknown): unknown => typeof v === 'string' ? v.trim()
    : Array.isArray(v) ? v.map(trim)
    : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, trim(x)])) : v
  const x = trim(raw) as AnyItem
  const lines = (v: unknown) => (v as string[] | undefined)?.filter(Boolean)
  const drop = (o: AnyItem, k: string, empty: boolean) => { if (empty) delete o[k] }

  if (x.facts) x.facts = (x.facts as [string, string][]).filter(([k, v]) => k && v)
  if (x.post) {
    const post = x.post as Post
    post.blocks = post.blocks.map((b) => {
      const out: AnyItem = { ...b, p: lines(b.p), list: lines(b.list) }
      drop(out, 'p', !(out.p as string[] | undefined)?.length)
      drop(out, 'list', !(out.list as string[] | undefined)?.length)
      return out as unknown as Block
    }).filter((b) => b.h || b.p || b.list)
    post.photos = post.photos.filter((p) => p.photo)
  }
  if (c === 'upcoming') {
    const keep = x.kind === 'tba' ? ['id', 'kind', 'type', 'title', 'meta', 'mode'] : null
    if (keep) for (const k of Object.keys(x)) drop(x, k, !keep.includes(k))
    else {
      drop(x, 'type', true); drop(x, 'meta', true)
      drop(x, 'recurring', !x.recurring)
      drop(x, 'register', !(x.register as { url?: string } | undefined)?.url)
      const about = x.about as { label?: string; href?: string } | undefined
      drop(x, 'about', !about?.label && !about?.href)
      if (x.speakers) x.speakers = (x.speakers as { team: string }[]).filter((s) => s.team)
      drop(x, 'speakers', !(x.speakers as unknown[] | undefined)?.length)
      drop(x, 'facts', !(x.facts as unknown[] | undefined)?.length)
    }
  }
  if (c === 'past') { drop(x, 'recurring', !x.recurring); drop(x, 'fit', !x.fit) }
  if (c === 'opening') {
    x.do = lines(x.do); x.bring = lines(x.bring)
    for (const k of ['team', 'location', 'type', 'apply', 'do', 'bring']) drop(x, k, !x[k] || (Array.isArray(x[k]) && !(x[k] as unknown[]).length))
  }
  if (c === 'press') { x.dateLabel = shortDate(String(x.date ?? '')) || x.dateLabel; drop(x, 'newTopic', !x.newTopic) }
  return x
}

// ── What it still needs ──────────────────────────────────────────────────────
const isHttps = (v: unknown) => { try { return typeof v === 'string' && new URL(v).protocol === 'https:' } catch { return false } }
const isWeb = (v: unknown) => isHttps(v) || (typeof v === 'string' && /^http:\/\/[^\s]+$/.test(v))
/** A page on the site ("invest.html#top"), a web address, or an email link. */
const isLink = (v: unknown) => typeof v === 'string' && (isWeb(v) || /^[a-z0-9-]+\.html(#[\w-]+)?$/.test(v) || /^mailto:[^\s@]+@[^\s@]+$/.test(v))

/** Everything that stops an item going live, in words for whoever is filling in the form. */
export function problemsWith(c: Collection, raw: AnyItem): string[] {
  const x = tidy(c, raw), out: string[] = []
  const need = (v: unknown, what: string) => { if (typeof v !== 'string' || !v.trim()) out.push(`${what} is missing`) }

  // The site's build stops on "{{", and [words](link) in text becomes a real link.
  const walk = (v: unknown) => {
    if (typeof v === 'string') {
      if (v.includes('{{') || v.includes('}}')) out.push('Remove the double curly brackets')
      for (const m of v.matchAll(/\[[^\]]+\]\(([^)]+)\)/g)) if (!isLink(m[1])) out.push(`The link "${m[1].slice(0, 60)}" does not look right`)
    } else if (v && typeof v === 'object') Object.values(v).forEach(walk)
  }
  walk(x)

  const checkPhoto = (p: Partial<Photo>, what: string) => {
    if (!p.photo) { out.push(`${what} is missing`); return }
    if (!uploadPath(p.photo) && !/^[a-z0-9][a-z0-9_-]*$/i.test(p.photo)) out.push(`${what} has an unexpected name`)
    if (!(Number.isInteger(p.size?.[0]) && Number.isInteger(p.size?.[1]) && p.size![0] > 0 && p.size![1] > 0)) out.push(`${what} has no size: add it again`)
    if (!p.alt) out.push(`${what} needs a description`)
  }
  const checkPost = (p: Post) => {
    need(p.title, 'The story headline'); need(p.lede, 'The story introduction'); need(p.close, 'The closing line')
    if (!p.blocks.length) out.push('The story has no text')
    p.blocks.forEach((b, i) => {
      need(b.h, `The heading of section ${i + 1}`)
      if (!b.p && !b.list) out.push(`Section ${i + 1} has no text`)
    })
    if (!p.cta?.[0] || !isLink(p.cta?.[1])) out.push('The button at the end needs words and a link')
    p.photos.forEach((ph, i) => checkPhoto(ph, `Gallery photo ${i + 1}`))
  }

  if (c === 'upcoming' || c === 'past') {
    need(x.title, 'The title')
    if (x.mode !== 'offline' && x.mode !== 'online') out.push('Choose in person or online')
  }
  if (c === 'upcoming' && x.kind !== 'tba' && x.kind !== 'card') out.push('Choose an announcement or a placeholder')
  if (c === 'upcoming' && x.kind === 'tba') { need(x.type, 'The kind of event'); need(x.meta, 'The line under the title') }
  if (c === 'upcoming' && x.kind !== 'tba') {
    const u = x as unknown as UpcomingItem
    need(u.when, 'The date'); need(u.text, 'The description')
    if (u.when && (!u.ends || Number.isNaN(Date.parse(u.ends)))) out.push('The end date is missing')
    if (u.register && !isHttps(u.register.url)) out.push('The registration link must start with https://')
    if (u.about && (!u.about.label || !isLink(u.about.href))) out.push('The second button needs words and a link')
    u.speakers?.forEach((s) => {
      if (!/^[a-z0-9-]+$/.test(s.team)) out.push('Choose the speaker from the list')
      need(s.name, 'A speaker\'s name'); need(s.role, 'A speaker\'s description')
    })
  }
  if (c === 'past') {
    need(x.when, 'The date'); need(x.place, 'The place'); need(x.role, 'Our part in it'); need(x.text, 'The short summary')
    checkPhoto(x as unknown as Photo, 'The main photo')
    checkPost(x.post as Post)
  }
  if (c === 'story') {
    need(x.when, 'The date')
    const card = x.card as StoryItem['card']
    if (card) { need(card.title, 'The card title'); need(card.text, 'The card text') }
    checkPhoto(x as unknown as Photo, 'The main photo')
    checkPost(x.post as Post)
  }
  if (c === 'opening') {
    need(x.title, 'The role title'); need(x.summary, 'The summary')
    if (x.apply && !isHttps(x.apply)) out.push('The application link must start with https://')
  }
  if (c === 'press') {
    need(x.publication, 'The publication'); need(x.title, 'The headline'); need(x.mentions, 'How we are mentioned')
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(x.date ?? ''))) out.push('The date is missing')
    if (!isWeb(x.url)) out.push('The article link is missing or not a web address')
    if (!x.topic && !x.newTopic) out.push('Choose the story it belongs to')
    if (!COVERAGE_TYPES.some((t) => t.value === x.coverageType)) out.push('Choose the kind of coverage')
    need(x.typeLabel, 'The coverage label')
    if (x.verificationStatus !== 'verified') out.push('Confirm that you have opened the article and it names us')
  }
  return [...new Set(out)]
}

// ── Applying changes ─────────────────────────────────────────────────────────
export type Change = { collection: Collection; id: string; after: AnyItem | null; index?: number }
export type AppliedChange = { collection: Collection; id: string; title: string; before: AnyItem | null; after: AnyItem | null; index: number }

/** Where a new item goes: dated events by date, above the "to be announced" lines; past events newest first. */
function insertAt(c: Collection, list: Item[], item: AnyItem): number {
  if (c === 'past') return 0
  if (c !== 'upcoming') return list.length
  const u = item as unknown as UpcomingItem
  if (u.kind === 'tba') return list.length
  const i = (list as UpcomingItem[]).findIndex((x) => x.kind === 'tba' || (x.ends ?? '') > (u.ends ?? ''))
  return i < 0 ? list.length : i
}

/** The files with the changes made, and what each one replaced. The input is not touched. */
export function applyChanges(files: SiteFiles, changes: Change[]): { files: SiteFiles; applied: AppliedChange[] } {
  const next = structuredClone(files)
  next.events.upcoming ??= []
  const applied: AppliedChange[] = []
  for (const ch of changes) {
    const list = listOf(next, ch.collection) as unknown as AnyItem[]
    const at = list.findIndex((x) => itemId(x as unknown as Item) === ch.id)
    const before = at < 0 ? null : structuredClone(list[at])
    let after: AnyItem | null = null
    if (ch.after) {
      after = { id: ch.id, ...structuredClone(ch.after) }
      after.id = ch.id
      if (ch.collection === 'press' && after.newTopic) {
        const name = String(after.newTopic)
        const known = Object.entries(next.press.stories).find(([, n]) => n.toLowerCase() === name.toLowerCase())
        const topic = known?.[0] ?? uniqueId(name, Object.keys(next.press.stories))
        next.press.stories[topic] = known?.[1] ?? name
        after.topic = topic
        delete after.newTopic
      }
    }
    const index = at >= 0 ? at : ch.index !== undefined ? Math.min(ch.index, list.length) : after ? insertAt(ch.collection, list as unknown as Item[], after) : -1
    if (after) list.splice(index, at >= 0 ? 1 : 0, after)
    else if (at >= 0) list.splice(at, 1)
    if (before || after) applied.push({ collection: ch.collection, id: ch.id, title: titleOf(ch.collection, after ?? before), before, after, index })
  }
  return { files: next, applied }
}

/** As the website's own tools write it, so a publish changes only the lines it means to. */
export const toFile = (data: unknown) => JSON.stringify(data, null, 2) + '\n'

const LABEL: Record<Collection, string> = { upcoming: 'upcoming event', past: 'past event', opening: 'open role', story: 'team story', press: 'press article' }
export function describeChange(c: Pick<AppliedChange, 'collection' | 'title' | 'before' | 'after'>): string {
  return `${!c.after ? 'Removed' : c.before ? 'Updated' : 'Added'} ${LABEL[c.collection]}: ${c.title}`
}
