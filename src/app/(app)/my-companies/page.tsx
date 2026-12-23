import { redirect } from 'next/navigation'
import { getUser } from '@/lib/user'
import {
  fetchAttributionClaims, fetchCoordinators, fetchMyReferredCompanies, fetchMySubmissions,
  fetchPartnerPipeline,
} from '@/lib/partner-companies'
import { fetchPartnerProjects } from '@/lib/projects'
import PartnerProjects from './_components/PartnerProjects'
import MyCompaniesClient from './_components/MyCompaniesClient'

/**
 * The partner's own companies.
 *
 * Submissions are pipeline entries now, not a separate partner_companies table. That change is
 * what makes the stage on each card real: it is read from the entry, so when a coordinator moves
 * the card on the board the partner's view follows with nothing to keep in step.
 *
 * RLS returns only what this partner sourced, so the same query that gives a coordinator the whole
 * pipeline gives a partner their own list — no separate endpoint, and no way for one partner to
 * see another's leads.
 */
export default async function MyCompaniesPage() {
  const user = await getUser()
  if (!user) redirect('/login')
  if (!['franchise_partner', 'founder', 'admin', 'associate'].includes(user.role ?? '')) {
    redirect('/dashboard')
  }

  const [submissions, coordinators, pipeline, referred, claims, projects] = await Promise.all([
    fetchMySubmissions(),
    fetchCoordinators(),
    fetchPartnerPipeline(),
    // The other half of "my companies": ones already on file when this partner introduced them,
    // tagged to them by an admin or coordinator rather than re-entered as a duplicate.
    fetchMyReferredCompanies(),
    // Where their claims have got to. Silence between "I told you about them" and the credit
    // appearing is what sent partners back to WhatsApp last time; RLS narrows this to their own.
    fetchAttributionClaims(),
    // Prefunding projects a founder/admin credited to this partner (20261014000000).
    fetchPartnerProjects(),
  ])

  const awaiting = claims.filter((c) => c.status === 'pending_coordinator' || c.status === 'pending_founder')

  return (
    <MyCompaniesClient
      submissions={submissions}
      coordinators={coordinators}
      stages={pipeline?.stages ?? []}
      referred={referred}
      awaiting={awaiting}
      projects={<PartnerProjects projects={projects} />}
    />
  )
}
