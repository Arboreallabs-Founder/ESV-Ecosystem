import { cache } from 'react'
import { createClient } from '@/lib/supabase/server'
import type { Pipeline, PipelineEntry } from './types'

/** Pipeline id -> entries still at the first stage with nobody assigned. Empty if it cannot be read. */
export const fetchNewEntryCounts = cache(async (): Promise<Record<string, number>> => {
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('new_pipeline_entry_counts')
  if (error) return {}
  return Object.fromEntries(((data ?? []) as Array<{ pipeline_id: string; new_count: number }>).map((r) => [r.pipeline_id, Number(r.new_count)]))
})

/** The pipelines this person has pinned. */
export const fetchPinnedPipelineIds = cache(async (): Promise<string[]> => {
  const supabase = await createClient()
  const { data, error } = await supabase.from('pipeline_pins').select('pipeline_id')
  return error ? [] : (data ?? []).map((r) => r.pipeline_id as string)
})

/** The pipelines this person has hidden from their list. */
export const fetchHiddenPipelineIds = cache(async (): Promise<string[]> => {
  const supabase = await createClient()
  const { data, error } = await supabase.from('pipeline_hidden').select('pipeline_id')
  return error ? [] : (data ?? []).map((r) => r.pipeline_id as string)
})

/** The number beside Pipelines in the menu: new entries, leaving out what this person has hidden. */
export const fetchNewEntryTotal = cache(async (): Promise<number> => {
  const [counts, hidden] = await Promise.all([fetchNewEntryCounts(), fetchHiddenPipelineIds()])
  return Object.entries(counts).reduce((n, [id, c]) => (hidden.includes(id) ? n : n + c), 0)
})

export const fetchPipelines = cache(async (): Promise<Pipeline[]> => {
  const supabase = await createClient()
  const [{ data: pipelines }, { data: stages }, { data: counts }] = await Promise.all([
    supabase.from('pipelines').select('*').order('created_at', { ascending: true }),
    supabase.from('pipeline_stages').select('*').order('position', { ascending: true }),
    supabase.from('pipeline_entries').select('pipeline_id'),
  ])

  return (pipelines ?? []).map((p) => ({
    ...p,
    stages: (stages ?? []).filter((s) => s.pipeline_id === p.id),
    entry_count: (counts ?? []).filter((e) => e.pipeline_id === p.id).length,
  }))
})

export const fetchPipeline = cache(async (id: string): Promise<Pipeline | null> => {
  const supabase = await createClient()
  const [{ data: p }, { data: stages }, { data: counts }] = await Promise.all([
    supabase.from('pipelines').select('*').eq('id', id).single(),
    supabase
      .from('pipeline_stages')
      .select('*, questions:pipeline_stage_questions(*), tasks:pipeline_stage_tasks(*)')
      .eq('pipeline_id', id)
      .order('position', { ascending: true }),
    supabase.from('pipeline_entries').select('pipeline_id').eq('pipeline_id', id),
  ])
  if (!p) return null
  const withQuestions = (stages ?? []).map((s: any) => ({
    ...s,
    questions: (s.questions ?? []).sort((a: any, b: any) => a.position - b.position),
    tasks: ((s.tasks ?? []) as Array<{ position: number }>).sort((a, b) => a.position - b.position),
  }))
  return { ...p, stages: withQuestions, entry_count: (counts ?? []).length }
})

export const fetchPipelineEntries = cache(async (pipelineId: string): Promise<PipelineEntry[]> => {
  const supabase = await createClient()
  const { data } = await supabase
    .from('pipeline_entries')
    .select('*, form:forms(title), form_link:form_links(created_by, label, creator:users!created_by(name)), assignees:pipeline_entry_assignees(user_id, user:users(name, photo_url)), active_deals(id)')
    .eq('pipeline_id', pipelineId)
    .order('submitted_at', { ascending: false })

  return (data ?? []).map((e: any) => ({
    ...e,
    form: e.form ?? null,
    link_creator: e.form_link?.creator ?? null,
    form_link_label: e.form_link?.label ?? null,
    assignees: (e.assignees ?? []).map((a: any) => ({ user_id: a.user_id, name: a.user?.name ?? 'Unknown', photo_url: a.user?.photo_url ?? null })),
    has_active_deal: (e.active_deals?.length ?? 0) > 0,
  }))
})
