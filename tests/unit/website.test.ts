import { describe, expect, it } from 'vitest'
import rendered from '../fixtures/website/rendered.json'
import {
  applyChanges, blankItem, canEditCollection, eventEnds, eventWhen, problemsWith, sameItem, shortDate, slugify, startOf, tidy, toFile, uniqueId,
  type AnyItem, type OpeningItem, type PastItem, type PressItem, type SiteFiles, type StoryItem, type UpcomingItem,
} from '@/lib/website/content'
import { openingHtml, pastCardHtml, pastHtml, pressCardHtml, pressRowHtml, previewHtml, sitePhoto, storyHtml, upcomingHtml } from '@/lib/website/render'

const next = (prefix: string) => ({ href: `${prefix}next-one.html`, title: 'The next one' })
const as = <T,>(x: unknown) => x as T

describe('website preview draws items as the website does', () => {
  it('upcoming events', () => rendered.upcoming.forEach((r, i) => expect(upcomingHtml(as<UpcomingItem>(r.item), i)).toBe(r.html)))
  it('past event cards', () => rendered.pastCards.forEach((r, i) => expect(pastCardHtml(as<PastItem>(r.item), i)).toBe(r.html)))
  it('past event pages', () => rendered.pastPages.forEach((r) => expect(pastHtml(as<PastItem>(r.item), undefined, next('event-'))).toBe(r.html)))
  it('team story pages', () => rendered.storyPages.forEach((r) => expect(storyHtml(as<StoryItem>(r.item), undefined, next('life-'))).toBe(r.html)))
  it('open roles', () => rendered.openings.forEach((r) => expect(openingHtml(as<OpeningItem>(r.item), 'https://ecosystem.earlyseedventures.com/apply/careers')).toBe(r.html)))
  it('press', () => {
    const { items, stories, featured, all } = rendered.press
    for (const i of as<PressItem[]>(items)) {
      expect(all).toContain(pressRowHtml(i))
      if (i.featured) expect(featured).toContain(pressCardHtml(i, as<Record<string, string>>(stories)[i.topic]))
    }
  })
})

const files = (): SiteFiles => structuredClone(as<SiteFiles>({
  events: { _readme: 'note', upcoming: rendered.upcoming.slice(0, 3).map((r) => r.item), past: rendered.pastCards.map((r) => r.item) },
  press: { stories: rendered.press.stories, items: rendered.press.items },
  stories: { stories: rendered.storyPages.map((r) => r.item) },
  openings: { careers: 'https://x.com', openings: [{ title: 'By hand', summary: 's' }] },
}))

