import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { getUser, isRecruitment } from '@/lib/user'
import { fetchUnreadNotificationCount } from '@/lib/notifications'
import { hasWebsite } from '@/lib/website/data'
import { isSgpApprover, isSgpCoordinator } from '@/lib/partner-companies'
import { fetchNewEntryTotal } from '@/lib/pipelines'
import { fetchClockSettings, fetchTodaysBirthdays } from '@/lib/hr-clock'
import AppShell from '@/app/_components/AppShell'

async function sgpPages(userId: string): Promise<string[]> {
  const [coordinator, approver] = await Promise.all([isSgpCoordinator(userId), isSgpApprover(userId)])
  return [...(coordinator ? ['/general-leads'] : []), ...(coordinator || approver ? ['/sgp-desk'] : [])]
}

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await getUser()
  if (!user) redirect('/login')

  const store = await cookies()
  const demoMode = store.get('demo_mode')?.value === '1' && user.email === 'demo@aalabs-demo.com'
  const demoPersona = store.get('demo_persona')?.value ?? 'founder'

  // Narrowed to founder/admin/hr only — associate/general lost clock-widget visibility
  // when the 'hr' role was introduced.
  const canSeeHrClock = ['founder', 'admin', 'hr'].includes(user.role ?? '')

  // In flight together. This layout renders before every page in the app, and these three were
  // awaited one after another — three sequential round trips to ap-south-1 on every single
  // navigation, before the page's own data had even been asked for.
  //
  // The bell asks for a count and nothing else: every role has notifications (an escalation can be
  // addressed to a partner), and the list itself is only fetched once somebody opens the panel.
  const [unreadCount, clockSettings, birthdaysToday, flagPages, newEntries, website] = await Promise.all([
    fetchUnreadNotificationCount(),
    canSeeHrClock ? fetchClockSettings() : Promise.resolve(null),
    canSeeHrClock ? fetchTodaysBirthdays() : Promise.resolve([]),
    // Every other internal role has Pipelines already; HR has it for the recruitment ones.
    user.role === 'hr' ? isRecruitment(user.id).then((on) => (on ? ['/pipelines'] : []))
      // The SGP pages turn away anyone without the flag, so only those with it are shown them.
      : ['associate', 'general'].includes(user.role ?? '') ? sgpPages(user.id) : Promise.resolve([]),
    // The number beside Pipelines: entries nobody has picked up.
    user.role === 'franchise_partner' ? Promise.resolve(0) : fetchNewEntryTotal(),
    hasWebsite(),
  ])

  return (
    <AppShell
      user={user}
      demoMode={demoMode}
      demoPersona={demoPersona}
      unreadCount={unreadCount}
      clockSettings={clockSettings}
      birthdaysToday={birthdaysToday}
      extraPages={website ? [...flagPages, '/admin/website'] : flagPages}
      pageCounts={{ '/pipelines': newEntries }}
    >
      {children}
    </AppShell>
  )
}
