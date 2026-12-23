'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import styles from '@/app/_components/filter-tabs.module.css'

const TABS = [
  { href: '/events', label: 'Upcoming' },
  { href: '/events/past', label: 'Past' },
  { href: '/events/kpi', label: 'KPIs' },
]

/** The three events pages, which share one entry in the navigation. */
export default function EventsTabs() {
  const pathname = usePathname()
  return (
    <nav className={styles.tabs} aria-label="Events">
      {TABS.map((t) => (
        <Link key={t.href} href={t.href} className={`${styles.tab} ${pathname === t.href ? styles.tabActive : ''}`}
              aria-current={pathname === t.href ? 'page' : undefined}>
          {t.label}
        </Link>
      ))}
    </nav>
  )
}