describe('website changes', () => {
  it('finds nothing wrong with what is already on the site', () => {
    const f = files()
    for (const x of f.events.upcoming!) expect(problemsWith('upcoming', as<AnyItem>(x))).toEqual([])
    for (const x of f.events.past) expect(problemsWith('past', as<AnyItem>(x))).toEqual([])
    for (const x of f.stories.stories) expect(problemsWith('story', as<AnyItem>(x))).toEqual([])
    for (const x of f.press.items) expect(problemsWith('press', as<AnyItem>(x))).toEqual([])
  })
  it('leaves an untouched item exactly as it was', () => {
    const f = files()
    for (const x of f.events.upcoming!) expect(tidy('upcoming', as<AnyItem>(x))).toEqual(x)
    for (const x of f.events.past) expect(tidy('past', as<AnyItem>(x))).toEqual(x)
    for (const x of f.press.items) expect(tidy('press', as<AnyItem>(x))).toEqual(x)
  })
  it('will not publish a blank form', () => {
    for (const c of ['upcoming', 'past', 'opening', 'story', 'press'] as const) expect(problemsWith(c, blankItem(c)).length).toBeGreaterThan(1)
  })
  it('refuses what would break the site or link somewhere unsafe', () => {
    const role = { title: 'R', summary: 'S' }
    expect(problemsWith('opening', role)).toEqual([])
    expect(problemsWith('opening', { ...role, summary: 'a {{B}}' })).toHaveLength(1)
    expect(problemsWith('opening', { ...role, summary: '[x](javascript:alert)' })).toHaveLength(1)
    expect(problemsWith('opening', { ...role, apply: 'javascript:alert(1)' })).toHaveLength(1)
    const press = as<AnyItem>(rendered.press.items[0])
    expect(problemsWith('press', { ...press, date: '2026-01-01"><b' })).toHaveLength(1)
    expect(problemsWith('press', { ...press, verificationStatus: 'unverified' })).toHaveLength(1)
  })
  it('adds, edits and removes, and undoing puts the files back', () => {
    const before = files()
    const edited = { ...as<AnyItem>(before.events.past[1]), title: 'Renamed' }
    const { files: after, applied } = applyChanges(before, [
      { collection: 'upcoming', id: 'later', after: { kind: 'card', title: 'Later', ends: '2027-05-01T18:00:00+05:30' } },
      { collection: 'past', id: before.events.past[1].id, after: edited },
      { collection: 'past', id: before.events.past[0].id, after: null },
      { collection: 'press', id: 'n', after: { title: 'N', newTopic: 'Kyoora funding' } },
      { collection: 'opening', id: 'by-hand', after: null },
    ])
    expect(before).toEqual(files())
    // By date, and above the "to be announced" lines.
    expect(after.events.upcoming!.map((x) => x.id)).toEqual(['startup-mixer-5', 'later', 'investor-session', 'campus-programme'])
    expect(after.events.past.map((x) => x.title)[0]).toBe('Renamed')
    expect(after.press.stories['kyoora-funding']).toBe('Kyoora funding')
    expect(after.press.items.at(-1)).toEqual({ id: 'n', title: 'N', topic: 'kyoora-funding' })
    expect(after.openings.openings).toEqual([])
    const undone = applyChanges(after, [...applied].reverse().map((a) => ({ collection: a.collection, id: a.id, after: a.before, index: a.index }))).files
    expect(undone.events).toEqual(before.events)
    expect(undone.press.items).toEqual(before.press.items)
  })
  it('writes files the way the website does', () => {
    expect(toFile({ a: [], b: ['é'] })).toBe('{\n  "a": [],\n  "b": [\n    "é"\n  ]\n}\n')
  })
  it('compares items whatever the key order', () => {
    expect(sameItem({ a: 1, b: { c: 2, d: undefined } }, { b: { c: 2 }, a: 1 })).toBe(true)
    expect(sameItem(null, undefined)).toBe(true)
    expect(sameItem([1, 2], [2, 1])).toBe(false)
  })
  it('keeps press from HR, and everything from others', () => {
    expect(canEditCollection('hr', 'press')).toBe(false)
    expect(canEditCollection('hr', 'past')).toBe(true)
    expect(canEditCollection('associate', 'past')).toBe(false)
  })
})

describe('website words', () => {
  it('dates', () => {
    expect(eventWhen('2026-12-02', '16:00', '18:00')).toBe('Wednesday 2 December 2026, 4 to 6 pm')
    expect(eventWhen('2027-01-09', '11:30', '13:00')).toBe('Saturday 9 January 2027, 11:30 am to 1 pm')
    expect(eventWhen('2027-01-09')).toBe('Saturday 9 January 2027')
    expect(eventWhen('')).toBe('')
    for (const [a, b] of [['16:00', '18:00'], ['11:30', '13:00'], ['00:15', '01:00'], ['12:00', '14:00'], ['09:00', '']]) expect(startOf(eventWhen('2027-01-09', a, b))).toBe(a)
    expect(startOf(rendered.upcoming[0].item.when)).toBe('16:00')
    expect(startOf('Friday 1 January 2027')).toBe('')
    expect(eventEnds('2026-12-02', '16:00', '18:00')).toBe('2026-12-02T18:00:00+05:30')
    expect(eventEnds('2026-12-02', '20:00', '01:00')).toBe('2026-12-02T23:59:00+05:30')
    expect(shortDate('2024-05-12')).toBe('12 May 2024')
    expect(shortDate('2024-09-02')).toBe('2 Sep 2024')
  })
  it('addresses', () => {
    expect(slugify('Founder’s Café & Mixer!')).toBe('founders-cafe-mixer')
    expect(slugify('मुंबई')).toBe('item')
    expect(uniqueId('A b', ['a-b', 'a-b-2'])).toBe('a-b-3')
  })
})

describe('website preview page', () => {
  const page = '<html><head><title>x</title></head><body><script>bad()</script><ul class="ev-list" role="list"><li>old</li></ul>\n <p class="ev-empty" hidden></p></body></html>'
  it('swaps the item in, drops scripts, and keeps "$" as typed', () => {
    const html = previewHtml(page, 'https://site', 'upcoming', { kind: 'tba', title: 'Cost $1 $& <b>', type: 't', meta: 'm', mode: 'online' }, { view: 'list', url: sitePhoto, careers: '', stories: {} })
    expect(html).toContain('Cost $1 $&amp; &lt;b&gt;')
    expect(html).toContain('<base href="https://site/">')
    expect(html).toContain('data-cms-focus')
    expect(html).not.toContain('old')
    expect(html).not.toContain('<script')
  })
})
