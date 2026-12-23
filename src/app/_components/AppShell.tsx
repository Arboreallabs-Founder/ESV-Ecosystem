'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import { useRouter, usePathname } from 'next/navigation'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import { areasFor, pageFor, pagesOf, PARTNER_PAGES, type NavArea, type NavPage } from '@/lib/nav'
import { WikiHelpButton, WikiRoleProvider } from '@/app/_components/WikiPanel'
import { useTheme, isDarkTheme } from '@/app/_components/ThemeProvider'
import { switchDemoPersona, exitDemoMode } from '@/app/actions/demo'
import HrClockWidget from '@/app/_components/HrClockWidget'
import ConnectAssistant, { CONNECT_ASSISTANT_ROLES } from '@/app/_components/ConnectAssistant'
import GoToPage from '@/app/_components/GoToPage'
import NavIcon from '@/app/_components/NavIcon'
import { getMyNotifications, markNotificationsRead, markAllNotificationsRead } from '@/app/actions/notifications'
import type { AppNotification } from '@/lib/notifications'
import type { HrClockSettings, HrBirthday } from '@/lib/types'
import styles from '@/app/app-shell.module.css'

type UserRow = { id: string; name: string | null; role: string | null; email: string | null; photo_url?: string | null }

// The HR clock widget is narrower than general task access — founder/admin/hr only.
const CLOCK_WIDGET_ROLES = ['founder', 'admin', 'hr']

const ICONS = {
  bell: ['M14.857 17.082a23.848 23.848 0 0 0 5.454-1.31A8.967 8.967 0 0 1 18 9.75V9A6 6 0 0 0 6 9v.75a8.967 8.967 0 0 1-2.312 6.022c1.733.64 3.56 1.085 5.455 1.31m5.714 0a24.255 24.255 0 0 1-5.714 0m5.714 0a3 3 0 1 1-5.714 0'],
  search: ['M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14Z', 'm20 20-4-4'],
  list: ['M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z', 'M9 4v16'],
  more: ['M6 12a1 1 0 1 1-2 0 1 1 0 0 1 2 0ZM13 12a1 1 0 1 1-2 0 1 1 0 0 1 2 0ZM20 12a1 1 0 1 1-2 0 1 1 0 0 1 2 0Z'],
}

// Pages outside the areas: reached from the top bar, but still worth naming and searching.
const OTHER_PAGES: NavPage[] = [
  { href: '/settings', label: 'Settings', roles: [], was: ['Profile', 'Password'] },
  { href: '/wiki', label: 'Wiki', roles: [], was: ['Full Wiki', 'Help'] },
]

const PANEL_KEY = 'esv_sidebar_collapsed'
const LAST_KEY = 'esv_nav_last'

