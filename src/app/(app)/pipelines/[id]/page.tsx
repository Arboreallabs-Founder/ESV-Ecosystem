import { notFound } from 'next/navigation'
import { getUser } from '@/lib/user'
import { fetchPipeline, fetchPipelineEntries } from '@/lib/pipelines'
import { fetchCompanyOptions } from '@/lib/companies'
import { createClient } from '@/lib/supabase/server'
import PipelineBoardClient from './PipelineBoardClient'

export default async function PipelinePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ entry?: string }> }) {
  const [{ id }, { entry: openEntryId }] = await Promise.all([params, searchParams])
  const supabase = await createClient()

  const [user, pipeline, entries, { data: teamRows }, { data: allForms }, companyOptions, { data: orgs }] = await Promise.all([
    getUser(),
    fetchPipeline(id),
    fetchPipelineEntries(id),
    supabase.from('users').select('id, name, photo_url').neq('role', 'franchise_partner').not('is_external', 'is', true).order('name'),
    supabase.from('forms').select('id, title, published, pipeline_id').order('created_at', { ascending: false }),
    fetchCompanyOptions(),
    supabase.from('organizations').select('id, name'),
  ])
  if (!pipeline) notFound()

  const canManage = ['founder', 'admin'].includes(user?.role ?? '')
  const role = user?.role ?? ''
  const organisation = ((orgs ?? []) as Array<{ id: string; name: string }>).find((o) => o.id === user?.org_id)?.name ?? 'Earlyseed Ventures'
  const teamMembers = (teamRows ?? []) as Array<{ id: string; name: string; photo_url: string | null }>
  const forms = (allForms ?? []) as Array<{ id: string; title: string; published: boolean; pipeline_id: string | null }>

  return (
    <PipelineBoardClient pipeline={pipeline} entries={entries} canManage={canManage} teamMembers={teamMembers} forms={forms} currentUserId={user?.id} companyOptions={companyOptions} currentUserName={user?.name ?? ''} currentUserEmail={user?.email ?? null} organisation={organisation}
      canWork={role !== 'franchise_partner' && !user?.is_external} canAccept={['founder', 'admin', 'associate'].includes(role)} openEntryId={openEntryId ?? null} />
  )
}
