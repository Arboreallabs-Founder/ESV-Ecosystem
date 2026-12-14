'use client'

import { Fragment, useEffect, useRef, useState, useTransition } from 'react'
import { createPortal } from 'react-dom'
import { useRouter, usePathname } from 'next/navigation'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import { WikiSidebarButton, WikiRoleProvider } from '@/app/_components/WikiPanel'
import { useTheme, isDarkTheme } from '@/app/_components/ThemeProvider'
import { switchDemoPersona, exitDemoMode } from '@/app/actions/demo'
import HrClockWidget from '@/app/_components/HrClockWidget'
import ConnectAssistant, { CONNECT_ASSISTANT_ROLES } from '@/app/_components/ConnectAssistant'
import { getMyNotifications, markNotificationsRead, markAllNotificationsRead } from '@/app/actions/notifications'
import type { AppNotification } from '@/lib/notifications'
import type { HrClockSettings, HrBirthday } from '@/lib/types'
import styles from '@/app/app-shell.module.css'

type UserRow = { id: string; name: string | null; role: string | null; email: string | null; photo_url?: string | null }

// The HR clock widget is narrower than general task access — founder/admin/hr only.
const CLOCK_WIDGET_ROLES = ['founder', 'admin', 'hr']

const ROLE_LABELS: Record<string, string> = {
  founder: 'Founder', admin: 'Admin', associate: 'Associate', franchise_partner: 'Partner', super_admin: 'Platform Admin', general: 'General', hr: 'HR',
}

function Icon({ d, d2 }: { d: string; d2?: string }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
      {d2 && <path d={d2} />}
    </svg>
  )
}

// Rendered in normal document flow as a sub-bar under the sidebar header, rather than a
// floating/absolute dropdown — the sidebar column is only ~230-270px wide with
// overflow-x:hidden, so anything wide enough to be legible and positioned outside the
// flow gets clipped no matter what. Staying in-flow sidesteps that entirely.
// `bare` skips the outer box styling for reuse inside <NavFlyout>, which already provides
// its own box (needed when the sidebar is collapsed to an icon rail — there's no column
// width left to render this in-flow at all).
function AlertsPanel({
  items, loading, unreadCount, onSelect, onMarkAll, bare,
}: {
  items: AppNotification[]
  loading: boolean
  unreadCount: number
  onSelect: (n: AppNotification) => void
  onMarkAll: () => void
  bare?: boolean
}) {
  const content = (
    <>
      <div className={styles.alertsDropdownHead}>
        Notifications
        {unreadCount > 0 && (
          <button type="button" className={styles.alertsMarkAll} onClick={onMarkAll}>Mark all read</button>
        )}
      </div>
      {loading ? (
        <div className={styles.alertsDropdownEmpty}>Loading…</div>
      ) : items.length === 0 ? (
        <div className={styles.alertsDropdownEmpty}>No new activity</div>
      ) : (
        items.map((n) => (
          <button
            key={n.id}
            type="button"
            className={`${styles.alertsDropdownItem} ${n.read_at ? '' : styles.alertsDropdownItemUnread}`}
            onClick={() => onSelect(n)}
          >
            <span className={styles.alertsDropdownItemTitle}>
              {!n.read_at && <span className={styles.alertsUnreadDot} aria-hidden="true" />}
              {n.title}
            </span>
            {n.body && <span className={styles.alertsDropdownItemMeta}>{n.body}</span>}
          </button>
        ))
      )}
    </>
  )
  return bare ? content : <div className={styles.alertsPanel}>{content}</div>
}

// Portaled to <body> and positioned from the anchor's own screen coordinates. Used for the
// collapsed icon rail, where a submenu genuinely has to render outside the ~64px column —
// unlike AlertsPanel's in-flow fix above, there's no "stay in the column" option here at all.
function NavFlyout({ anchor, onClose, children }: { anchor: HTMLElement; onClose: () => void; children: React.ReactNode }) {
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null)
  const flyoutRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const rect = anchor.getBoundingClientRect()
    setPos({ top: rect.top, left: rect.right + 8 })
  }, [anchor])

  useEffect(() => {
    function handleMouseDown(e: MouseEvent) {
      const target = e.target as Node
      if (flyoutRef.current?.contains(target)) return
      if (anchor.contains(target)) return
      onClose()
    }
    document.addEventListener('mousedown', handleMouseDown)
    return () => document.removeEventListener('mousedown', handleMouseDown)
  }, [anchor, onClose])

  if (!pos) return null

  return createPortal(
    <div ref={flyoutRef} className={styles.navFlyout} style={{ position: 'fixed', top: pos.top, left: pos.left }}>
      {children}
    </div>,
    document.body,
  )
}

type NavItem = { href: string; label: string; roles: string[]; icon: React.ReactNode; section?: string; badgeColor?: string }
type NavGroup = { group: true; label: string; roles: string[]; icon: React.ReactNode; children: NavItem[]; section?: string }
type NavEntry = NavItem | NavGroup

