/**
 * The app's navigation: every page, who sees it, and which area it lives in.
 *
 * To add a page, add one line to an area below. The left rail shows areas, not pages, so it does
 * not grow. Another view of an existing page (Past Events is a view of Events) is a tab on that
 * page instead. Add headings to an area once it passes about ten pages; a new area is a last resort.
 *
 * `roles` decides what is shown, not what is allowed. Each page and action checks access itself.
 */
export type NavPage = {
  href: string
  label: string
  roles: string[]
  /** Earlier names, so searching for one still finds the page. */
  was?: string[]
  /** Icon paths, only for pages that partners see directly on the rail. */
  icon?: string[]
}
export type NavArea = {
  id: string
  label: string
  icon: string[]
  groups: { label?: string; pages: NavPage[] }[]
}

const LEADS = ['founder', 'admin']
const DEAL_TEAM = ['founder', 'admin', 'associate']
const INTERNAL = ['founder', 'admin', 'associate', 'general', 'hr']

export const NAV_AREAS: NavArea[] = [
  {
    id: 'home',
    label: 'Home',
    icon: ['m2.25 12 8.954-8.955c.44-.439 1.152-.439 1.591 0L21.75 12M4.5 9.75v10.125c0 .621.504 1.125 1.125 1.125H9.75v-4.875c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125V21h4.125c.621 0 1.125-.504 1.125-1.125V9.75'],
    groups: [{ pages: [{ href: '/dashboard', label: 'Dashboard', roles: LEADS }] }],
  },
  {
    id: 'work',
    label: 'Work',
    icon: ['M6 4h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z', 'm8.5 12 2.5 2.5 4.5-5'],
    groups: [{
      pages: [
        { href: '/tasks', label: 'Task board', roles: INTERNAL, was: ['Tasks', 'Board'] },
        { href: '/my-todos', label: 'My to-dos', roles: INTERNAL, was: ['Personal To-Do List'] },
        { href: '/tasks/recurring', label: 'Recurring tasks', roles: INTERNAL },
        { href: '/tasks/update', label: 'Weekly update', roles: INTERNAL },
        { href: '/tasks/kpi', label: 'Task KPIs', roles: INTERNAL },
        { href: '/escalations', label: 'Escalations', roles: DEAL_TEAM },
      ],
    }],
  },
  {
    id: 'deals',
    label: 'Deals',
    icon: ['M5 8h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2Z', 'M9 8V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V8M3 13.5h18'],
    groups: [
      {
        label: 'Coming in',
        pages: [
          { href: '/pipelines', label: 'Pipelines', roles: ['founder', 'admin', 'associate', 'general'] },
          { href: '/deal-desk', label: 'Deal Desk', roles: DEAL_TEAM },
          // "and share" stays: it is the only thing in the nav that says an associate can issue
          // their own link.
          { href: '/forms', label: 'Forms and share', roles: DEAL_TEAM, was: ['Forms & Share'] },
        ],
      },
      {
        label: 'In progress',
        pages: [
          { href: '/active-deals', label: 'Active deals', roles: ['founder', 'admin', 'associate', 'general'] },
          // External users see it too, but only the projects they hold a role on (can_see_project).
          { href: '/projects', label: 'Projects', roles: INTERNAL },
        ],
      },
      {
        label: 'Record',
        pages: [
          // Narrower than Active deals: a finished cap table and a fee record is a different
          // disclosure from the live pipeline.
          { href: '/completed-deals', label: 'Completed deals', roles: DEAL_TEAM },
          { href: '/deal-book', label: 'Deal Book', roles: INTERNAL },
        ],
      },
    ],
  },
  {
    id: 'database',
    label: 'Database',
    icon: ['M20.25 6.375c0 2.278-3.694 4.125-8.25 4.125S3.75 8.653 3.75 6.375m16.5 0c0-2.278-3.694-4.125-8.25-4.125S3.75 4.097 3.75 6.375m16.5 0v11.25c0 2.278-3.694 4.125-8.25 4.125s-8.25-1.847-8.25-4.125V6.375m16.5 5.625c0 2.278-3.694 4.125-8.25 4.125S3.75 14.278 3.75 12'],
    groups: [{
      pages: [
        { href: '/companies', label: 'Companies', roles: ['founder', 'admin', 'associate', 'general'] },
        { href: '/investors', label: 'Investors', roles: INTERNAL },
      ],
    }],
  },
  {
    id: 'sgp',
    label: 'SGP',
    icon: ['m11 17 2 2a1.4 1.4 0 0 0 2-2', 'm14 14 2.5 2.5a1.4 1.4 0 0 0 2-2l-3.9-3.9a3 3 0 0 0-4.2 0l-.9.9a1.4 1.4 0 0 1-2-2l2.8-2.8a5.8 5.8 0 0 1 7.1-.9l.5.3a2 2 0 0 0 1.4.2L21 5M21 4v11h-2M3 4v11h2l5.5 5a1.4 1.4 0 0 0 2-2M3 5h7'],
    groups: [{
      pages: [
        // Associates and general users flagged as SGP Coordinator get these two as extras (layout.tsx).
        { href: '/general-leads', label: 'General leads', roles: LEADS, was: ['Tickets'] },
        { href: '/sgp-desk', label: 'SGP Desk', roles: LEADS, was: ['Attribution', 'Investor referrals', 'Partner companies'] },
        { href: '/admin/partners', label: 'Partners', roles: ['founder', 'admin', 'hr'], was: ['SGP earnings', 'Partner ledger'] },
      ],
    }],
  },
  {
    id: 'network',
    label: 'Network',
    icon: ['M12 7.5A2.25 2.25 0 1 0 12 3a2.25 2.25 0 0 0 0 4.5ZM5.5 20a2.25 2.25 0 1 0 0-4.5 2.25 2.25 0 0 0 0 4.5ZM18.5 20a2.25 2.25 0 1 0 0-4.5 2.25 2.25 0 0 0 0 4.5Z', 'm11 7.3-4.4 8.4M13 7.3l4.4 8.4M7.75 17.75h8.5'],
    groups: [{
      pages: [
        { href: '/referrals', label: 'Refer to ESV', roles: INTERNAL },
        { href: '/admin/referrals', label: 'Referral links', roles: LEADS },
      ],
    }],
  },
  {
    id: 'team',
    label: 'Team',
    icon: ['M16 19v-1.5a3.5 3.5 0 0 0-3.5-3.5h-5A3.5 3.5 0 0 0 4 17.5V19M10 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z', 'M20 19v-1.5a3.5 3.5 0 0 0-2.5-3.35M15.5 4.2a3.5 3.5 0 0 1 0 6.6'],
    groups: [{
      pages: [
        { href: '/bulletin', label: 'Bulletin', roles: INTERNAL, was: ['Bulletin Board'] },
        { href: '/events', label: 'Events', roles: INTERNAL, was: ['Upcoming Events', 'Past Events', 'Event KPIs'] },
        { href: '/hr', label: 'HR Zone', roles: INTERNAL },
        // Managers get the whole month here, everyone else their own statement.
        { href: '/attendance', label: 'Attendance', roles: INTERNAL },
        { href: '/approvals', label: 'Approvals', roles: ['founder', 'admin', 'hr'] },
        { href: '/engage', label: 'Engage', roles: INTERNAL },
        // Founder/admin only for now: see the CAN_VIEW note in analytics/page.tsx.
        { href: '/analytics', label: 'Analytics', roles: LEADS },
      ],
    }],
  },
  {
    id: 'admin',
    label: 'Admin',
    icon: ['M4 7h9M17 7h3M4 17h3M11 17h9', 'M15 9.25a2.25 2.25 0 1 0 0-4.5 2.25 2.25 0 0 0 0 4.5ZM9 19.25a2.25 2.25 0 1 0 0-4.5 2.25 2.25 0 0 0 0 4.5Z'],
    groups: [{
      pages: [
        { href: '/admin/users', label: 'Users and access', roles: LEADS, was: ['Admin'] },
        { href: '/admin/categories', label: 'Deal categories', roles: LEADS },
        { href: '/admin/expense', label: 'ESV expense', roles: LEADS },
        // Granted by layout.tsx, not by role: only the organisation that has a website, HR included.
        { href: '/admin/website', label: 'Website', roles: [], was: ['CMS', 'Website content'] },
        { href: '/admin/activity-log', label: 'Activity log', roles: LEADS },
      ],
    }],
  },
]

