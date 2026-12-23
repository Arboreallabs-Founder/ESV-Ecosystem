'use server'

import { revalidatePath } from 'next/cache'
import { UserFacingError, dbFailure } from '@/lib/action-errors'
import { requireRole } from '@/lib/guards'
import { notify } from '@/lib/notifications'
import { GENERAL_LEAD_KINDS } from '@/lib/types'
import type { GeneralLeadKind } from '@/lib/types'
import { createProject, setProjectPartner } from './projects'

/* General leads (20261223075532): one text box from a partner, turned into whatever it needs to be.
   RLS enforces all of this independently; the guards make a refusal readable. */

const MAX = 4000

function cleanBody(text: string) {
  const body = text.trim()
  if (!body) throw new UserFacingError('Write a line about the lead first.')
  if (body.length > MAX) throw new UserFacingError(`Keep it under ${MAX} characters.`)
  return body
}

async function requireCoordinator() {
  const ctx = await requireRole(['founder', 'admin', 'associate', 'general'])
  if (!['founder', 'admin'].includes(ctx.role)) {
    const { data } = await ctx.supabase.from('users').select('is_sgp_coordinator').eq('id', ctx.userId).maybeSingle()
    if (!(data as { is_sgp_coordinator?: boolean } | null)?.is_sgp_coordinator) {
      throw new UserFacingError('Only an SGP Coordinator can handle general leads.')
    }
  }
  return ctx
}

/** A partner raises a lead. */
export async function raiseGeneralLead(text: string): Promise<void> {
  const { supabase, userId, orgId } = await requireRole(['franchise_partner'])
  const body = cleanBody(text)
  const { data: me } = await supabase.from('users').select('franchise_partner_id').eq('id', userId).maybeSingle()
  const partnerId = (me as { franchise_partner_id?: string | null } | null)?.franchise_partner_id
  if (!partnerId) {
    throw new UserFacingError('Your account is not linked to a partner record yet. Ask Earlyseed Ventures to set that up.')
  }
  const { error } = await supabase.from('general_leads')
    .insert({ org_id: orgId, partner_id: partnerId, raised_by: userId, body })
  if (error) throw dbFailure('send that lead', error)
  revalidatePath('/general-leads')
}

/** A coordinator logs a lead a partner gave them by phone or WhatsApp. */
export async function raiseGeneralLeadFor(partnerId: string, text: string): Promise<void> {
  const { supabase, userId, orgId } = await requireCoordinator()
  const body = cleanBody(text)
  if (!partnerId) throw new UserFacingError('Choose which partner this came from.')
  const { error } = await supabase.from('general_leads')
    .insert({ org_id: orgId, partner_id: partnerId, raised_by: userId, body })
  if (error) throw dbFailure('save that lead', error)
  revalidatePath('/general-leads')
}

type Ctx = Awaited<ReturnType<typeof requireCoordinator>>
type LeadRow = { id: string; org_id: string; partner_id: string; raised_by: string | null; body: string }

/** Take an open lead. The status check means two people handling it at once cannot both win. */
async function take(ctx: Ctx, id: string, patch: Record<string, unknown>): Promise<LeadRow> {
  const { data, error } = await ctx.supabase.from('general_leads')
    .update({ ...patch, handled_by: ctx.userId, handled_at: new Date().toISOString() })
    .eq('id', id).eq('status', 'open')
    .select('id, org_id, partner_id, raised_by, body')
  if (error) throw dbFailure('update that lead', error)
  if (!data?.length) throw new UserFacingError('This lead has already been handled. Reload to see what happened.')
  return data[0] as LeadRow
}

/** Tell everyone who signs in as this partner. */
async function tellPartner(ctx: Ctx, lead: LeadRow, title: string, body: string | null) {
  const { data } = await ctx.supabase.from('users').select('id').eq('franchise_partner_id', lead.partner_id)
  await notify(ctx.supabase, {
    orgId: lead.org_id,
    userIds: ((data ?? []) as Array<{ id: string }>).map((u) => u.id),
    actorId: ctx.userId,
    kind: 'form_submitted',
    title, body, link: '/general-leads',
  })
}

/**
 * Turn a lead into a company, an investor referral, a project or a task, carrying the partner's words.
 *
 * Companies and investors go to the SGP Desk rather than straight into the database, so the
 * duplicate check and the two sign-offs before a partner is credited still happen.
 */