const NAV_ITEMS: NavEntry[] = [
  {
    href: '/dashboard',
    label: 'Dashboard',
    roles: ['founder', 'admin'],
    icon: <Icon d="M3.75 6A2.25 2.25 0 0 1 6 3.75h2.25A2.25 2.25 0 0 1 10.5 6v2.25a2.25 2.25 0 0 1-2.25 2.25H6a2.25 2.25 0 0 1-2.25-2.25V6ZM3.75 15.75A2.25 2.25 0 0 1 6 13.5h2.25a2.25 2.25 0 0 1 2.25 2.25V18a2.25 2.25 0 0 1-2.25 2.25H6A2.25 2.25 0 0 1 3.75 18v-2.25ZM13.5 6a2.25 2.25 0 0 1 2.25-2.25H18A2.25 2.25 0 0 1 20.25 6v2.25A2.25 2.25 0 0 1 18 10.5h-2.25a2.25 2.25 0 0 1-2.25-2.25V6ZM13.5 15.75a2.25 2.25 0 0 1 2.25-2.25H18a2.25 2.25 0 0 1 2.25 2.25V18A2.25 2.25 0 0 1 18 20.25h-2.25A2.25 2.25 0 0 1 13.5 18v-2.25Z" />,
  },
  {
    group: true,
    label: 'Tasks',
    roles: ['founder', 'admin', 'associate', 'general', 'hr'],
    section: 'Team',
    icon: <Icon d="M9 12.75 11.25 15 15 9.75M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />,
    children: [
      {
        href: '/tasks',
        label: 'Board',
        roles: ['founder', 'admin', 'associate', 'general', 'hr'],
        icon: <Icon d="M9 17V7m0 10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2m0 10a2 2 0 0 0 2 2h2a2 2 0 0 0 2-2M9 7a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2m0 10V7m0 10a2 2 0 0 0 2 2h2a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2a2 2 0 0 0-2 2" />,
        badgeColor: 'var(--color-primary)',
      },
      {
        href: '/my-todos',
        label: 'Personal To-Do List',
        roles: ['founder', 'admin', 'associate', 'general', 'hr'],
        icon: <Icon d="M9 12.75 11.25 15 15 9.75M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />,
        badgeColor: 'var(--color-accent)',
      },
      {
        href: '/tasks/recurring',
        label: 'Recurring',
        roles: ['founder', 'admin', 'associate', 'general', 'hr'],
        icon: <Icon d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0 3.181 3.183a8.25 8.25 0 0 0 13.803-3.7M4.031 9.865a8.25 8.25 0 0 1 13.803-3.7l3.181 3.182m0-4.991v4.99" />,
        badgeColor: 'var(--color-warning)',
      },
      {
        href: '/tasks/kpi',
        label: 'KPI',
        roles: ['founder', 'admin', 'associate', 'general', 'hr'],
        icon: <Icon d="M3 13.125C3 12.504 3.504 12 4.125 12h2.25c.621 0 1.125.504 1.125 1.125v6.75C7.5 20.496 6.996 21 6.375 21h-2.25A1.125 1.125 0 0 1 3 19.875v-6.75ZM9.75 8.625c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125v11.25c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 0 1-1.125-1.125V8.625ZM16.5 4.125c0-.621.504-1.125 1.125-1.125h2.25C20.496 3 21 3.504 21 4.125v15.75c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 0 1-1.125-1.125V4.125Z" />,
        badgeColor: 'var(--color-success)',
      },
      {
        href: '/tasks/update',
        label: 'Weekly Update',
        roles: ['founder', 'admin', 'associate', 'general', 'hr'],
        icon: <Icon d="M6 12 3.269 3.126A59.768 59.768 0 0 1 21.485 12 59.77 59.77 0 0 1 3.27 20.876L5.999 12Zm0 0h7.5" />,
        badgeColor: 'var(--color-primary-light)',
      },
    ],
  },
  {
    href: '/escalations',
    label: 'Escalations',
    roles: ['founder', 'admin', 'associate', 'franchise_partner'],
    section: 'Team',
    icon: <Icon d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126ZM12 15.75h.007v.008H12v-.008Z" />,
  },
  {
    href: '/bulletin',
    label: 'Bulletin Board',
    roles: ['founder', 'admin', 'associate', 'general', 'hr'],
    section: 'Team',
    icon: <Icon d="M10.34 15.84c-.688-.06-1.386-.09-2.09-.09H7.5a4.5 4.5 0 1 1 0-9h.75c.704 0 1.402-.03 2.09-.09m0 9.18c.253.962.584 1.892.985 2.783.247.55.06 1.21-.463 1.511l-.657.38c-.551.318-1.26.117-1.527-.461a20.845 20.845 0 0 1-1.44-4.282m3.102.65a25.05 25.05 0 0 1 4.66-.594m-4.66.594a20.7 20.7 0 0 1-1.62-.463m6.28-4.03a2.25 2.25 0 0 0 0-4.5m0 4.5v-4.5m0 4.5a25.05 25.05 0 0 1-4.66.594m4.66-5.094a25.05 25.05 0 0 0-4.66-.594m0 0V5.85m0 .001v3.9m0-3.9a2.25 2.25 0 0 0-4.66-.001" />,
  },
  {
    group: true,
    label: 'Events',
    roles: ['founder', 'admin', 'associate', 'general', 'hr'],
    section: 'Team',
    icon: <Icon d="M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 0 1 2.25-2.25h13.5A2.25 2.25 0 0 1 21 7.5v11.25m-18 0A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75m-18 0v-7.5A2.25 2.25 0 0 1 5.25 9h13.5A2.25 2.25 0 0 1 21 11.25v7.5" />,
    children: [
      {
        href: '/events',
        label: 'Upcoming Events',
        roles: ['founder', 'admin', 'associate', 'general', 'hr'],
        icon: <Icon d="M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 0 1 2.25-2.25h13.5A2.25 2.25 0 0 1 21 7.5v11.25m-18 0A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75m-18 0v-7.5A2.25 2.25 0 0 1 5.25 9h13.5A2.25 2.25 0 0 1 21 11.25v7.5" />,
        badgeColor: 'var(--color-success)',
      },
      {
        href: '/events/past',
        label: 'Past Events',
        roles: ['founder', 'admin', 'associate', 'general', 'hr'],
        icon: <Icon d="M12 6v6l4 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />,
        badgeColor: 'var(--color-accent)',
      },
      {
        href: '/events/kpi',
        label: 'Event KPIs',
        roles: ['founder', 'admin', 'associate', 'general', 'hr'],
        icon: <Icon d="M3 13.125C3 12.504 3.504 12 4.125 12h2.25c.621 0 1.125.504 1.125 1.125v6.75C7.5 20.496 6.996 21 6.375 21h-2.25A1.125 1.125 0 0 1 3 19.875v-6.75ZM9.75 8.625c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125v11.25c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 0 1-1.125-1.125V8.625ZM16.5 4.125c0-.621.504-1.125 1.125-1.125h2.25C20.496 3 21 3.504 21 4.125v15.75c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 0 1-1.125-1.125V4.125Z" />,
        badgeColor: 'var(--color-warning)',
      },
    ],
  },
  {
    href: '/hr',
    label: 'HR Zone',
    roles: ['founder', 'admin', 'associate', 'general', 'hr'],
    section: 'Team',
    icon: <Icon d="M12 4.5v15m7.5-7.5h-15" d2="M3.75 20.25h16.5a1.5 1.5 0 0 0 1.5-1.5V5.25a1.5 1.5 0 0 0-1.5-1.5H3.75a1.5 1.5 0 0 0-1.5 1.5v13.5a1.5 1.5 0 0 0 1.5 1.5Z" />,
  },
  {
    href: '/attendance',
    // Everyone internal: managers get the whole month here, everyone else their own statement.
    label: 'Attendance',
    roles: ['founder', 'admin', 'associate', 'general', 'hr'],
    section: 'Team',
    icon: <Icon d="M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 0 1 2.25-2.25h13.5A2.25 2.25 0 0 1 21 7.5v11.25m-18 0A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75m-18 0v-7.5A2.25 2.25 0 0 1 5.25 9h13.5A2.25 2.25 0 0 1 21 11.25v7.5" />,
  },
  {
    href: '/approvals',
    label: 'Approvals',
    roles: ['founder', 'admin', 'hr'],
    section: 'Team',
    icon: <Icon d="M9 12.75 11.25 15 15 9.75M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />,
  },
  {
    href: '/analytics',
    label: 'Analytics',
    // Founder/admin only for now — see the CAN_VIEW note in analytics/page.tsx.
    roles: ['founder', 'admin'],
    section: 'Team',
    icon: <Icon d="M3 3v18h18" d2="M7 15l4-5 3 3 5-7" />,
  },
  {
    href: '/engage',
    label: 'Engage',
    roles: ['founder', 'admin', 'associate', 'general', 'hr'],
    section: 'Team',
    icon: <Icon d="M21 11.25v8.25a1.5 1.5 0 0 1-1.5 1.5H5.25a1.5 1.5 0 0 1-1.5-1.5v-8.25M12 4.875A2.625 2.625 0 1 0 9.375 7.5H12m0-2.625V7.5m0-2.625A2.625 2.625 0 1 1 14.625 7.5H12m0 0V21m-8.625-9.75h18c.621 0 1.125-.504 1.125-1.125v-2.25c0-.621-.504-1.125-1.125-1.125h-18c-.621 0-1.125.504-1.125 1.125v2.25c0 .621.504 1.125 1.125 1.125Z" />,
  },
  {
    group: true,
    label: 'Active Deals',
    roles: ['founder', 'admin', 'associate', 'franchise_partner', 'general'],
    section: 'Deal Flow',
    icon: <Icon d="M9 12.75 11.25 15 15 9.75M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />,
    children: [
      {
        href: '/active-deals',
        label: 'Deals',
        roles: ['founder', 'admin', 'associate', 'franchise_partner', 'general'],
        icon: <Icon d="M3.75 9.776c.112-.017.227-.026.344-.026h15.812c.117 0 .232.009.344.026m-16.5 0a2.25 2.25 0 0 0-1.883 2.542l.857 6a2.25 2.25 0 0 0 2.227 1.932H19.05a2.25 2.25 0 0 0 2.227-1.932l.857-6a2.25 2.25 0 0 0-1.883-2.542m-16.5 0V6A2.25 2.25 0 0 1 6 3.75h3.879a1.5 1.5 0 0 1 1.06.44l2.122 2.12a1.5 1.5 0 0 0 1.06.44H18A2.25 2.25 0 0 1 20.25 9v.776" />,
        badgeColor: 'var(--color-primary)',
      },
      {
        // Closed deals, out of the working list. Narrower than Deals: a finished cap table and a
        // fee record is a different disclosure from the live pipeline.
        href: '/completed-deals',
        label: 'Completed',
        roles: ['founder', 'admin', 'associate'],
        icon: <Icon d="M9 12.75 11.25 15 15 9.75M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />,
        badgeColor: 'var(--color-primary)',
      },
      {
        href: '/admin/categories',
        label: 'Categories',
        roles: ['founder', 'admin'],
        icon: <Icon d="M9.568 3H5.25A2.25 2.25 0 0 0 3 5.25v4.318c0 .597.237 1.17.659 1.591l9.581 9.581c.699.699 1.78.872 2.607.33a18.095 18.095 0 0 0 5.223-5.223c.542-.827.369-1.908-.33-2.607L9.568 3Z" d2="M6 6h.008v.008H6V6Z" />,
        badgeColor: 'var(--color-accent)',
      },
    ],
  },
  {
    // Prefunding engagements (decks, projections, valuations…), moved out of Active Deals. External
    // users see it too, but only the projects they hold a role on (can_see_project, 20261014000000).
    href: '/projects',
    label: 'Projects',
    roles: ['founder', 'admin', 'associate', 'general', 'hr'],
    section: 'Deal Flow',
    icon: <Icon d="M2.25 13.5h3.86a2.25 2.25 0 0 1 2.012 1.244l.256.512a2.25 2.25 0 0 0 2.013 1.244h3.218a2.25 2.25 0 0 0 2.013-1.244l.256-.512a2.25 2.25 0 0 1 2.013-1.244h3.859M12 3v8.25m0 0-3-3m3 3 3-3m-9.75 12h15a2.25 2.25 0 0 0 2.25-2.25V6.75A2.25 2.25 0 0 0 19.5 4.5h-15a2.25 2.25 0 0 0-2.25 2.25v10.5A2.25 2.25 0 0 0 4.5 19.5Z" />,
  },
  {
    // All our deal IMs as one downloadable PDF (20261124000000). Founders/admins build it; every
    // internal user downloads.
    href: '/deal-book',
    label: 'Deal Book',
    roles: ['founder', 'admin', 'associate', 'general', 'hr'],
    section: 'Deal Flow',
    icon: <Icon d="M12 6.042A8.967 8.967 0 0 0 6 3.75c-1.052 0-2.062.18-3 .512v14.25A8.987 8.987 0 0 1 6 18c2.305 0 4.408.867 6 2.292m0-14.25a8.966 8.966 0 0 1 6-2.292c1.052 0 2.062.18 3 .512v14.25A8.987 8.987 0 0 0 18 18a8.967 8.967 0 0 0-6 2.292m0-14.25v14.25" />,
  },
  {
    href: '/deal-desk',
    label: 'Deal Desk',
    roles: ['founder', 'admin', 'associate'],
    section: 'Deal Flow',
    icon: <Icon d="M2.25 12.76c0 1.6 1.123 2.994 2.707 3.227 1.068.157 2.148.279 3.238.364.466.037.893.281 1.153.671L12 21l2.652-3.978c.26-.39.687-.634 1.153-.67 1.09-.086 2.17-.208 3.238-.365 1.584-.233 2.707-1.626 2.707-3.228V6.741c0-1.602-1.123-2.995-2.707-3.228A48.394 48.394 0 0 0 12 3c-2.392 0-4.744.175-7.043.513C3.373 3.746 2.25 5.14 2.25 6.741v6.018Z" />,
  },
  {
    href: '/pipelines',
    label: 'Pipelines',
    roles: ['founder', 'admin', 'associate', 'general'],
    section: 'Deal Flow',
    icon: <Icon d="M3 3h6v6H3zM15 3h6v6h-6zM3 15h6v6H3zM15 15h6v6h-6zM9 6h6M6 9v6M18 9v6" />,
  },
  {
    href: '/sgp-desk',
    label: 'SGP Desk',
    roles: ['founder', 'admin', 'associate'],
    section: 'Deal Flow',
    icon: <Icon d="M18 18.72a9.1 9.1 0 0 0 3.74-.78 3 3 0 0 0-4.68-3.32M18 18.72a9.1 9.1 0 0 1-11.96 0M18 18.72V18a5.97 5.97 0 0 0-.94-3.22M6.04 18.72A9.1 9.1 0 0 1 2.3 17.94a3 3 0 0 1 4.68-3.32M6.04 18.72V18c0-1.2.34-2.31.94-3.22M15 6.75a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z" />,
    badgeColor: 'var(--color-accent)',
  },
  {
    href: '/my-companies',
    label: 'My Companies',
    roles: ['franchise_partner'],
    section: 'Deal Flow',
    icon: <Icon d="M3.75 21h16.5M4.5 3h15M5.25 3v18m13.5-18v18M9 6.75h1.5m-1.5 3h1.5m-1.5 3h1.5m3-6H15m-1.5 3H15m-1.5 3H15M9 21v-3.375c0-.621.504-1.125 1.125-1.125h3.75c.621 0 1.125.504 1.125 1.125V21" />,
    badgeColor: 'var(--color-accent)',
  },
  {
    href: '/forms',
    // "& Share" stays in the label deliberately: sharing is a tab inside this page now, and the
    // word is the only thing in the nav that says an associate can issue their own link.
    label: 'Forms & Share',
    roles: ['founder', 'admin', 'associate'],
    section: 'Deal Flow',
    icon: <Icon d="M9 12h6m-6 4h6m2 5H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5.586a1 1 0 0 1 .707.293l5.414 5.414a1 1 0 0 1 .293.707V19a2 2 0 0 1-2 2Z" />,
  },
  {
    href: '/referrals',
    label: 'Refer to ESV',
    roles: ['founder', 'admin', 'associate', 'general', 'hr'],
    section: 'Deal Flow',
    icon: <Icon d="M13.19 8.688a4.5 4.5 0 0 1 1.242 7.244l-4.5 4.5a4.5 4.5 0 0 1-6.364-6.364l1.757-1.757m13.35-.622 1.757-1.757a4.5 4.5 0 0 0-6.364-6.364l-4.5 4.5a4.5 4.5 0 0 0 1.242 7.244" />,
  },
  {
    href: '/companies',
    label: 'Companies',
    roles: ['founder', 'admin', 'associate', 'general'],
    section: 'Database',
    icon: <Icon d="M3.75 21h16.5M4.5 3h15M5.25 3v18m13.5-18v18M9 6.75h1.5m-1.5 3h1.5m-1.5 3h1.5m3-6H15m-1.5 3H15m-1.5 3H15M9 21v-3.375c0-.621.504-1.125 1.125-1.125h3.75c.621 0 1.125.504 1.125 1.125V21" />,
  },
  {
    href: '/investors',
    label: 'Investors',
    roles: ['founder', 'admin', 'associate', 'franchise_partner', 'general', 'hr'],
    section: 'Database',
    icon: <Icon d="M2.25 18 9 11.25l4.306 4.306a11.95 11.95 0 0 1 5.814-5.518l2.74-1.22m0 0-5.94-2.281m5.94 2.28-2.28 5.941" />,
  },
  {
    href: '/earnings',
    label: 'My Earnings',
    roles: ['franchise_partner'],
    icon: <Icon d="M12 6v12m-3-2.818.879.659c1.171.879 3.07.879 4.242 0 1.172-.879 1.172-2.303 0-3.182C13.536 12.219 12.768 12 12 12c-.725 0-1.45-.22-2.003-.659-1.106-.879-1.106-2.303 0-3.182s2.9-.879 4.006 0l.415.33M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />,
  },
  {
    href: '/admin/partners',
    label: 'Partners',
    roles: ['founder', 'admin', 'hr'],
    section: 'Database',
    icon: <Icon d="M15 19.128a9.38 9.38 0 0 0 2.625.372 9.337 9.337 0 0 0 4.121-.952 4.125 4.125 0 0 0-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 0 1 8.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0 1 11.964-3.07M12 6.375a3.375 3.375 0 1 1-6.75 0 3.375 3.375 0 0 1 6.75 0Zm8.25 2.25a2.625 2.625 0 1 1-5.25 0 2.625 2.625 0 0 1 5.25 0Z" />,
  },
  {
    href: '/admin/referrals',
    label: 'Referral Links',
    roles: ['founder', 'admin'],
    section: 'Admin',
    icon: <Icon d="M13.19 8.688a4.5 4.5 0 0 1 1.242 7.244l-4.5 4.5a4.5 4.5 0 0 1-6.364-6.364l1.757-1.757m13.35-.622 1.757-1.757a4.5 4.5 0 0 0-6.364-6.364l-4.5 4.5a4.5 4.5 0 0 0 1.242 7.244" />,
  },
  {
    href: '/admin/expense',
    label: 'ESV Expense',
    roles: ['founder', 'admin'],
    section: 'Admin',
    icon: <Icon d="M15.75 15.75V18m-7.5-6.75h.008v.008H8.25v-.008Zm0 2.25h.008v.008H8.25V13.5Zm0 2.25h.008v.008H8.25v-.008Zm0 2.25h.008v.008H8.25V18Zm2.498-6.75h.007v.008h-.007v-.008Zm0 2.25h.007v.008h-.007V13.5Zm0 2.25h.007v.008h-.007v-.008Zm0 2.25h.007v.008h-.007V18Zm2.504-6.75h.008v.008h-.008v-.008Zm0 2.25h.008v.008h-.008V13.5Zm0 2.25h.008v.008h-.008v-.008Zm0 2.25h.008v.008h-.008V18Zm2.498-6.75h.008v.008h-.008v-.008Zm0 2.25h.008v.008h-.008V13.5ZM8.25 6h7.5v2.25h-7.5V6ZM12 2.25c-1.892 0-3.758.11-5.593.322C5.307 2.7 4.5 3.65 4.5 4.757V19.5a2.25 2.25 0 0 0 2.25 2.25h10.5a2.25 2.25 0 0 0 2.25-2.25V4.757c0-1.108-.806-2.057-1.907-2.185A48.507 48.507 0 0 0 12 2.25Z" />,
  },
  {
    href: '/admin/activity-log',
    label: 'Activity Log',
    roles: ['founder', 'admin'],
    section: 'Admin',
    icon: <Icon d="M12 6.75a5.25 5.25 0 0 1 5.25 5.25v9m-10.5 0v-9a5.25 5.25 0 0 1 5.25-5.25M3.75 21h16.5M9 12h.008v.008H9V12Zm.375 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Zm4.125 0h.008v.008H13.5V12Zm.375 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0ZM9 15h.008v.008H9V15Zm.375 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Zm4.125 0h.008v.008H13.5V15Zm.375 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0ZM9 18h.008v.008H9V18Zm.375 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Zm4.125 0h.008v.008H13.5V18Zm.375 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Z" />,
  },
  {
    href: '/admin/users',
    label: 'Admin',
    roles: ['founder', 'admin'],
    section: 'Admin',
    icon: <Icon
      d="M10.343 3.94c.09-.542.56-.94 1.11-.94h1.093c.55 0 1.02.398 1.11.94l.149.894c.07.424.384.764.78.93.398.164.855.142 1.205-.108l.737-.527a1.125 1.125 0 0 1 1.45.12l.773.774c.39.389.44 1.002.12 1.45l-.527.737c-.25.35-.272.806-.107 1.204.165.397.505.71.93.78l.893.15c.543.09.94.559.94 1.109v1.094c0 .55-.397 1.02-.94 1.11l-.894.149c-.424.07-.764.383-.929.78-.165.398-.143.854.107 1.204l.527.738c.32.447.269 1.06-.12 1.45l-.774.773a1.125 1.125 0 0 1-1.449.12l-.738-.527c-.35-.25-.806-.272-1.203-.107-.398.165-.71.505-.781.929l-.149.894c-.09.542-.56.94-1.11.94h-1.094c-.55 0-1.019-.398-1.11-.94l-.148-.894c-.071-.424-.384-.764-.781-.93-.398-.164-.854-.142-1.204.108l-.738.527c-.447.32-1.06.269-1.45-.12l-.773-.774a1.125 1.125 0 0 1-.12-1.45l.527-.737c.25-.35.272-.806.108-1.204-.165-.397-.506-.71-.93-.78l-.894-.15c-.542-.09-.94-.56-.94-1.109v-1.094c0-.55.398-1.02.94-1.11l.894-.149c.424-.07.764-.383.93-.78.165-.398.143-.854-.108-1.204l-.526-.738a1.125 1.125 0 0 1 .12-1.45l.773-.773a1.125 1.125 0 0 1 1.45-.12l.737.527c.35.25.807.272 1.204.107.397-.165.71-.505.78-.929l.15-.894Z"
      d2="M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z"
    />,
  },
  {
    href: '/portal',
    label: 'My Links',
    roles: ['franchise_partner'],
    icon: <Icon d="M13.19 8.688a4.5 4.5 0 0 1 1.242 7.244l-4.5 4.5a4.5 4.5 0 0 1-6.364-6.364l1.757-1.757m13.35-.622 1.757-1.757a4.5 4.5 0 0 0-6.364-6.364l-4.5 4.5a4.5 4.5 0 0 0 1.242 7.244" />,
  },
]