/** Partners have few enough pages to list them all on the rail, with no areas in between. */
export const PARTNER_PAGES: NavPage[] = [
  {
    href: '/my-companies', label: 'My Companies', roles: ['franchise_partner'],
    icon: ['M3.75 21h16.5M4.5 3h15M5.25 3v18m13.5-18v18M9 6.75h1.5m-1.5 3h1.5m-1.5 3h1.5m3-6H15m-1.5 3H15m-1.5 3H15M9 21v-3.375c0-.621.504-1.125 1.125-1.125h3.75c.621 0 1.125.504 1.125 1.125V21'],
  },
  {
    href: '/general-leads', label: 'General Leads', roles: ['franchise_partner'],
    icon: ['M21 11.5a8.4 8.4 0 0 1-8.5 8.3 8.7 8.7 0 0 1-3.8-.9L3 21l1.9-5.6a8.1 8.1 0 0 1-.9-3.9 8.4 8.4 0 0 1 8.5-8.3 8.4 8.4 0 0 1 8.5 8.3ZM12.5 8.2v6.6M9.2 11.5h6.6'],
  },
  {
    href: '/active-deals', label: 'Active Deals', roles: ['franchise_partner'],
    icon: ['M9 12.75 11.25 15 15 9.75M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z'],
  },
  {
    href: '/earnings', label: 'My Earnings', roles: ['franchise_partner'],
    icon: ['M12 6v12m-3-2.818.879.659c1.171.879 3.07.879 4.242 0 1.172-.879 1.172-2.303 0-3.182C13.536 12.219 12.768 12 12 12c-.725 0-1.45-.22-2.003-.659-1.106-.879-1.106-2.303 0-3.182s2.9-.879 4.006 0l.415.33M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z'],
  },
  {
    href: '/investors', label: 'Investors', roles: ['franchise_partner'],
    icon: ['M2.25 18 9 11.25l4.306 4.306a11.95 11.95 0 0 1 5.814-5.518l2.74-1.22m0 0-5.94-2.281m5.94 2.28-2.28 5.941'],
  },
  {
    href: '/portal', label: 'My Links', roles: ['franchise_partner'],
    icon: ['M13.19 8.688a4.5 4.5 0 0 1 1.242 7.244l-4.5 4.5a4.5 4.5 0 0 1-6.364-6.364l1.757-1.757m13.35-.622 1.757-1.757a4.5 4.5 0 0 0-6.364-6.364l-4.5 4.5a4.5 4.5 0 0 0 1.242 7.244'],
  },
  {
    href: '/escalations', label: 'Escalations', roles: ['franchise_partner'],
    icon: ['M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126ZM12 15.75h.007v.008H12v-.008Z'],
  },
]

