import { redirect } from 'next/navigation'
import { getUser } from '@/lib/user'
import { fetchAssignableForSgp, isSgpCoordinator } from '@/lib/partner-companies'
import { fetchGeneralLeads, fetchLeadPartners } from '@/lib/general-leads'
import PartnerLeads from './_components/PartnerLeads'
import LeadQueue from './_components/LeadQueue'

/** Partners raise a lead here; coordinators turn it into whatever it needs to be. */
export default async function GeneralLeadsPage() {
  const user = await getUser()
  if (!user) redirect('/login')

  if (user.role === 'franchise_partner') {
    const { leads, ready } = await fetchGeneralLeads()
    return <PartnerLeads leads={leads} ready={ready} />
  }

  const isLead = ['founder', 'admin'].includes(user.role ?? '')
  const allowed = isLead || (['associate', 'general'].includes(user.role ?? '') && await isSgpCoordinator(user.id))
  if (!allowed) redirect('/dashboard')

  const [{ leads, ready }, partners, people] = await Promise.all([
    fetchGeneralLeads(), fetchLeadPartners(), fetchAssignableForSgp(),
  ])
  return (
    <LeadQueue
      leads={leads}
      ready={ready}
      partners={partners}
      people={people.map((p) => ({ id: p.id, name: p.name || p.email || 'Unnamed' }))}
    />
  )
}
