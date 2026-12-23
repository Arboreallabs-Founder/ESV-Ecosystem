import { beforeEach, describe, expect, it, vi } from 'vitest'
import sharp from 'sharp'
import rendered from '../fixtures/website/rendered.json'
import { FILE_PATHS, toFile } from '@/lib/website/content'

/* The publish and undo actions against a stand-in GitHub and database: what reaches the repo, and what stops it. */

type Row = Record<string, unknown>
const db: Record<string, Row[]> = {}
const storage = new Map<string, Buffer>()
let user = { role: 'founder' }

/** Just enough of the Supabase query builder for these actions. */
function table(name: string) {
  let rows = () => db[name], work: (() => Row[]) | null = null
  const q = {
    select: () => q, order: () => q, limit: () => q,
    eq: (k: string, v: unknown) => { const p = rows; rows = () => p().filter((r) => r[k] === v); return q },
    in: (k: string, v: unknown[]) => { const p = rows; rows = () => p().filter((r) => v.includes(r[k])); return q },
    insert: (r: Row) => { work = () => { const x = { id: `id${db[name].length}`, undone_at: null, ...r }; db[name].push(x); return [x] }; return q },
    update: (r: Row) => { work = () => rows().map((x) => Object.assign(x, r)); return q },
    delete: () => { work = () => { const gone = rows(); db[name] = db[name].filter((x) => !gone.includes(x)); return gone }; return q },
    maybeSingle: () => Promise.resolve({ data: (work ?? rows)()[0] ?? null, error: null }),
    then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: structuredClone((work ?? rows)()), error: null }).then(ok),
  }
  return q
}
const supabase = {
  from: table,
  storage: { from: () => ({
    download: async (p: string) => ({ data: storage.has(p) ? new Blob([new Uint8Array(storage.get(p)!)]) : null, error: null }),
    remove: async (ps: string[]) => { ps.forEach((p) => storage.delete(p)) },
  }) },
}
vi.mock('next/cache', () => ({ revalidatePath: vi.fn(), updateTag: vi.fn() }))
vi.mock('@/lib/guards', () => ({ requireRole: async (roles: string[]) => {
  if (!roles.includes(user.role)) throw new Error('Forbidden')
  return { supabase, userId: 'u', orgId: 'org', role: user.role }
} }))
vi.mock('@/lib/website/data', () => ({ hasWebsite: async () => true, MEDIA_BUCKET: 'website-media', signUploads: async () => ({}), fetchPublishes: async () => structuredClone(db.website_publishes) }))
process.env.WEBSITE_GITHUB_TOKEN = 'test'
const { publishWebsiteDrafts, saveWebsiteDraft, undoWebsitePublish } = await import('@/app/actions/website')

let repo: Map<string, string | Buffer>, commits: string[], raceOnce: boolean
const blobs = new Map<string, Buffer>(), trees = new Map<string, Row[]>()
function github(url: string, init: RequestInit = {}) {
  const path = url.split('/ESV-Website')[1], body = init.body ? JSON.parse(String(init.body)) : null
  const ok = (v: unknown) => new Response(typeof v === 'string' ? v : JSON.stringify(v))
  if (path.startsWith('/contents/')) return ok(String(repo.get(path.slice(10).split('?')[0])))
  if (path.startsWith('/git/ref/')) return ok({ object: { sha: `c${commits.length}` } })
  if (path === '/git/blobs') { const sha = `b${blobs.size}`; blobs.set(sha, Buffer.from(body.content, 'base64')); return ok({ sha }) }
  if (path === '/git/trees') { const sha = `t${trees.size}`; trees.set(sha, body.tree); return ok({ sha }) }
  if (path.startsWith('/git/commits/')) return ok({ tree: { sha: 'base' } })
  if (path === '/git/commits') return ok({ sha: `${body.tree}|${body.message}` })
  if (init.method === 'PATCH') {
    if (raceOnce) { raceOnce = false; return new Response('{}', { status: 422 }) }
    expect(body.force).toBe(false)
    const [tree, message] = body.sha.split('|')
    for (const f of trees.get(tree)!) repo.set(f.path as string, (f.content as string) ?? blobs.get(f.sha as string)!)
    commits.push(message)
    return ok({})
  }
  throw new Error(`unexpected ${path}`)
}
const json = (k: keyof typeof FILE_PATHS) => JSON.parse(String(repo.get(FILE_PATHS[k])))
const message = (e: unknown) => String((e as { digest?: string }).digest)

beforeEach(() => {
  db.website_drafts = []; db.website_publishes = []; storage.clear(); commits = []; raceOnce = false; user = { role: 'founder' }
  repo = new Map<string, string>([
    [FILE_PATHS.events, toFile({ upcoming: rendered.upcoming.slice(0, 3).map((r) => r.item), past: rendered.pastCards.map((r) => r.item) })],
    [FILE_PATHS.press, toFile({ stories: rendered.press.stories, items: rendered.press.items })],
    [FILE_PATHS.stories, toFile({ stories: rendered.storyPages.map((r) => r.item) })],
    [FILE_PATHS.openings, toFile({ careers: 'https://x.com', openings: [] })],
    ['tools/team/profiles.json', toFile({ people: [{ slug: 'a', press: [rendered.press.items[0].id] }] })],
  ])
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => github(url, init))
})