/** The areas a role sees, each with only the pages it sees. `extra` adds pages granted by a flag. */
export function areasFor(role: string, extra: string[] = []): NavArea[] {
  if (role === 'franchise_partner') return []
  return NAV_AREAS
    .map((a) => ({
      ...a,
      groups: a.groups
        .map((g) => ({ ...g, pages: g.pages.filter((p) => p.roles.includes(role) || extra.includes(p.href)) }))
        .filter((g) => g.pages.length > 0),
    }))
    .filter((a) => a.groups.length > 0)
}

export const pagesOf = (area: NavArea): NavPage[] => area.groups.flatMap((g) => g.pages)

/** The page a path belongs to: the longest match, so /tasks/kpi is not also /tasks. */
export function pageFor(pathname: string, pages: NavPage[]): NavPage | null {
  return pages
    .filter((p) => pathname === p.href || pathname.startsWith(`${p.href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0] ?? null
}

export type NavHit = { page: NavPage; note: string }

/** Pages matching what was typed: names that start with it, then contain it, then used to. */
export function searchPages(query: string, pages: { page: NavPage; area: string }[]): NavHit[] {
  const q = query.trim().toLowerCase()
  if (!q) return pages.map(({ page, area }) => ({ page, note: area }))
  return pages
    .map(({ page, area }) => {
      const label = page.label.toLowerCase()
      if (label.startsWith(q)) return { page, note: area, rank: 0 }
      if (label.includes(q)) return { page, note: area, rank: 1 }
      const was = page.was?.find((w) => w.toLowerCase().includes(q))
      if (was) return { page, note: `${area}, was ${was}`, rank: 2 }
      return area.toLowerCase().startsWith(q) ? { page, note: area, rank: 3 } : null
    })
    .filter((h) => h !== null)
    .sort((a, b) => a.rank - b.rank)
    .map(({ page, note }) => ({ page, note }))
}
