import { redirect } from 'next/navigation'
import { getUser } from '@/lib/user'
import { fetchPartnerForm } from '@/lib/partner-companies'
import PortalClient from './PortalClient'

/** My Links: the partner's one referral link. The database allows them only one (20260924000000). */
export default async function PortalPage() {
  const [user, form] = await Promise.all([getUser(), fetchPartnerForm()])
  if (!user) redirect('/login')

  return (
    <PortalClient
      linked={Boolean(user.franchise_partner_id)}
      formReady={Boolean(form?.published)}
      initialToken={(form?.links ?? []).find((l) => l.created_by === user.id)?.token ?? null}
    />
  )
}
