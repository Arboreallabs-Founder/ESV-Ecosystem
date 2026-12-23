import { cache } from 'react'
import { createClient } from '@/lib/supabase/server'
import type { GeneralLead } from '@/lib/types'

/**
 * General leads, newest first. RLS does the scoping: a partner gets their own, a coordinator the
 * organisation's. `ready` is false until 20261223075532 has run, so the page can say so.
 */
export const fetchGeneralLeads = cache(async (): Promise<{ leads: GeneralLead[]; ready: boolean }> => {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('general_leads')
    .select('*, handler:users!handled_by(name)')
    .order('created_at', { ascending: false })
  if (error) {
    console.error('[general-leads] read failed:', error.message)
    return { leads: [], ready: false }
  }
  return { leads: (data ?? []) as unknown as GeneralLead[], ready: true }
})

/** The organisation's partners, names only: a coordinator who is an associate cannot read the table. */
export const fetchLeadPartners = cache(async (): Promise<Array<{ id: string; name: string }>> => {
  const supabase = await createClient()
  const { data } = await supabase.rpc('sgp_partner_names')
  return (data ?? []) as Array<{ id: string; name: string }>
})