function AlertsPanel({
  items, loading, unreadCount, onSelect, onMarkAll,
}: {
  items: AppNotification[]
  loading: boolean
  unreadCount: number
  onSelect: (n: AppNotification) => void
  onMarkAll: () => void
}) {
  return (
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
}

const DEMO_PERSONAS = [
  { value: 'founder', label: 'Founder' },
  { value: 'admin', label: 'Admin' },
  { value: 'associate', label: 'Associate' },
  { value: 'franchise_partner', label: 'Partner' },
  { value: 'general', label: 'General' },
  { value: 'hr', label: 'HR' },
]

type OpenMenu = { kind: 'area'; id: string } | { kind: 'alerts' } | { kind: 'me' } | null

/**
 * The frame around every page: areas on a rail, the chosen area's pages beside it, tools along the
 * top. On a phone the rail becomes a bottom bar and an area opens as a sheet.
 *
 * What goes where is in src/lib/nav.ts.
 */
export default function AppShell({
  user,
  children,
  demoMode = false,
  demoPersona = 'founder',
  unreadCount = 0,
  clockSettings = null,
  birthdaysToday = [],
  extraPages = [],
  pageCounts = {},
}: {
  user: UserRow
  children: React.ReactNode
  demoMode?: boolean
  demoPersona?: string
  unreadCount?: number
  clockSettings?: HrClockSettings | null
  birthdaysToday?: HrBirthday[]
  /** Pages a flag opens up: Pipelines for Recruitment, the SGP pages for a coordinator. */
  extraPages?: string[]
  /** Page address -> how many things there need someone. Shown beside the page and on its area. */
  pageCounts?: Record<string, number>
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

  // ── Where we are ──────────────────────────────────────────────────────
  const isPartner = role === 'franchise_partner'
  const areas = areasFor(role, extraPages)
  const listed = isPartner
    ? PARTNER_PAGES.map((page) => ({ page, area: '' }))
    : areas.flatMap((a) => pagesOf(a).map((page) => ({ page, area: a.label })))
  const reachable = [...listed, ...OTHER_PAGES.map((page) => ({ page, area: '' }))]
  const current = pageFor(pathname, reachable.map((r) => r.page))
  const currentHref = current?.href
  const currentArea = areas.find((a) => pagesOf(a).some((p) => p.href === currentHref)) ?? null

  // The page list beside the rail. A per-browser preference, under the key the old collapsible
  // sidebar used, so someone who kept that narrow starts narrow here too.
  const [panelOpen, setPanelOpen] = useState(true)
  // Area id -> the page last used in it, so an area returns you to where you were.
  const [lastPages, setLastPages] = useState<Record<string, string>>({})
  useEffect(() => {
    setPanelOpen(localStorage.getItem(PANEL_KEY) !== '1')
    try { setLastPages(JSON.parse(localStorage.getItem(LAST_KEY) ?? '{}')) } catch { /* start fresh */ }
  }, [])
  function togglePanel() {
    localStorage.setItem(PANEL_KEY, panelOpen ? '1' : '0')
    setPanelOpen(!panelOpen)
    setMenu(null)
  }
  const currentAreaId = currentArea?.id
  useEffect(() => {
    if (!currentAreaId || !currentHref) return
    setLastPages((prev) => {
      if (prev[currentAreaId] === currentHref) return prev
      const next = { ...prev, [currentAreaId]: currentHref }
      localStorage.setItem(LAST_KEY, JSON.stringify(next))
      return next
    })
  }, [currentAreaId, currentHref])
  /** Checked against what the role can see now, in case it has changed since. */
  function areaHref(area: NavArea) {
    const pages = pagesOf(area)
    return pages.find((p) => p.href === lastPages[area.id])?.href ?? pages[0].href
  }

  // ── Menus: one open at a time ─────────────────────────────────────────
  const [menu, setMenu] = useState<OpenMenu>(null)
  const [goOpen, setGoOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLElement | null>(null)
  const goReturnRef = useRef<HTMLElement | null>(null)

  function toggleMenu(next: NonNullable<OpenMenu>, e: React.MouseEvent<HTMLElement>) {
    const same = menu?.kind === next.kind && (next.kind !== 'area' || (menu.kind === 'area' && menu.id === next.id))
    triggerRef.current = e.currentTarget
    setMenu(same ? null : next)
    if (next.kind === 'alerts' && !same) loadNotifications()
  }
  function openGo() {
    goReturnRef.current = document.activeElement as HTMLElement | null
    setMenu(null)
    setGoOpen(true)
  }
  function closeGo() {
    setGoOpen(false)
    goReturnRef.current?.focus()
  }

  // Anything that navigates also closes what it was opened from.
  useEffect(() => { setMenu(null); setGoOpen(false) }, [pathname])

  useEffect(() => {
    if (!menu) return
    // Keyboard users land in what they opened; the first control is the obvious place to start.
    if (triggerRef.current?.matches(':focus-visible')) {
      menuRef.current?.querySelector<HTMLElement>('a, button')?.focus()
    }
    function onDown(e: MouseEvent) {
      const target = e.target as HTMLElement
      // A trigger does its own opening and closing on click.
      if (menuRef.current?.contains(target) || target.closest('[data-nav-trigger]')) return
      setMenu(null)
    }
    function onKey(e: KeyboardEvent) {
      if (e.key !== 'Escape') return
      setMenu(null)
      triggerRef.current?.focus()
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [menu])

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'k') return
      e.preventDefault()
      setMenu(null)
      setGoOpen((open) => {
        if (!open) goReturnRef.current = document.activeElement as HTMLElement | null
        return !open
      })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // ── Notifications ─────────────────────────────────────────────────────
  // The badge count is server-rendered on every navigation; the list itself is only fetched when
  // somebody actually opens the panel. Read state lives in the database, which is what lets reading
  // something on a laptop clear the badge on a phone.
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
  function handleMarkAll() {
    setItems((prev) => prev.map((n) => n.read_at ? n : { ...n, read_at: new Date().toISOString() }))
    setUnread(0)
    markAllNotificationsRead().then(() => router.refresh())
  }
  function openNotification(n: AppNotification) {
    setMenu(null)
    if (!n.read_at) {
      setItems((prev) => prev.map((x) => x.id === n.id ? { ...x, read_at: new Date().toISOString() } : x))
      setUnread((c) => Math.max(0, c - 1))
      void markNotificationsRead([n.id])
    }
    if (n.link) router.push(n.link)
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

  const showClockWidget = CLOCK_WIDGET_ROLES.includes(role) && !!clockSettings
  const showConnectAssistant = CONNECT_ASSISTANT_ROLES.includes(role)
  const bellTitle = unread > 0 ? `${unread} unread notification${unread === 1 ? '' : 's'}` : 'No new notifications'

  // ── Pieces used more than once ────────────────────────────────────────
  const closeMenu = () => setMenu(null)

  function pageLink(page: NavPage) {
    const on = page.href === currentHref
    return (
      <Link key={page.href} href={page.href} className={`${styles.pageLink} ${on ? styles.pageLinkOn : ''}`}
            aria-current={on ? 'page' : undefined} onClick={closeMenu}>
        {page.label}
        {pageCounts[page.href] > 0 && <span className={styles.pageCount} title={`${pageCounts[page.href]} new`}>{pageCounts[page.href]}</span>}
      </Link>
    )
  }
  function areaCount(area: NavArea) {
    return pagesOf(area).reduce((n, p) => n + (pageCounts[p.href] ?? 0), 0)
  }
  function pageList(area: NavArea) {
    return area.groups.map((g) => (
      <div key={g.label ?? area.id}>
        {g.label && area.groups.length > 1 && <div className={styles.pageGroup}>{g.label}</div>}
        {g.pages.map(pageLink)}
      </div>
    ))
  }
  const openArea = menu?.kind === 'area' ? menu.id : null

  function areaLink(key: string, label: string, icon: string[], href: string, on: boolean, count = 0) {
    return (
      <Link key={key} href={href} className={`${styles.area} ${on ? styles.areaOn : ''}`}
            aria-current={on ? 'true' : undefined} onClick={closeMenu}>
        <NavIcon paths={icon} size={22} />
        <span>{label}</span>
        {count > 0 && <span className={styles.areaCount} aria-label={`${count} new`}>{count > 99 ? '99+' : count}</span>}
      </Link>
    )
  }
  function areaButton(id: string, label: string, icon: string[], on: boolean, count = 0) {
    return (
      <button key={id} type="button" data-nav-trigger className={`${styles.area} ${on ? styles.areaOn : ''}`}
              aria-expanded={openArea === id} onClick={(e) => toggleMenu({ kind: 'area', id }, e)}>
        <NavIcon paths={icon} size={22} />
        <span>{label}</span>
        {count > 0 && <span className={styles.areaCount} aria-label={`${count} new`}>{count > 99 ? '99+' : count}</span>}
      </button>
    )
  }
  /** `asLink`: go straight there. Otherwise the area opens its list first. */
  function areaItem(area: NavArea, asLink: boolean) {
    const on = openArea ? openArea === area.id : currentAreaId === area.id
    return asLink || pagesOf(area).length === 1
      ? areaLink(area.id, area.label, area.icon, areaHref(area), on, areaCount(area))
      : areaButton(area.id, area.label, area.icon, on, areaCount(area))
  }

  const mainAreas = areas.filter((a) => a.id !== 'admin')
  const adminArea = areas.find((a) => a.id === 'admin')
  const showPanel = panelOpen && !!currentArea && pagesOf(currentArea).length > 1
  const partnerMore = PARTNER_PAGES.slice(4)
  const menuArea = areas.find((a) => a.id === openArea)

  return (
    // The shell is the one place that knows who is looking, so it is where the wiki is told. Every
    // WikiButton below reads it from context rather than being handed a role it has no other use for.
    <WikiRoleProvider role={role}>
    <div className={styles.shell}>
      <nav className={styles.rail} aria-label="Areas">
        <Link href="/" className={styles.brand} title={demoMode ? 'AA Labs — Demo' : 'Earlyseed Ventures'}>
          {/* The symbol carries no text, so one file serves every theme. */}
          <img src="/brand/ecosystem-symbol.png" alt="Ecosystem" width={32} height={30} />
        </Link>
        {isPartner
          ? PARTNER_PAGES.map((p) => areaLink(p.href, p.label, p.icon ?? [], p.href, p.href === currentHref))
          : mainAreas.map((a) => areaItem(a, panelOpen))}
        {adminArea && <div className={styles.railEnd}>{areaItem(adminArea, panelOpen)}</div>}
      </nav>

      {showPanel && (
        <nav className={styles.panel} aria-label={`${currentArea.label} pages`}>
          <div className={styles.panelHead}>
            <span className={styles.panelTitle}>{currentArea.label}</span>
            <button type="button" className={styles.iconBtn} onClick={togglePanel} title="Hide this list" aria-label="Hide the page list">
              <NavIcon paths={ICONS.list} size={18} />
            </button>
          </div>
          {pageList(currentArea)}
        </nav>
      )}

      <div className={styles.contentCol}>
        <header className={styles.topbar}>
          {!isPartner && !panelOpen && (
            <button type="button" className={`${styles.iconBtn} ${styles.wideOnly}`} onClick={togglePanel} title="Keep the page list open" aria-label="Show the page list">
              <NavIcon paths={ICONS.list} size={18} />
            </button>
          )}
          <div className={styles.crumb}>
            {currentArea && pagesOf(currentArea).length > 1 && <span className={styles.wideOnly}>{currentArea.label} / </span>}
            {current && <Link href={current.href} className={styles.crumbPage}>{current.label}</Link>}
          </div>
          {demoMode && <span className={styles.demoChip}>Demo</span>}

          <button type="button" className={styles.find} onClick={openGo}>
            <NavIcon paths={ICONS.search} size={16} />
            <span className={styles.findText}>Go to a page</span>
            <kbd className={styles.kbd}>Ctrl K</kbd>
          </button>
          {showClockWidget && clockSettings && (
            <div className={styles.clockSlot}>
              <HrClockWidget settings={clockSettings} birthdaysToday={birthdaysToday} />
            </div>
          )}
          <button type="button" className={`${styles.iconBtn} ${styles.compactOnly}`} onClick={openGo} aria-label="Go to a page">
            <NavIcon paths={ICONS.search} />
          </button>
          <WikiHelpButton className={`${styles.iconBtn} ${styles.wideOnly}`} />
          {showConnectAssistant && <ConnectAssistant buttonClassName={styles.iconBtn} iconSize={20} />}
          {/* Every role has a bell: an escalation can be addressed to a partner. */}
          <button type="button" data-nav-trigger className={styles.iconBtn} title={bellTitle} aria-label={bellTitle}
                  aria-expanded={menu?.kind === 'alerts'} onClick={(e) => toggleMenu({ kind: 'alerts' }, e)}>
            <NavIcon paths={ICONS.bell} />
            {unread > 0 && <span className={styles.alertsBadge}>{unread > 9 ? '9+' : unread}</span>}
          </button>
          <button type="button" data-nav-trigger className={styles.me} title={displayName} aria-label="Your menu"
                  aria-expanded={menu?.kind === 'me'} onClick={(e) => toggleMenu({ kind: 'me' }, e)}>
            {user.photo_url ? <img src={user.photo_url} alt="" /> : initials}
          </button>
        </header>

        <main className={styles.main}>{children}</main>

        <nav className={styles.bottomBar} aria-label="Areas">
          {isPartner ? (
            <>
              {PARTNER_PAGES.slice(0, 4).map((p) => areaLink(p.href, p.label.replace(/^My /, ''), p.icon ?? [], p.href, !openArea && p.href === currentHref))}
              {areaButton('more', 'More', ICONS.more, openArea === 'more' || (!openArea && partnerMore.some((p) => p.href === currentHref)))}
            </>
          ) : mainAreas.map((a) => areaItem(a, false))}
        </nav>
      </div>

      {/* Outside the bars above: they blur what is behind them, which would trap a fixed child. */}
      {menu && menu.kind === 'area' && (
        <>
          <div className={styles.sheetScrim} aria-hidden="true" />
          <div ref={menuRef} className={styles.areaMenu}>
            <nav aria-label={`${menuArea?.label ?? 'More'} pages`}>
              <div className={styles.panelHead}><span className={styles.panelTitle}>{menuArea?.label ?? 'More'}</span></div>
              {menuArea ? pageList(menuArea) : partnerMore.map(pageLink)}
            </nav>
          </div>
        </>
      )}
      {menu?.kind === 'alerts' && (
        <div ref={menuRef} className={`${styles.topMenu} ${styles.topMenuWide}`}>
          <AlertsPanel items={items} loading={itemsLoading} unreadCount={unread} onSelect={openNotification} onMarkAll={handleMarkAll} />
        </div>
      )}
      {menu?.kind === 'me' && (
        <div ref={menuRef} className={styles.topMenu}>
          <div className={styles.meHead}>
            <div className={styles.meName}>{displayName}</div>
            {user.email && user.email !== displayName && <div className={styles.meEmail}>{user.email}</div>}
          </div>
          {/* The bottom bar has no room for Admin, so on a phone it is here. */}
          {adminArea && (
            <button type="button" data-nav-trigger className={`${styles.pageLink} ${styles.phoneOnly}`}
                    onClick={(e) => toggleMenu({ kind: 'area', id: 'admin' }, e)}>Admin</button>
          )}
          <Link href="/settings" className={styles.pageLink} onClick={closeMenu}>Settings</Link>
          <Link href="/wiki" className={styles.pageLink} onClick={closeMenu}>Full wiki</Link>
          <button type="button" className={styles.pageLink} onClick={toggleTheme}>
            {isDarkTheme(theme) ? 'Light mode' : 'Dark mode'}
          </button>
          <button type="button" className={styles.pageLink} onClick={handleSignOut}>Sign out</button>
          {demoMode && (
            <div className={styles.personaSwitcher}>
              <div className={styles.personaLabel}>Viewing as</div>
              <div className={styles.personaRow}>
                {DEMO_PERSONAS.map((p) => (
                  <button key={p.value} type="button" disabled={isPersonaSwitching}
                          className={`${styles.personaBtn} ${demoPersona === p.value ? styles.personaBtnActive : ''}`}
                          onClick={() => handlePersonaSwitch(p.value)}>{p.label}</button>
                ))}
              </div>
              <button type="button" className={styles.exitDemoBtn} onClick={handleExitDemo}>← Exit Demo</button>
            </div>
          )}
        </div>
      )}
      {goOpen && <GoToPage pages={reachable} onClose={closeGo} />}
    </div>
    </WikiRoleProvider>
  )
}
