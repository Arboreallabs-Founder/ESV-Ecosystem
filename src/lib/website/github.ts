// Server only: holds the website token.
import { UserFacingError } from '@/lib/action-errors'
import { FILE_PATHS, type SiteFiles } from './content'

/**
 * The website's repo. Reading works without a token, since the repo is public; publishing needs
 * WEBSITE_GITHUB_TOKEN, a fine-grained token for that one repo with Contents (read and write) and
 * Commit statuses (read).
 */
const REPO = process.env.WEBSITE_GITHUB_REPO || 'EarlySDE-Hades/ESV-Website'
const BRANCH = process.env.WEBSITE_GITHUB_BRANCH || 'main'
const token = () => process.env.WEBSITE_GITHUB_TOKEN || null

export const WEBSITE_URL = (process.env.WEBSITE_URL || 'https://esvwebsite.vercel.app').replace(/\/$/, '')
export const WEBSITE_TAG = 'website-content'
export const canReachGithub = () => token() !== null

class GithubError extends Error {
  constructor(readonly status: number, step: string) { super(`GitHub ${status}: ${step}`) }
}

async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const auth = token()
  const res = await fetch(`https://api.github.com/repos/${REPO}${path}`, {
    cache: 'no-store', signal: AbortSignal.timeout(20_000), ...init,
    headers: {
      accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'user-agent': 'ecosystem-website-editor',
      ...(auth ? { authorization: `Bearer ${auth}` } : {}), ...(init.body ? { 'content-type': 'application/json' } : {}),
    },
  })
  if (!res.ok) {
    console.error('[website] github', init.method ?? 'GET', path, res.status)
    throw new GithubError(res.status, path)
  }
  return res.json() as Promise<T>
}

/** What went wrong, for the person pressing the button. */
export function explainGithub(err: unknown): UserFacingError {
  if (err instanceof UserFacingError) return err
  const status = err instanceof GithubError ? err.status : 0
  if (status === 401) return new UserFacingError('The website key has expired or is wrong. An admin needs to replace WEBSITE_GITHUB_TOKEN.')
  if (status === 403 || status === 404) return new UserFacingError('The website key is not allowed to change the website. It needs "Contents: read and write" on the website repo.')
  if (status === 409 || status === 422) return new UserFacingError('The website changed while this was publishing. Nothing was published; try again.')
  return new UserFacingError('Could not reach GitHub, so nothing was published. Try again in a minute.')
}

export const headSha = async () => (await api<{ object: { sha: string } }>(`/git/ref/heads/${BRANCH}`)).object.sha

async function readFile(path: string, ref: string, live: boolean): Promise<string> {
  const auth = token()
  const url = auth ? `https://api.github.com/repos/${REPO}/contents/${path}?ref=${ref}` : `https://raw.githubusercontent.com/${REPO}/${ref}/${path}`
  const res = await fetch(url, {
    signal: AbortSignal.timeout(15_000),
    headers: auth ? { accept: 'application/vnd.github.raw+json', authorization: `Bearer ${auth}`, 'user-agent': 'ecosystem-website-editor' } : {},
    ...(live ? { cache: 'no-store' as const } : { next: { revalidate: 60, tags: [WEBSITE_TAG] } }),
  })
  if (!res.ok) throw new GithubError(res.status, path)
  return res.text()
}

/** The content files. `live` skips the one-minute cache: always use it before writing. */
export async function readSiteFiles({ ref = BRANCH, live = false } = {}): Promise<SiteFiles> {
  const entries = await Promise.all(Object.entries(FILE_PATHS).map(async ([key, path]) => [key, JSON.parse(await readFile(path, ref, live))]))
  return Object.fromEntries(entries) as SiteFiles
}
/** Press articles that a team member's page lists by id. Removing one would stop the site building. */
export async function readPressInUse(ref: string): Promise<Set<string>> {
  const data = JSON.parse(await readFile('tools/team/profiles.json', ref, true)) as { people: { press?: string[] }[] }
  return new Set(data.people.flatMap((p) => p.press ?? []))
}

/** People with a page on the site, who can be shown as speakers. Names come from their page addresses. */
export async function readTeam(): Promise<{ slug: string; name: string }[]> {
  try {
    const data = JSON.parse(await readFile('tools/team/profiles.json', BRANCH, false)) as { people: { slug: string }[] }
    return data.people.map(({ slug }) => ({ slug, name: slug.split('-').map((w) => w[0].toUpperCase() + w.slice(1)).join(' ') }))
  } catch { return [] }
}

export type WebsitePhoto = { slug: string; name: string; url: string }
/** Everyone with a photo on the site's Team page, whether or not they have a page of their own. */
export async function readTeamPhotos(): Promise<WebsitePhoto[]> {
  const files = await api<{ name: string; type: string }[]>(`/contents/assets/team?ref=${BRANCH}`)
  return files.filter((f) => f.type === 'file' && /^[a-z0-9-]+\.webp$/.test(f.name)).map((f) => {
    const slug = f.name.slice(0, -5)
    return { slug, name: slug.split('-').filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(' '), url: `${WEBSITE_URL}/assets/team/${f.name}` }
  })
}

export type CommitFile = { path: string; content: string | Buffer }
/** One commit on top of `parent`. Fails, changing nothing, if somebody else has pushed since. */
export async function commitFiles(parent: string, message: string, files: CommitFile[]): Promise<string> {
  const base = await api<{ tree: { sha: string } }>(`/git/commits/${parent}`)
  const tree = await Promise.all(files.map(async (f) => {
    if (typeof f.content === 'string') return { path: f.path, mode: '100644', type: 'blob', content: f.content }
    const blob = await api<{ sha: string }>('/git/blobs', { method: 'POST', body: JSON.stringify({ content: f.content.toString('base64'), encoding: 'base64' }) })
    return { path: f.path, mode: '100644', type: 'blob', sha: blob.sha }
  }))
  const made = await api<{ sha: string }>('/git/trees', { method: 'POST', body: JSON.stringify({ base_tree: base.tree.sha, tree }) })
  const commit = await api<{ sha: string }>('/git/commits', { method: 'POST', body: JSON.stringify({ message, tree: made.sha, parents: [parent] }) })
  await api(`/git/refs/heads/${BRANCH}`, { method: 'PATCH', body: JSON.stringify({ sha: commit.sha, force: false }) })
  return commit.sha
}

export type DeployState = 'building' | 'live' | 'failed' | 'unknown'
/** How Vercel is getting on with a commit. It reports back to GitHub as the "Vercel" status. */
export async function deployState(sha: string): Promise<DeployState> {
  try {
    const { statuses } = await api<{ statuses: { context: string; state: string }[] }>(`/commits/${sha}/status`)
    const s = statuses.find((x) => x.context.startsWith('Vercel'))?.state
    return s === 'success' ? 'live' : s === 'failure' || s === 'error' ? 'failed' : 'building'
  } catch { return 'unknown' }
}