export async function convertGeneralLead(input: {
  id: string
  kind: GeneralLeadKind
  name: string
  assigneeId?: string | null
}): Promise<void> {
  const ctx = await requireCoordinator()
  const name = input.name.trim()
  if (!(GENERAL_LEAD_KINDS as readonly string[]).includes(input.kind)) throw new UserFacingError('Choose what this lead becomes.')
  if (!name) throw new UserFacingError('Give it a name.')
  if (input.kind === 'task' && !input.assigneeId) throw new UserFacingError('Choose who the task goes to.')
  if (input.kind === 'company' && ctx.role === 'general') {
    throw new UserFacingError('A general user cannot add to the SGP board. Ask a founder, admin or associate to convert this one.')
  }

  const lead = await take(ctx, input.id, { status: 'converted', converted_to: input.kind, converted_name: name })
  let link: string
  try {
    link = await create(ctx, lead, input.kind, name, input.assigneeId ?? null)
  } catch (err) {
    // Nothing was made, so the lead goes back in the queue instead of claiming it was.
    const { error } = await ctx.supabase.from('general_leads')
      .update({ status: 'open', converted_to: null, converted_name: null, handled_by: null, handled_at: null })
      .eq('id', lead.id)
    if (error) console.error('[general-leads] could not reopen after a failed conversion:', error.message)
    throw err
  }
  const { error } = await ctx.supabase.from('general_leads').update({ converted_link: link }).eq('id', lead.id)
  if (error) console.error('[general-leads] link not saved:', error.message)

  await tellPartner(ctx, lead, 'Your lead is being taken forward', name)
  for (const p of ['/general-leads', '/sgp-desk', '/my-companies', '/investors']) revalidatePath(p)
}

/** Make the thing, and say where it is. */
async function create(ctx: Ctx, lead: LeadRow, kind: GeneralLeadKind, name: string, assigneeId: string | null): Promise<string> {
  const { supabase, userId, orgId, role } = ctx

  if (kind === 'company') {
    const { data: pipeline, error: pErr } = await supabase.from('pipelines')
      .select('id, stages:pipeline_stages(id, stage_type)').eq('is_partner_intake', true).eq('org_id', orgId!).maybeSingle()
    if (pErr) throw dbFailure('find the partner pipeline', pErr)
    const stages = (pipeline?.stages ?? []) as Array<{ id: string; stage_type: string }>
    const first = stages.find((s) => s.stage_type === 'lead')
    if (!pipeline || !first) throw new UserFacingError('No partner pipeline with a Lead stage has been set up yet.')
    const { error } = await supabase.from('pipeline_entries').insert({
      pipeline_id: pipeline.id, stage_id: first.id, title: name,
      sourced_by_partner_id: lead.partner_id, partner_notes: lead.body,
    })
    if (error) throw dbFailure('add the company', error)
    return '/sgp-desk'
  }

  if (kind === 'investor') {
    const { error } = await supabase.from('partner_investor_referrals').insert({
      org_id: lead.org_id, partner_id: lead.partner_id, submitted_by: userId, name, notes: lead.body,
    })
    if (error) throw dbFailure('file the investor referral', error)
    return '/sgp-desk'
  }

  if (kind === 'project') {
    const id = await createProject({ name, notes: lead.body })
    // Only a founder or admin may credit a partner on a project; for anyone else it is left for them.
    if (['founder', 'admin'].includes(role)) {
      // The project exists by now, so a failure here must not send the lead back to be made twice.
      try { await setProjectPartner(id, lead.partner_id) }
      catch (err) { console.error('[general-leads] project not credited:', err) }
    }
    return `/projects/${id}`
  }

  const { data: partners } = await supabase.rpc('sgp_partner_names')
  const from = ((partners ?? []) as Array<{ id: string; name: string }>).find((p) => p.id === lead.partner_id)?.name
  const { error } = await supabase.from('tasks').insert({
    org_id: orgId, title: name, description: `Lead from ${from ?? 'a partner'}:\n${lead.body}`,
    assignee_id: assigneeId, assigned_by_id: userId, created_by: userId, priority: 'Medium', status: 'To Do',
  })
  if (error) throw dbFailure('create the task', error)
  await notify(supabase, {
    orgId, userIds: [assigneeId], actorId: userId, kind: 'task_assigned',
    title: name, body: `From a lead by ${from ?? 'a partner'}`, link: '/tasks',
  })
  return '/tasks'
}

/** Close a lead we are not taking forward. The partner sees the reply. */
export async function closeGeneralLead(id: string, reply: string): Promise<void> {
  const ctx = await requireCoordinator()
  const note = reply.trim()
  if (!note) throw new UserFacingError('Say why, so the partner knows.')
  const lead = await take(ctx, id, { status: 'closed', reply: note })
  await tellPartner(ctx, lead, 'Reply to your lead', note)
  revalidatePath('/general-leads')
}