// One icon per nav section header (Deal Flow / Team / Database / Admin).
const SECTION_ICONS: Record<string, React.ReactNode> = {
  'Deal Flow': <Icon d="M3.75 13.5 10.5 3v7.5h6l-6.75 10.5v-7.5h-6Z" />,
  Team: <Icon d="M15 19.128a9.38 9.38 0 0 0 2.625.372 9.337 9.337 0 0 0 4.121-.952 4.125 4.125 0 0 0-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 0 1 8.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0 1 11.964-3.07M12 6.375a3.375 3.375 0 1 1-6.75 0 3.375 3.375 0 0 1 6.75 0Zm8.25 2.25a2.625 2.625 0 1 1-5.25 0 2.625 2.625 0 0 1 5.25 0Z" />,
  Database: <Icon d="M20.25 6.375c0 2.278-3.694 4.125-8.25 4.125S3.75 8.653 3.75 6.375m16.5 0c0-2.278-3.694-4.125-8.25-4.125S3.75 4.097 3.75 6.375m16.5 0v11.25c0 2.278-3.694 4.125-8.25 4.125s-8.25-1.847-8.25-4.125V6.375m16.5 0v3.75m-16.5-3.75v3.75m16.5 0v3.75C20.25 16.153 16.556 18 12 18s-8.25-1.847-8.25-4.125v-3.75" />,
  Admin: <Icon
    d="M10.343 3.94c.09-.542.56-.94 1.11-.94h1.093c.55 0 1.02.398 1.11.94l.149.894c.07.424.384.764.78.93.398.164.855.142 1.205-.108l.737-.527a1.125 1.125 0 0 1 1.45.12l.773.774c.39.389.44 1.002.12 1.45l-.527.737c-.25.35-.272.806-.107 1.204.165.397.505.71.93.78l.893.15c.543.09.94.559.94 1.109v1.094c0 .55-.397 1.02-.94 1.11l-.894.149c-.424.07-.764.383-.929.78-.165.398-.143.854.107 1.204l.527.738c.32.447.269 1.06-.12 1.45l-.774.773a1.125 1.125 0 0 1-1.449.12l-.738-.527c-.35-.25-.806-.272-1.203-.107-.398.165-.71.505-.781.929l-.149.894c-.09.542-.56.94-1.11.94h-1.094c-.55 0-1.019-.398-1.11-.94l-.148-.894c-.071-.424-.384-.764-.781-.93-.398-.164-.854-.142-1.204.108l-.738.527c-.447.32-1.06.269-1.45-.12l-.773-.774a1.125 1.125 0 0 1-.12-1.45l.527-.737c.25-.35.272-.806.108-1.204-.165-.397-.506-.71-.93-.78l-.894-.15c-.542-.09-.94-.56-.94-1.109v-1.094c0-.55.398-1.02.94-1.11l.894-.149c.424-.07.764-.383.93-.78.165-.398.143-.854-.108-1.204l-.526-.738a1.125 1.125 0 0 1 .12-1.45l.773-.773a1.125 1.125 0 0 1 1.45-.12l.737.527c.35.25.807.272 1.204.107.397-.165.71-.505.78-.929l.15-.894Z"
    d2="M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z"
  />,
}

