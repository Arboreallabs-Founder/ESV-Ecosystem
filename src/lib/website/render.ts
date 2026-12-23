/**
 * Draws one item the way the website does, so a draft can be seen before it is published.
 *
 * A mirror of the site's own templates (tools/events/render.py, tools/careers/render.py and
 * tools/press/render.py in its repo). Those build the real pages; this is only for the preview, which
 * drops the result into the live page so the header, styles and neighbours are real. A test compares
 * the two on sample items: if a template changes there, change it here.
 */
import type { AnyItem, Collection, OpeningItem, PastItem, Photo, Post, PressItem, StoryItem, UpcomingItem } from './content'

const ENT: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#x27;' }
const e = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ENT[c])
const text = (s: string) => e(s).replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a class="post__link" href="$2">$1</a>')
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

const PLUS = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3.5v9M3.5 8h9"/></svg>'
const BACK = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M10 3.5 5.5 8l4.5 4.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>'
const EXT = '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M6 3.5h6.5V10M12.5 3.5 4 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>'

/** Where a photo is: on the site, or a temporary link to an upload. */
export type PhotoUrl = (folder: 'events' | 'careers', photo: string) => string
export const sitePhoto: PhotoUrl = (folder, photo) => `assets/${folder}/${photo}.webp`

const step = (i: number) => (i ? ` style="--i:${i}"` : '')
const tags = (x: { mode: string; recurring?: boolean }) =>
  `<span class="ev-mode ev-mode--${e(x.mode)}">${e(cap(x.mode))}</span>${x.recurring ? ' <span class="ev-mode ev-mode--recurring">Recurring</span>' : ''}`

export function upcomingHtml(x: UpcomingItem, i = 0): string {
  if (x.kind === 'tba') {
    return `          <li class="ev-row" data-mode="${e(x.mode)}" data-reveal${step(i)}>
            <div class="ev-row__date" aria-label="Date to be announced"><span class="ev-row__day">TBA</span><span class="ev-row__month">Date</span></div>
            <div class="ev-row__body">
              <p class="ev-row__type">${e(x.type)} <span class="ev-mode ev-mode--${e(x.mode)}">${e(cap(x.mode))}</span></p>
              <h3 class="ev-row__title">${e(x.title)}</h3>
              <p class="ev-row__meta">${e(x.meta)}</p>
            </div>
            <a class="btn btn--sm ev-row__cta is-disabled" aria-disabled="true">Register</a>
          </li>`
  }
  const rows = (x.facts ?? []).map(([k, v]) => `\n                <div><dt>${e(k)}</dt><dd>${e(v)}</dd></div>`).join('')
  const facts = rows ? `\n              <dl class="ev-soon__facts">${rows}\n              </dl>` : ''
  const buttons = (x.register ? `
                <a class="btn lf-btn" href="${e(x.register.url)}" target="_blank" rel="noopener">Register<span class="visually-hidden"> for ${e(x.register.for || x.title)} (opens in a new tab)</span></a>` : '')
    + (x.about ? `
                <a class="btn btn--ghost" href="${e(x.about.href)}">${e(x.about.label)}</a>` : '')
  const ctas = buttons ? `\n              <div class="ev-soon__ctas">${buttons}\n              </div>` : ''
  const people = (x.speakers ?? []).map((s) => `
              <a href="team-${e(s.team)}.html"><img src="assets/team/${e(s.team)}.webp" alt="" width="600" height="600" loading="lazy" decoding="async" /><span>${e(s.name)}<small>${e(s.role)}</small></span></a>`).join('')
  const speakers = people ? `
            <div class="ev-soon__speakers">
              <p class="ev-soon__label">Featured speakers</p>${people}
            </div>` : ''
  return `          <li class="ev-soon" data-mode="${e(x.mode)}"${x.ends ? ` data-ends="${e(x.ends)}"` : ''} data-reveal${step(i)}>
            <div class="ev-soon__body">
              <p class="ev-soon__tags"><span class="ev-mode ev-mode--soon">Coming soon</span> ${tags(x)}</p>
              <h3 class="ev-soon__title">${e(x.title)}</h3>
              <p class="ev-soon__when">${e(x.when)}</p>
              <p class="ev-soon__text">${e(x.text)}</p>${facts}${ctas}
            </div>${speakers}
          </li>`
}

