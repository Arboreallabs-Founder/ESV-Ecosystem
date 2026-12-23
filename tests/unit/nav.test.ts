import { describe, expect, it } from 'vitest'
import { existsSync } from 'node:fs'
import { areasFor, NAV_AREAS, pageFor, pagesOf, PARTNER_PAGES, searchPages } from '@/lib/nav'

const hrefs = (role: string, extra?: string[]) => areasFor(role, extra).flatMap(pagesOf).map((p) => p.href)
const all = [...NAV_AREAS.flatMap(pagesOf), ...PARTNER_PAGES]

describe('nav', () => {
  it('points every entry at a page that exists', () => {
    for (const p of all) expect(existsSync(`src/app/(app)${p.href}/page.tsx`), p.href).toBe(true)
  })
  it('lists each page once', () => {
    const seen = NAV_AREAS.flatMap(pagesOf).map((p) => p.href)
    expect(new Set(seen).size).toBe(seen.length)
  })
  it('hides admin pages, and areas left empty, from everyone else', () => {
    for (const role of ['associate', 'general', 'hr']) expect(areasFor(role).map((a) => a.id)).not.toContain('admin')
    expect(areasFor('general').map((a) => a.id)).not.toContain('home')
    expect(areasFor('franchise_partner')).toEqual([])
  })
  it('shows Pipelines to HR only when flagged for recruitment', () => {
    expect(hrefs('hr')).not.toContain('/pipelines')
    expect(hrefs('hr', ['/pipelines'])).toContain('/pipelines')
  })
  it('keeps everything about partners in the SGP area', () => {
    expect(pagesOf(NAV_AREAS.find((a) => a.id === 'sgp')!).map((p) => p.href)).toEqual(['/general-leads', '/sgp-desk', '/admin/partners'])
    expect(hrefs('associate')).not.toContain('/sgp-desk')
    expect(hrefs('associate', ['/general-leads', '/sgp-desk'])).toContain('/general-leads')
    expect(areasFor('hr').find((a) => a.id === 'sgp')!.groups.flatMap((g) => g.pages).map((p) => p.href)).toEqual(['/admin/partners'])
  })
  it('matches the longest path, and only whole segments', () => {
    const pages = NAV_AREAS.flatMap(pagesOf)
    expect(pageFor('/tasks/kpi', pages)?.href).toBe('/tasks/kpi')
    expect(pageFor('/events/past', pages)?.href).toBe('/events')
    expect(pageFor('/admin/partners/abc', pages)?.href).toBe('/admin/partners')
    expect(pageFor('/hr-other', pages)).toBeNull()
  })
  it('finds a page by its old name, after pages that match by their own', () => {
    const pages = areasFor('founder').flatMap((a) => pagesOf(a).map((page) => ({ page, area: a.label })))
    expect(searchPages('personal to-do', pages)[0].page.href).toBe('/my-todos')
    expect(searchPages('past events', pages)[0].page.href).toBe('/events')
    expect(searchPages('deal', pages)[0].page.label).toMatch(/^Deal/)
    expect(searchPages('zzz', pages)).toEqual([])
  })
})
