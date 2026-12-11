import { notFound, redirect } from 'next/navigation'
import { getUser } from '@/lib/user'
import { fetchInvestor } from '@/lib/investors'
import { createClient } from '@/lib/supabase/server'
import { getInvestorPortfolio } from '@/app/actions/investors'
import InvestorProfile from './_components/InvestorProfile'

/**
 * An investor's own page: preferences, who to call, and what they have backed.
 *
 * The list page has an overlay for a quick look; this is the page you send someone a link to and
 * the place the portfolio lives, which an overlay is the wrong shape for.
 */
export default async function InvestorProfilePage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  const user = await getUser()
  if (!user) redirect('/login')
  // Partners see the investor list but not the profile: portfolio and POC notes are the
  // proprietary part of this database.
  if (!['founder', 'admin', 'associate', 'general', 'hr'].includes(user.role ?? '')) {
    redirect('/investors')
  }

  const investor = await fetchInvestor(id)
  if (!investor) notFound()

  const canManage = ['founder', 'admin', 'associate', 'hr'].includes(user.role ?? '')
  const supabase = await createClient()
  const [{ data: team }, { data: internalUsers }, { data: partners }, esvDeals] = await Promise.all([
    supabase.from('users').select('id, name')
      .in('role', ['founder', 'admin', 'associate', 'general', 'hr']).order('name'),
    // The edit form needs the same option lists the grid gives it, or its dropdowns come up empty.
    supabase.from('users').select('id, name')
      .in('role', ['founder', 'admin', 'associate']).order('name'),
    ['founder', 'admin', 'hr'].includes(user.role ?? '')
      ? supabase.from('franchise_partners').select('id, name').order('name')
      : Promise.resolve({ data: [] }),
    // Deals they joined through ESV (Active Deals), as distinct from `investor.portfolio`, which is
    // only the companies someone typed in by hand. Roles that can't read deal investors get none.
    getInvestorPortfolio(id).catch(() => []),
  ])

  return (
    <InvestorProfile
      investor={investor}
      esvDeals={esvDeals}
      canManage={canManage}
      team={(team ?? []) as Array<{ id: string; name: string }>}
      internalUsers={(internalUsers ?? []) as Array<{ id: string; name: string }>}
      franchisePartners={(partners ?? []) as Array<{ id: string; name: string }>}
      userRole={user.role ?? 'associate'}
    />
  )
}