const img = (p: Photo, folder: 'events' | 'careers', url: PhotoUrl, lazy = true) =>
  `<img src="${e(url(folder, p.photo))}" alt="${e(p.alt)}" width="${p.size[0]}" height="${p.size[1]}" ${lazy ? 'loading="lazy" ' : ''}decoding="async" />`

type PostSource = Photo & { when: string; post: Post }
/** <main> of a past event's or a team story's own page. */
export function postHtml(x: PostSource, opts: {
  folder: 'events' | 'careers'; back: [string, string]; facts: [string, string][]; tags?: string; next?: { href: string; title: string }; url?: PhotoUrl
}): string {
  const p = x.post, url = opts.url ?? sitePhoto
  const photos = p.photos
  const rows = photos.length === 4 ? [photos.slice(0, 2), photos.slice(2)] : photos.length ? [photos] : []
  const ratio = (f: Photo) => f.size[0] / f.size[1]
  const gallery = rows.map((row) => {
    const items = row.map((f, k) => `<li style="--ratio:${ratio(f).toFixed(3)};--i:${k}" data-reveal>${img(f, opts.folder, url)}</li>`).join('')
    const narrow = row.reduce((n, f) => n + ratio(f), 0) < 2 ? ' ep-photos--narrow' : ''
    return `\n        <ul class="ep-photos${narrow}" role="list">${items}</ul>`
  }).join('')
  const blocks = p.blocks.map((b) => `          <section data-reveal><h2 class="ep-h">${e(b.h)}</h2>${(b.p ?? []).map((t) => `<p>${text(t)}</p>`).join('')}${b.list?.length ? `<ul role="list">${b.list.map((t) => `<li>${text(t)}</li>`).join('')}</ul>` : ''}</section>`)
  const [href, label] = opts.back
  return `  <main id="main" class="post-page">
    <article class="post ep" aria-labelledby="post-title">
      <header class="post__head container">
        <a class="post__back" href="${href}">${BACK}${label}</a>
        <p class="ep-when" data-reveal>${e(x.when)} ${opts.tags ?? ''}</p>
        <h1 class="post__title" id="post-title" data-reveal style="--i:1">${e(p.title)}</h1>
        <p class="post__lede" data-reveal style="--i:2">${text(p.lede)}</p>
      </header>

      <figure class="post__hero ep-hero${x.size[0] <= x.size[1] ? ' ep-hero--square' : ''} container" data-reveal>${img(x, opts.folder, url, false)}</figure>

      <div class="ep-body container">
        <dl class="ep-facts" data-reveal>
${opts.facts.map(([k, v]) => `          <div><dt>${e(k)}</dt><dd>${e(v)}</dd></div>`).join('\n')}
        </dl>
        <div class="ep-text">
${blocks.join('\n')}
        </div>
      </div>

      <div class="container">${gallery}
        <div class="post__close ep-close" data-reveal>
          <p class="post__quote">${e(p.close)}</p>
          <div class="hero__ctas">
            <a class="btn" href="${e(p.cta[1])}">${e(p.cta[0])}</a>
            <a class="btn btn--ghost" href="${href}">${label}</a>
          </div>
${opts.next ? `          <a class="ep-next" href="${e(opts.next.href)}"><span>Next</span>${e(opts.next.title)}</a>\n` : ''}        </div>
      </div>
    </article>
  </main>`
}
export const pastHtml = (x: PastItem, url?: PhotoUrl, next?: { href: string; title: string }) => postHtml(x, {
  folder: 'events', back: ['events.html#past', 'All events'], url, next,
  facts: [['Event', x.title], ['Where', x.place], ['Our part', x.role]], tags: `<span class="ev-item__tags">${tags(x)}</span>`,
})
export const storyHtml = (x: StoryItem, url?: PhotoUrl, next?: { href: string; title: string }) =>
  postHtml(x, { folder: 'careers', back: ['careers.html#life', 'Life at Earlyseed'], facts: x.facts, url, next })

