import { redirect } from 'next/navigation'
import { getUser } from '@/lib/user'
import { canPublishWebsite, isCollection } from '@/lib/website/content'
import { fetchDrafts, fetchPublishes, hasWebsite, signUploads } from '@/lib/website/data'
import { canReachGithub, readSiteFiles, readTeam, WEBSITE_URL } from '@/lib/website/github'
import WebsiteClient from './_components/WebsiteClient'
import styles from './website.module.css'

/** Edit the public website's events, careers and press. HR drafts; founders and admins publish. */
export default async function WebsitePage({ searchParams }: { searchParams: Promise<{ open?: string }> }) {
  const user = await getUser()
  if (!user) redirect('/login')
  if (!(await hasWebsite())) redirect('/dashboard')

  const [files, drafts, publishes, team, { open }] = await Promise.all([
    readSiteFiles().catch((err) => { console.error('[website] read failed:', err); return null }),
    fetchDrafts(), fetchPublishes(), readTeam(), searchParams,
  ])
  if (!files) {
    return (
      <div>
        <h1 className={styles.pageTitle}>Website</h1>
        <div className={styles.error}>Could not read the website&apos;s content just now. Drafts are safe. Reload the page in a minute.</div>
      </div>
    )
  }
  const [collection, id] = (open ?? '').split(':')
  return (
    <WebsiteClient
      files={files}
      drafts={drafts}
      publishes={publishes}
      team={team}
      uploads={await signUploads(drafts.map((d) => d.data))}
      siteUrl={WEBSITE_URL}
      orgId={user.org_id ?? ''}
      role={user.role ?? ''}
      canPublish={canPublishWebsite(user.role) && canReachGithub()}
      setUp={canReachGithub()}
      open={isCollection(collection) && id ? { collection, id } : null}
    />
  )
}