const DEMO_PERSONAS = [
  { value: 'founder', label: 'Founder' },
  { value: 'admin', label: 'Admin' },
  { value: 'associate', label: 'Associate' },
  { value: 'franchise_partner', label: 'Partner' },
  { value: 'general', label: 'General' },
  { value: 'hr', label: 'HR' },
]

export default function AppShell({
  user,
  children,
  fullWidth = false,
  demoMode = false,
  demoPersona = 'founder',
  unreadCount = 0,
  clockSettings = null,
  birthdaysToday = [],
  seesPipelines = false,
}: {
  user: UserRow
  children: React.ReactNode
  fullWidth?: boolean
  demoMode?: boolean
  demoPersona?: string
  unreadCount?: number
  clockSettings?: HrClockSettings | null
  birthdaysToday?: HrBirthday[]
  /** An HR user flagged for Recruitment: Pipelines shows them the recruitment ones. */
  seesPipelines?: boolean
}) {
  const router = useRouter()
  const pathname = usePathname()
  const { theme, toggle: toggleTheme } = useTheme()
  // Lets client-side error messages show their code to founders/admins only (src/lib/client-errors.ts).
  useEffect(() => {
    if (user?.role) document.documentElement.dataset.viewerRole = user.role
  }, [user?.role])
  const [isPersonaSwitching, startPersonaTransition] = useTransition()
  const role = demoMode ? demoPersona : (user.role ?? 'associate')
  const displayName = user.name ?? user.email ?? 'User'
  const initials = displayName.split(' ').filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase()

  const [openGroups, setOpenGroups] = useState<Set<string>>(new Set())
  const [collapsedSections, setCollapsedSections] = useState<Set<string>>(new Set())
  const [mobileOpen, setMobileOpen] = useState(false)

  // Close the mobile drawer whenever the route changes.
  useEffect(() => { setMobileOpen(false) }, [pathname])

  // Lock the page behind the open drawer. Without this, scrolling over the scrim scrolls the
  // page underneath — you close the drawer and find yourself somewhere else entirely.
  useEffect(() => {
    if (!mobileOpen) return
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = previous }
  }, [mobileOpen])

  // Escape closes the drawer, matching every other dismissible surface in the app.
  useEffect(() => {
    if (!mobileOpen) return
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') setMobileOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [mobileOpen])

  // Collapsible icon-only rail (desktop only — the mobile drawer ignores this, see CSS).
  // Pure UI preference, not user-specific, so no id suffix on the storage key.
  const sidebarCollapsedKey = 'esv_sidebar_collapsed'
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  useEffect(() => { setSidebarCollapsed(localStorage.getItem(sidebarCollapsedKey) === '1') }, [])
  function toggleSidebarCollapsed() {
    setSidebarCollapsed((prev) => {
      const next = !prev
      localStorage.setItem(sidebarCollapsedKey, next ? '1' : '0')
      return next
    })
  }

  // Nav-item filter — pure client-side label match, no backend. Hidden while collapsed
  // (no room in a 64px rail).
  const [navFilter, setNavFilter] = useState('')
  const filterActive = navFilter.trim().length > 0
  const filterLower = navFilter.trim().toLowerCase()

  // Single flyout slot shared by collapsed nav groups and the alerts bell (only one open at
  // a time) — portaled via NavFlyout since a 64px rail has no in-column room for either.
  type FlyoutState = { kind: 'group'; label: string; anchor: HTMLElement } | { kind: 'alerts'; anchor: HTMLElement } | null
  const [flyout, setFlyout] = useState<FlyoutState>(null)

  // Notifications bell. The badge count is server-rendered on every navigation; the list itself is
  // only fetched when somebody actually opens the panel, the same way TaskDetailModal loads its
  // comments. Read state lives in the database now, not localStorage — which is what lets reading
  // something on a laptop clear the badge on a phone.
  const [alertsOpen, setAlertsOpen] = useState(false)
  const [items, setItems] = useState<AppNotification[]>([])
  const [itemsLoading, setItemsLoading] = useState(false)
  const [loadedOnce, setLoadedOnce] = useState(false)
  // Held locally so the badge can drop the moment something is read, without a round trip.
  const [unread, setUnread] = useState(unreadCount)
  useEffect(() => { setUnread(unreadCount) }, [unreadCount])

  function loadNotifications() {
    setItemsLoading(!loadedOnce)
    getMyNotifications()
      .then((rows) => { setItems(rows); setLoadedOnce(true) })
      .catch(() => setItems([]))
      .finally(() => setItemsLoading(false))
  }
  function openAlerts() {
    setAlertsOpen(true)
    loadNotifications()
  }
  function closeAlerts() { setAlertsOpen(false) }
  function toggleAlerts() {
    if (alertsOpen) closeAlerts()
    else openAlerts()
  }
  function closeFlyout() { setFlyout(null) }
  function toggleAlertsFlyout(e: React.MouseEvent<HTMLButtonElement>) {
    if (flyout?.kind === 'alerts') closeFlyout()
    else { setFlyout({ kind: 'alerts', anchor: e.currentTarget }); loadNotifications() }
  }
  function toggleGroupFlyout(label: string, e: React.MouseEvent<HTMLButtonElement>) {
    if (flyout?.kind === 'group' && flyout.label === label) setFlyout(null)
    else setFlyout({ kind: 'group', label, anchor: e.currentTarget })
  }
  function handleMarkAll() {
    setItems((prev) => prev.map((n) => n.read_at ? n : { ...n, read_at: new Date().toISOString() }))
    setUnread(0)
    markAllNotificationsRead().then(() => router.refresh())
  }
  function openNotification(n: AppNotification) {
    closeAlerts()
    closeFlyout()
    setMobileOpen(false)
    if (!n.read_at) {
      setItems((prev) => prev.map((x) => x.id === n.id ? { ...x, read_at: new Date().toISOString() } : x))
      setUnread((c) => Math.max(0, c - 1))
      void markNotificationsRead([n.id])
    }
    if (n.link) router.push(n.link)
  }

  function toggleGroup(label: string) {
    setOpenGroups((prev) => {
      const next = new Set(prev)
      if (next.has(label)) next.delete(label)
      else next.add(label)
      return next
    })
  }

  function toggleSection(label: string) {
    setCollapsedSections((prev) => {
      const next = new Set(prev)
      if (next.has(label)) next.delete(label)
      else next.add(label)
      return next
    })
  }

  async function handleSignOut() {
    const supabase = createClient()
    await supabase.auth.signOut()
    router.push('/login')
    router.refresh()
  }

  function handlePersonaSwitch(persona: string) {
    startPersonaTransition(async () => {
      await switchDemoPersona(persona)
      if (persona === 'franchise_partner') {
        router.push('/my-companies')
      } else if (demoPersona === 'franchise_partner') {
        router.push('/dashboard')
      } else {
        router.refresh()
      }
    })
  }

  async function handleExitDemo() {
    await exitDemoMode()
    router.push('/login')
  }

  // Narrowed to founder/admin/hr only, unlike the bell, which every role has.
  const showClockWidget = CLOCK_WIDGET_ROLES.includes(role) && !!clockSettings
  const showConnectAssistant = CONNECT_ASSISTANT_ROLES.includes(role)

  const visibleNav = NAV_ITEMS.filter((item) => item.roles.includes(role) || (seesPipelines && 'href' in item && item.href === '/pipelines'))
  // Section labels (Deal Flow / Team / Database / Admin) are a founder/admin/associate affordance —
  // the partner nav is short enough that grouping it would just add clutter.
  const showSections = role !== 'franchise_partner'
  const navRows = visibleNav.map((entry) => ({ entry, section: showSections ? entry.section : undefined }))

  // Nav search filter — a row survives if its own label matches, or (for a group) if the
  // group label or any child label matches.
  function entryMatchesFilter(entry: NavEntry): boolean {
    if (!filterActive) return true
    if (entry.label.toLowerCase().includes(filterLower)) return true
    return 'group' in entry && entry.children.some((c) => c.label.toLowerCase().includes(filterLower))
  }
  const displayRows = filterActive ? navRows.filter((r) => entryMatchesFilter(r.entry)) : navRows

  function entryHrefs(entry: NavEntry): string[] {
    return 'group' in entry ? entry.children.map((c) => c.href) : [entry.href]
  }
  function isEntryActive(entry: NavEntry): boolean {
    return entryHrefs(entry).some((h) => pathname === h || pathname.startsWith(`${h}/`))
  }
  // A section auto-expands (even if collapsed) while it holds the active route.
  const activeSections = new Set(
    navRows.filter((r) => r.section && isEntryActive(r.entry)).map((r) => r.section as string),
  )

  return (
    // The shell is the one place that knows who is looking, so it is where the wiki is told. Every
    // WikiButton below reads it from context rather than being handed a role it has no other use for.
    <WikiRoleProvider role={role}>
    <div className={`${styles.shell} ${mobileOpen ? styles.shellDrawerOpen : ''}`}>
      {mobileOpen && <div className={styles.backdrop} onClick={() => setMobileOpen(false)} />}
      <aside className={`${styles.sidebar} ${mobileOpen ? styles.sidebarOpen : ''} ${sidebarCollapsed ? styles.sidebarCollapsed : ''}`}>
        {/* Demo mode banner */}
        {demoMode && (
          <div className={styles.demoBanner}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>
            Demo Mode
          </div>
        )}

        {/* Workspace header */}
        <div className={styles.sidebarTop}>
          <div className={styles.sidebarTopRow}>
            <Link href="/settings" className={styles.workspace} onClick={() => setMobileOpen(false)} title={demoMode ? 'AA Labs — Demo' : 'Earlyseed Ventures'} aria-label="Settings">
              {sidebarCollapsed ? (
                /* The rail is ~64px — the full lockup cannot fit, so the symbol stands in. It
                   carries no text, so it needs no per-theme variant. */
                <img className={styles.brandSymbol} src="/brand/ecosystem-symbol.png" alt="Ecosystem" width={28} height={26} />
              ) : (
                <>
                  {/* Two files rather than one swapped in JS: the theme is applied to <html> by a
                      beforeInteractive script, so CSS can switch these with no flash and no
                      hydration mismatch. Both are under 10KB. */}
                  <img className={styles.brandLogoLight} src="/brand/ecosystem-logo.png" alt="Ecosystem" width={180} height={47} />
                  <img className={styles.brandLogoDark} src="/brand/ecosystem-logo-dark.png" alt="" aria-hidden="true" width={180} height={47} />
                </>
              )}
            </Link>
            {showConnectAssistant && <ConnectAssistant buttonClassName={styles.alertsBtn} />}
            {/* Every role has a bell: an escalation can be addressed to a partner. */}
            <div className={styles.alertsWrap}>
                <button
                  type="button"
                  className={styles.alertsBtn}
                  onClick={(e) => { if (sidebarCollapsed) toggleAlertsFlyout(e); else toggleAlerts() }}
                  onBlur={() => { if (!sidebarCollapsed) setTimeout(closeAlerts, 150) }}
                  title={unread > 0 ? `${unread} unread notification${unread === 1 ? '' : 's'}` : 'No new notifications'}
                  aria-label="Notifications"
                >
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M14.857 17.082a23.848 23.848 0 0 0 5.454-1.31A8.967 8.967 0 0 1 18 9.75V9A6 6 0 0 0 6 9v.75a8.967 8.967 0 0 1-2.312 6.022c1.733.64 3.56 1.085 5.455 1.31m5.714 0a24.255 24.255 0 0 1-5.714 0m5.714 0a3 3 0 1 1-5.714 0" />
                  </svg>
                  {unread > 0 && (
                    <span className={styles.alertsBadge}>{unread > 9 ? '9+' : unread}</span>
                  )}
                </button>
            </div>
          </div>
          {!sidebarCollapsed && alertsOpen && (
            <AlertsPanel
              items={items}
              loading={itemsLoading}
              unreadCount={unread}
              onSelect={openNotification}
              onMarkAll={handleMarkAll}
            />
          )}
        </div>

        {/* Nav links */}
        <nav className={styles.sidebarNav}>
          {!sidebarCollapsed && (
            <div className={styles.navSearchWrap}>
              <svg className={styles.navSearchIcon} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" />
              </svg>
              <input
                className={styles.navSearchInput}
                type="text"
                placeholder="Search…"
                value={navFilter}
                onChange={(e) => setNavFilter(e.target.value)}
              />
              {navFilter && (
                <button type="button" className={styles.navSearchClear} onClick={() => setNavFilter('')} aria-label="Clear search">×</button>
              )}
            </div>
          )}
          {displayRows.map(({ entry, section }, i) => {
            const isSectionStart = !!section && displayRows[i - 1]?.section !== section
            const sectionOpen = sidebarCollapsed || filterActive || !section || !collapsedSections.has(section) || activeSections.has(section)
            // Non-header rows of a collapsed section are skipped entirely.
            if (section && !isSectionStart && !sectionOpen) return null

            const header = isSectionStart && (
              <button
                type="button"
                className={styles.navSection}
                onClick={() => toggleSection(section as string)}
                aria-expanded={sectionOpen}
              >
                <span className={styles.navSectionIcon}>{SECTION_ICONS[section as string]}</span>
                <span className={styles.navSectionText}>{section}</span>
                <svg
                  className={`${styles.navSectionChevron} ${sectionOpen ? styles.navSectionChevronOpen : ''}`}
                  viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
                >
                  <path d="m9 18 6-6-6-6" />
                </svg>
              </button>
            )
            // Collapsed section: render only its header, not the entry itself.
            if (section && isSectionStart && !sectionOpen) {
              return <Fragment key={'group' in entry ? entry.label : entry.href}>{header}</Fragment>
            }

            if ('group' in entry) {
              const visibleChildren = entry.children.filter((c) => c.roles.includes(role))
              if (visibleChildren.length === 0) return null
              // Longest-matching child is "active" so /tasks vs /tasks/kpi don't both highlight.
              const activeChildHref = visibleChildren
                .map((c) => c.href)
                .filter((h) => pathname === h || pathname.startsWith(h + '/'))
                .sort((a, b) => b.length - a.length)[0] ?? null

              // Collapsed rail: no room for the label+chevron row, so the whole group is one
              // icon button that opens a flyout instead of navigating straight to a child.
              if (sidebarCollapsed) {
                const flyoutOpenForThis = flyout?.kind === 'group' && flyout.label === entry.label
                return (
                  <Fragment key={entry.label}>
                    {header}
                    <button
                      type="button"
                      className={`${styles.navGroupBtn} ${activeChildHref ? styles.navGroupBtnActive : ''}`}
                      onClick={(e) => toggleGroupFlyout(entry.label, e)}
                      aria-expanded={flyoutOpenForThis}
                      aria-label={entry.label}
                    >
                      <span className={styles.navIcon}>{entry.icon}</span>
                      <span className={styles.navLabel}>{entry.label}</span>
                    </button>
                  </Fragment>
                )
              }

              // Expanded: unchanged inline accordion, plus (while searching) only the
              // matching children when the group itself didn't match by name.
              const childrenToShow = filterActive && !entry.label.toLowerCase().includes(filterLower)
                ? visibleChildren.filter((c) => c.label.toLowerCase().includes(filterLower))
                : visibleChildren
              // Open if toggled open, or auto-open because it holds the active route, or a search is active.
              const open = filterActive || openGroups.has(entry.label) || activeChildHref !== null
              return (
                <Fragment key={entry.label}>
                  {header}
                  <div className={styles.navGroupWrapper}>
                    <div className={styles.navGroupRow}>
                      <Link
                        href={visibleChildren[0].href}
                        className={`${styles.navGroupBtn} ${activeChildHref ? styles.navGroupBtnActive : ''}`}
                        onClick={() => setMobileOpen(false)}
                      >
                        <span className={styles.navIcon}>{entry.icon}</span>
                        <span className={styles.navLabel}>{entry.label}</span>
                      </Link>
                      <button
                        type="button"
                        className={styles.navGroupChevronBtn}
                        onClick={() => toggleGroup(entry.label)}
                        aria-expanded={open}
                        aria-label={`${open ? 'Collapse' : 'Expand'} ${entry.label}`}
                      >
                        <svg
                          className={`${styles.navGroupChevron} ${open ? styles.navGroupChevronOpen : ''}`}
                          viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
                        >
                          <path d="m9 18 6-6-6-6" />
                        </svg>
                      </button>
                    </div>
                    {open && (
                      <div className={styles.navAccordion}>
                        {childrenToShow.map((child) => (
                          <Link
                            key={child.href}
                            href={child.href}
                            className={`${styles.navSubItem} ${child.href === activeChildHref ? styles.navSubItemActive : ''}`}
                            onClick={() => setMobileOpen(false)}
                          >
                            <span className={styles.navBadge} style={{ background: child.badgeColor }}>{child.icon}</span>
                            <span className={styles.navSubItemLabel}>{child.label}</span>
                          </Link>
                        ))}
                      </div>
                    )}
                  </div>
                </Fragment>
              )
            }
            const isActive =
              pathname === entry.href ||
              (entry.href !== '/dashboard' && entry.href !== '/portal' && pathname.startsWith(entry.href))
            return (
              <Fragment key={entry.href}>
                {header}
                <Link
                  href={entry.href}
                  className={`${styles.navItem} ${isActive ? styles.navItemActive : ''}`}
                  onClick={() => setMobileOpen(false)}
                >
                  <span className={styles.navIcon}>{entry.icon}</span>
                  <span className={styles.navLabel}>{entry.label}</span>
                </Link>
              </Fragment>
            )
          })}
          <div className={styles.sidebarHelp}>
            <WikiSidebarButton />
            <Link href="/wiki" className={styles.navItem} onClick={() => setMobileOpen(false)}>
              <span className={styles.navIcon}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 6.042A8.967 8.967 0 0 0 6 3.75c-1.052 0-2.062.18-3 .512v14.25A8.987 8.987 0 0 1 6 18c2.305 0 4.408.867 6 2.292m0-14.25a8.966 8.966 0 0 1 6-2.292c1.052 0 2.062.18 3 .512v14.25A8.987 8.987 0 0 0 18 18a8.967 8.967 0 0 0-6 2.292m0-14.25v14.25" />
                </svg>
              </span>
              <span className={styles.navLabel}>Full Wiki</span>
            </Link>
          </div>
        </nav>

        {/* Demo persona switcher */}
        {demoMode && (
          <div className={styles.personaSwitcher}>
            <div className={styles.personaLabel}>Viewing as</div>
            <div className={styles.personaRow}>
              {DEMO_PERSONAS.map((p) => (
                <button
                  key={p.value}
                  className={`${styles.personaBtn} ${demoPersona === p.value ? styles.personaBtnActive : ''}`}
                  onClick={() => handlePersonaSwitch(p.value)}
                  disabled={isPersonaSwitching}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <button className={styles.exitDemoBtn} onClick={handleExitDemo}>
              ← Exit Demo
            </button>
          </div>
        )}

        {/* User footer */}
        <div className={styles.sidebarFooter}>
          <Link href="/settings" className={styles.userRow} onClick={() => setMobileOpen(false)}>
            <div className={styles.userAvatar}>
              {user.photo_url ? <img src={user.photo_url} alt="" /> : initials}
            </div>
            <div className={styles.userDetails}>
              <div className={styles.userName}>{displayName}</div>
              <div className={styles.userEmail}>{user.email ?? ROLE_LABELS[role] ?? role}</div>
            </div>
            <svg className={styles.userChevron} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="m9 18 6-6-6-6" />
            </svg>
          </Link>
          <div className={styles.footerControls}>
            <button className={`${styles.signOutBtn} ${styles.signOutBtnMain}`} onClick={handleSignOut}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                <path d="M15.75 9V5.25A2.25 2.25 0 0 0 13.5 3h-6a2.25 2.25 0 0 0-2.25 2.25v13.5A2.25 2.25 0 0 0 7.5 21h6a2.25 2.25 0 0 0 2.25-2.25V15M18 12H9m9 0-3-3m3 3-3 3" />
              </svg>
              <span className={styles.footerBtnLabel}>Sign out</span>
            </button>
            <button
              className={styles.signOutBtn}
              onClick={toggleTheme}
              title={isDarkTheme(theme) ? 'Switch to light mode' : 'Switch to dark mode'}
              style={{ width: 36, padding: 0, flexShrink: 0, fontSize: '1rem' }}
            >
              {isDarkTheme(theme) ? '☀' : '🌙'}
            </button>
            <button
              className={styles.signOutBtn}
              onClick={toggleSidebarCollapsed}
              title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              style={{ width: 36, padding: 0, flexShrink: 0 }}
            >
              {sidebarCollapsed ? (
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M9 6l6 6-6 6" />
                </svg>
              ) : (
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="4" width="18" height="16" rx="2" /><line x1="9" y1="4" x2="9" y2="20" />
                </svg>
              )}
            </button>
          </div>
        </div>
      </aside>

      {flyout?.kind === 'alerts' && (
        <NavFlyout anchor={flyout.anchor} onClose={closeFlyout}>
          <AlertsPanel
            items={items}
            loading={itemsLoading}
            unreadCount={unread}
            onSelect={openNotification}
            onMarkAll={handleMarkAll}
            bare
          />
        </NavFlyout>
      )}
      {flyout?.kind === 'group' && (() => {
        const groupEntry = NAV_ITEMS.find((e): e is NavGroup => 'group' in e && e.label === flyout.label)
        if (!groupEntry) return null
        const visibleChildren = groupEntry.children.filter((c) => c.roles.includes(role))
        return (
          <NavFlyout anchor={flyout.anchor} onClose={closeFlyout}>
            <div className={styles.alertsDropdownHead}>{groupEntry.label}</div>
            {visibleChildren.map((child) => (
              <Link
                key={child.href}
                href={child.href}
                className={styles.navFlyoutItem}
                onClick={() => { closeFlyout(); setMobileOpen(false) }}
              >
                <span className={styles.navBadge} style={{ background: child.badgeColor }}>{child.icon}</span>
                <span>{child.label}</span>
              </Link>
            ))}
          </NavFlyout>
        )
      })()}

      <div className={styles.contentCol}>
        {/* Mobile top bar — hidden on desktop via CSS */}
        <header className={styles.topbar}>
          <button className={styles.hamburger} onClick={() => setMobileOpen(true)} aria-label="Open menu">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M4 6h16M4 12h16M4 18h16" />
            </svg>
          </button>
          <div className={styles.topbarBrand}>
            <img className={styles.brandLogoLight} src="/brand/ecosystem-logo.png" alt="Ecosystem" width={152} height={40} />
            <img className={styles.brandLogoDark} src="/brand/ecosystem-logo-dark.png" alt="" aria-hidden="true" width={152} height={40} />
          </div>
          {showConnectAssistant && <ConnectAssistant buttonClassName={styles.alertsBtnMobile} iconSize={19} />}
          <div className={styles.alertsWrap}>
            <button
              type="button"
              className={styles.alertsBtnMobile}
              onClick={() => { setMobileOpen(true); openAlerts() }}
              aria-label="Notifications"
              title={unread > 0 ? `${unread} unread notification${unread === 1 ? '' : 's'}` : 'No new notifications'}
            >
              <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                <path d="M14.857 17.082a23.848 23.848 0 0 0 5.454-1.31A8.967 8.967 0 0 1 18 9.75V9A6 6 0 0 0 6 9v.75a8.967 8.967 0 0 1-2.312 6.022c1.733.64 3.56 1.085 5.455 1.31m5.714 0a24.255 24.255 0 0 1-5.714 0m5.714 0a3 3 0 1 1-5.714 0" />
              </svg>
              {unread > 0 && (
                <span className={styles.alertsBadge}>{unread > 9 ? '9+' : unread}</span>
              )}
            </button>
          </div>
          <button
            className={styles.topbarTheme}
            onClick={toggleTheme}
            aria-label={isDarkTheme(theme) ? 'Switch to light mode' : 'Switch to dark mode'}
          >
            {isDarkTheme(theme) ? '☀' : '🌙'}
          </button>
        </header>
        {/* Sits in the column's own flow rather than floating over the viewport, so scrolling
            content passes *beside* it instead of underneath. That also retires the padding
            reservation the old fixed widget needed on every page. */}
        {showClockWidget && clockSettings && (
          <div className={styles.clockBar}>
            <HrClockWidget settings={clockSettings} birthdaysToday={birthdaysToday} />
          </div>
        )}
        <main className={fullWidth ? styles.mainFull : styles.main}>
          {children}
        </main>
      </div>
    </div>
    </WikiRoleProvider>
  )
}