const role = { title: 'Investment Analyst', location: 'Mumbai', summary: 'Look at start-ups.', do: ['Research', ''] }

describe('publishing to the website', () => {
  it('adds a role in one commit, touching only its file, and undoes it exactly', async () => {
    const before = new Map(repo)
    const { id } = await saveWebsiteDraft({ collection: 'opening', id: null, data: role })
    expect(id).toBe('investment-analyst')
    expect(commits).toEqual([])
    const res = await publishWebsiteDrafts([db.website_drafts[0].id as string])
    expect(res.count).toBe(1)
    expect(json('openings').openings).toEqual([{ id, title: 'Investment Analyst', location: 'Mumbai', summary: 'Look at start-ups.', do: ['Research'] }])
    expect([...repo].filter(([k, v]) => before.get(k) !== v).map(([k]) => k)).toEqual([FILE_PATHS.openings])
    expect(commits[0]).toMatch(/^Added open role: Investment Analyst/)
    expect(db.website_drafts).toEqual([])
    await undoWebsitePublish(db.website_publishes[0].id as string)
    expect(new Map(repo)).toEqual(before)
    expect(db.website_publishes[0].undone_at).toBeTruthy()
    await expect(undoWebsitePublish(db.website_publishes[0].id as string)).rejects.toThrow()
  })
  it('turns an uploaded photo into a named WebP on the site, and clears the upload', async () => {
    storage.set('org/p.jpg', await sharp({ create: { width: 2000, height: 1000, channels: 3, background: 'red' } }).jpeg().toBuffer())
    const past = structuredClone(rendered.pastCards[3].item) as Row
    Object.assign(past, { title: 'New one', photo: 'upload:org/p.jpg', size: [2000, 1000] })
    await saveWebsiteDraft({ collection: 'past', id: null, data: past })
    await publishWebsiteDrafts([db.website_drafts[0].id as string])
    const item = json('events').past[0]
    expect(item).toMatchObject({ id: 'new-one', size: [1200, 600] })
    expect(item.photo).toMatch(/^new-one-[0-9a-f]{8}$/)
    expect((await sharp(repo.get(`assets/events/${item.photo}.webp`) as Buffer).metadata()).format).toBe('webp')
    expect(storage.size).toBe(0)
  })
  it('stops when the site\'s copy has changed since the draft began', async () => {
    const live = json('events').past[0]
    await saveWebsiteDraft({ collection: 'past', id: live.id, data: { ...live, title: 'Mine' } })
    const theirs = json('events'); theirs.past[0].title = 'Theirs'
    repo.set(FILE_PATHS.events, toFile(theirs))
    const err = await publishWebsiteDrafts([db.website_drafts[0].id as string]).catch((e) => e)
    expect(message(err)).toContain('was changed on the website')
    expect(commits).toEqual([]); expect(db.website_drafts).toHaveLength(1)
  })
  it('keeps the drafts when somebody else pushes at the same moment', async () => {
    await saveWebsiteDraft({ collection: 'opening', id: null, data: role })
    raceOnce = true
    expect(message(await publishWebsiteDrafts([db.website_drafts[0].id as string]).catch((e) => e))).toContain('try again')
    expect(db.website_drafts).toHaveLength(1); expect(db.website_publishes).toHaveLength(0)
    expect((await publishWebsiteDrafts([db.website_drafts[0].id as string])).count).toBe(1)
  })
  it('publishes all or nothing', async () => {
    await saveWebsiteDraft({ collection: 'opening', id: null, data: role })
    await saveWebsiteDraft({ collection: 'opening', id: null, data: { title: 'Half done' } })
    expect(message(await publishWebsiteDrafts(db.website_drafts.map((d) => d.id as string)).catch((e) => e))).toContain('"Half done" is not ready')
    expect(commits).toEqual([])
  })
  it('will not remove an article a team page depends on', async () => {
    const item = rendered.press.items[0]
    db.website_drafts = [{ id: 'd', collection: 'press', item_id: item.id, action: 'delete', data: null, base: item, updated_at: '1' }]
    expect(message(await publishWebsiteDrafts(['d']).catch((e) => e))).toContain('team member')
    expect(commits).toEqual([])
  })
  it('lets HR draft events, but not press, and not publish', async () => {
    user = { role: 'hr' }
    await saveWebsiteDraft({ collection: 'opening', id: null, data: role })
    await expect(saveWebsiteDraft({ collection: 'press', id: null, data: { title: 'x' } })).rejects.toThrow('Forbidden')
    await expect(publishWebsiteDrafts([db.website_drafts[0].id as string])).rejects.toThrow('Forbidden')
  })
})
