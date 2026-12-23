// Server only: imports the server Supabase client.
import { cache } from 'react'
import { createClient } from '@/lib/supabase/server'
import { getUser } from '@/lib/user'
import { photosOf, uploadPath, type AnyItem, type AppliedChange, type Collection } from './content'

export type WebsiteDraft = {
  id: string; collection: Collection; item_id: string; action: 'save' | 'delete'
  data: AnyItem | null; base: AnyItem | null; updated_at: string; editor: { name: string | null } | null
}
export type WebsitePublish = {
  id: string; commit_sha: string; summary: string; changes: AppliedChange[]; undo_of: string | null; undone_at: string | null
  published_at: string; publisher: { name: string | null } | null
}

/** Is there a website for this person's organisation, and may they edit it? False until 20261223120000 has run. */
export const hasWebsite = cache(async (): Promise<boolean> => {
  const user = await getUser()
  if (!user?.org_id || !['founder', 'admin', 'hr'].includes(user.role ?? '')) return false
  const supabase = await createClient()
  const { data, error } = await supabase.from('organizations').select('has_website').eq('id', user.org_id).maybeSingle()
  return !error && !!(data as { has_website?: boolean } | null)?.has_website
})

export async function fetchDrafts(): Promise<WebsiteDraft[]> {
  const supabase = await createClient()
  const { data, error } = await supabase.from('website_drafts')
    .select('id, collection, item_id, action, data, base, updated_at, editor:users!updated_by(name)')
    .order('updated_at', { ascending: false })
  if (error) console.error('[website] drafts read failed:', error.message)
  return (data ?? []) as unknown as WebsiteDraft[]
}

export async function fetchPublishes(): Promise<WebsitePublish[]> {
  const supabase = await createClient()
  const { data, error } = await supabase.from('website_publishes')
    .select('id, commit_sha, summary, changes, undo_of, undone_at, published_at, publisher:users!published_by(name)')
    .order('published_at', { ascending: false }).limit(50)
  if (error) console.error('[website] publishes read failed:', error.message)
  return (data ?? []) as unknown as WebsitePublish[]
}

export const MEDIA_BUCKET = 'website-media'
/** Temporary links to the uploaded photos in these items, by the name the item uses ("upload:…"). */
export async function signUploads(items: (AnyItem | null)[]): Promise<Record<string, string>> {
  const paths = [...new Set(items.flatMap((x) => (x ? photosOf(x) : [])).map((p) => uploadPath(p.photo)).filter((p) => p !== null))]
  if (!paths.length) return {}
  const supabase = await createClient()
  const { data } = await supabase.storage.from(MEDIA_BUCKET).createSignedUrls(paths, 3600)
  const out: Record<string, string> = {}
  for (const d of data ?? []) if (d.path && d.signedUrl) out[`upload:${d.path}`] = d.signedUrl
  return out
}