/** The card a past event gets on the Events page. */
export function pastCardHtml(x: PastItem, i = 0, url: PhotoUrl = sitePhoto): string {
  return `          <li class="ev-item" id="${e(x.id)}" data-mode="${e(x.mode)}" data-reveal style="--i:${i % 3}">
            <img class="ev-item__photo${x.fit === 'contain' ? ' ev-item__photo--whole' : ''}" src="${e(url('events', x.photo))}" alt="" width="${x.size[0]}" height="${x.size[1]}" loading="lazy" decoding="async" />
            <p class="ev-item__when">${e(x.when)} <span class="ev-item__tags">${tags(x)}</span></p>
            <h3 class="ev-item__title"><a href="event-${e(x.id)}.html">${e(x.title)}</a></h3>
            <p class="ev-item__place">${e(x.role)} · ${e(x.place)}</p>
            <p class="ev-item__text">${e(x.text)}</p>
            <span class="person__more ev-item__more" aria-hidden="true">Read the story ${PLUS}</span>
          </li>`
}

export function openingHtml(o: OpeningItem, careers: string): string {
  const col = (title: string, items?: string[]) => (items?.length ? `<div><h4>${title}</h4><ul role="list">${items.map((t) => `<li>${e(t)}</li>`).join('')}</ul></div>` : '')
  return `          <details class="lf-role">
            <summary><span class="lf-role__title">${e(o.title)}</span><span class="lf-role__meta">${[o.team, o.location, o.type].filter(Boolean).map(e).join(' · ')}</span><svg viewBox="0 0 16 16" width="18" height="18" aria-hidden="true"><path d="M8 3v10M3 8h10" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></summary>
            <div class="lf-role__body">
              <p>${e(o.summary)}</p>
              <div class="lf-role__cols">${col('What you will do', o.do)}${col('What we are looking for', o.bring)}</div>
              <a class="btn lf-btn" href="${e(o.apply || careers)}">Apply for this role</a>
            </div>
          </details>`
}

const pressLink = (x: PressItem, cls: string, inner: string) =>
  `<a class="${cls}" href="${e(x.url)}" target="_blank" rel="noopener noreferrer" aria-label="Read article: ${e(x.title)}, ${e(x.publication)} (opens in a new tab)">${inner}</a>`
const pressTime = (x: PressItem) => (x.date ? `<time datetime="${e(x.date)}">${e(x.dateLabel)}</time>` : `<span>${e(x.dateLabel)}</span>`)

export function pressRowHtml(x: PressItem): string {
  return `              <li class="press-row" data-type="${e(x.coverageType)}">
                <span class="press-row__pub">${e(x.publication)}</span>
                ${pressLink(x, 'press-row__title', `${e(x.title)} ${EXT}`)}
                <span class="press-row__meta">${pressTime(x)} · ${e(x.typeLabel)}</span>
                
              </li>`
}
export function pressCardHtml(x: PressItem, story: string): string {
  return `            <li class="press-card" data-type="${e(x.coverageType)}">
              <article class="press-card__inner">
                <p class="press-card__pub">${e(x.publication)}</p>
                <p class="press-card__meta">${pressTime(x)}<span class="press-card__type">${e(x.typeLabel)}</span></p>
                <h3 class="press-card__title">${e(x.title)}</h3>
                <p class="press-card__topic">${e(story)}</p>
                <p class="press-card__mention">${e(x.mentions)}</p>
                
                ${pressLink(x, 'press-card__link', `Read article ${EXT}`)}
              </article>
            </li>`
}

// ── Into the live page ───────────────────────────────────────────────────────

/** The page each kind of item is previewed on. A post borrows any existing post for its frame. */
export const PREVIEW_PAGE: Record<Collection, string> = {
  upcoming: '/events', past: '/events', opening: '/careers', story: '/careers', press: '/press',
}
/** Marks the item, so the preview can scroll to it. */
export const FOCUS = 'data-cms-focus'
const focus = (html: string) => html.replace(/^(\s*<[a-z]+)/, `$1 ${FOCUS}`)
/** Put `html` in place of whatever `pattern` finds. A function, so "$" in the content stays a "$". */
const put = (page: string, pattern: RegExp, make: (m: string[]) => string) => page.replace(pattern, (...m) => make(m as string[]))

/**
 * The live page with this item in it. `view` is 'page' for the item's own page (past events and
 * stories), or 'list' for the page it is listed on.
 */
export function previewHtml(page: string, siteUrl: string, c: Collection, item: AnyItem, ctx: {
  view: 'page' | 'list'; url: PhotoUrl; careers: string; stories: Record<string, string>
}): string {
  let out = page
  const main = (html: string) => put(out, /<main[\s\S]*<\/main>/, () => html)
  if (c === 'past' && ctx.view === 'page') out = main(pastHtml(item as PastItem, ctx.url))
  else if (c === 'story' && ctx.view === 'page') out = main(storyHtml(item as unknown as StoryItem, ctx.url))
  else if (c === 'upcoming') {
    out = put(out, /(<ul class="ev-list"[^>]*>)[\s\S]*?(<\/ul>\s*<p class="ev-empty")/, (m) => `${m[1]}\n${focus(upcomingHtml(item as unknown as UpcomingItem))}\n        ${m[2]}`)
  } else if (c === 'past') {
    const id = String(item.id ?? '')
    out = put(out, new RegExp(`\\s*<li class="ev-item" id="${id.replace(/[^a-z0-9-]/g, '') || '-'}"[\\s\\S]*?</li>`), () => '')
    out = put(out, /\s*<li class="ev-item"/, (m) => `\n${focus(pastCardHtml(item as PastItem, 0, ctx.url))}${m[0]}`)
  } else if (c === 'opening') {
    out = put(out, /(<div class="lf-roles"[^>]*>)[\s\S]*?(\n\s*<\/div>\s*<article class="lf-intern")/, (m) => `${m[1]}\n${focus(openingHtml(item as unknown as OpeningItem, ctx.careers)).replace('<details', '<details open')}${m[2]}`)
  } else if (c === 'story') {
    const s = item as unknown as StoryItem
    if (s.card) {
      const card = `<article class="lf-ev" ${FOCUS}>${img(s, 'careers', ctx.url)}<h3 class="lf-ev__title">${e(s.card.title)}</h3><p>${e(s.card.text)}</p><a class="post__link lf-ev__link" href="#">Read the story</a></article>`
      out = put(out, /(<div class="lf-ev-pair">[\s\S]*?<\/article>\s*<\/div>)(?![\s\S]*<div class="lf-ev-pair">)/, (m) => `${m[1]}<div class="lf-ev-pair">${card}</div>`)
    }
  } else if (c === 'press') {
    const x = item as unknown as PressItem
    const story = x.newTopic || ctx.stories[x.topic] || ''
    if (x.featured) out = put(out, /(<ul class="strip__track"[^>]*>)/, (m) => `${m[1]}\n${focus(pressCardHtml(x, story))}`)
    out = put(out, /<details class="press-all__box"/, () => '<details open class="press-all__box"')
    out = put(out, /\s*<section class="press-group"/, (m) => `\n          <section class="press-group" ${x.featured ? '' : FOCUS}><h3 class="press-group__title">${e(story)}</h3><ul class="press-group__list" role="list">\n${pressRowHtml(x)}\n</ul></section>${m[0]}`)
  }
  // No scripts: the site shows everything without them, and a preview has no use for the rest.
  out = out.replace(/<script\b[\s\S]*?<\/script>/g, '')
  return put(out, /<head>/, () => `<head><base href="${e(siteUrl)}/"><style>html{scroll-behavior:auto!important}a,button,summary{pointer-events:none}</style>`)
}
