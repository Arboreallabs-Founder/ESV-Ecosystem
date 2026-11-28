import { PDFDocument, rgb, type PDFFont, type PDFPage } from 'pdf-lib'
import fontkit from '@pdf-lib/fontkit'

/*
 * Assembles the Deal Book (20261124000000):
 *
 *   Cover → About Us → Contents → each deal's IM → Back page
 *
 * The four fixed pages come from the ESV IM Book template (src/lib/deal-book-assets/pages.pdf,
 * one page each, with the sample date and "Topic" lines removed; updated 29 November 2026), unless
 * a replacement design has been uploaded on /deal-book. The cover gets today's date where the
 * template's sample date was (its title is part of the design); the contents page gets the deal
 * list stamped on the template's centred lines (as many contents pages as the list needs).
 *
 * Every page between the cover and the back page is marked "Confidential · 7" (named version) or
 * "7": at the foot of the contents, and at the head of each IM page, because IMs are designed to the
 * edge and their own footers fill the bottom. About Us prints its own "02", so it only gets
 * "Confidential", at its foot.
 *
 * Positions in STAMP were measured from the template, in points from the bottom-left of an A4 page
 * (595 × 842). A replacement design should keep the same layout, or these need adjusting.
 */

export const STAMP = {
  /** The book's name, for the PDF's metadata (the cover design carries it). */
  title: 'Active Deal Book',
  /** Date on the cover, in Sorts Mill Goudy, under the template's "DATE" label. */
  coverDate: { x: 62.4, yFromBottom: 68.7, size: 13 },
  /** Contents entries, in Inter: centred; first baseline this far down from the top, then one every `lineGap`. */
  contents: { firstBaselineFromTop: 169.1, lineGap: 35.76, size: 12, perPage: 17, maxWidth: 394 },
  /** Page mark ("Confidential · 7"), in Inter, centred: at the foot of our own pages, at the head of IM pages. */
  pageMark: { footYFromBottom: 24, headYFromTop: 20, size: 8 },
  /** Named version only: "CONFIDENTIAL" on the cover, letter-spaced like its "DATE" and "CONTACT" labels, and in each numbered page's footer. */
  confidential: { coverX: 62.4, coverYFromBottom: 40, coverSize: 7, coverTracking: 2.1 },
}

const INK = rgb(0, 0, 0)
const MUTED = rgb(0.45, 0.42, 0.40)
/** The cover's own colours: its date (#111111) and its small labels (#6E4A3F). */
const COVER_INK = rgb(0x11 / 255, 0x11 / 255, 0x11 / 255)
const COVER_LABEL = rgb(0x6e / 255, 0x4a / 255, 0x3f / 255)

/** Template page order in pages.pdf. */
const TEMPLATE = { cover: 0, about: 1, contents: 2, back: 3 } as const

export type BookDeal = { title: string; pdf: Uint8Array }
export type BookDesigns = {
  cover: Uint8Array | null
  about: Uint8Array | null
  contents: Uint8Array | null
  back: Uint8Array | null
}
/** The bundled template and its fonts; see deal-book-assets.ts. */
export type BookAssets = { pages: Uint8Array; inter: Uint8Array; serif: Uint8Array }

/** "24 November 2026", in IST: on the cover and in the file name. */
export function bookDate(d = new Date()): string {
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' })
}

async function load(bytes: Uint8Array, what: string): Promise<PDFDocument> {
  try {
    return await PDFDocument.load(bytes, { ignoreEncryption: true })
  } catch {
    throw new Error(`${what} couldn't be read as a PDF. Re-export it as a standard PDF and upload it again.`)
  }
}

/** Copy every page of `src` onto the end of `out`; returns the new pages. */
async function append(out: PDFDocument, src: PDFDocument, indices = src.getPageIndices()): Promise<PDFPage[]> {
  const pages = await out.copyPages(src, indices)
  pages.forEach((p) => out.addPage(p))
  return pages
}

function fitText(text: string, font: PDFFont, size: number, maxWidth: number): string {
  if (font.widthOfTextAtSize(text, size) <= maxWidth) return text
  let t = text
  while (t.length > 1 && font.widthOfTextAtSize(`${t}…`, size) > maxWidth) t = t.slice(0, -1)
  return `${t.trimEnd()}…`
}

/** Characters the embedded fonts can't draw (emoji, some scripts) are dropped rather than crashing the build. */
function drawable(text: string, font: PDFFont): string {
  const ok = new Set(font.getCharacterSet())
  return Array.from(text).filter((ch) => ok.has(ch.codePointAt(0)!)).join('').replace(/\s+/g, ' ').trim() || '?'
}

/** Letter-spaced text from x; pdf-lib has no tracking option, so it goes a glyph at a time. */
function spaced(page: PDFPage, text: string, x: number, y: number, font: PDFFont, size: number, tracking: number, color = INK) {
  for (const ch of Array.from(text)) {
    page.drawText(ch, { x, y, size, font, color })
    x += font.widthOfTextAtSize(ch, size) + tracking
  }
}

function centred(page: PDFPage, text: string, y: number, font: PDFFont, size: number, color = INK) {
  const { width } = page.getSize()
  page.drawText(text, { x: (width - font.widthOfTextAtSize(text, size)) / 2, y, size, font, color })
}

export async function buildDealBook(opts: {
  designs: BookDesigns
  deals: BookDeal[]
  assets: BookAssets
  /** "Named" or "No-name"; goes in the PDF's metadata title. */
  versionLabel: string
  /** Mark the book Confidential: on the cover and in every numbered page's footer. */
  confidential?: boolean
  date?: Date
}): Promise<Uint8Array> {
  const out = await PDFDocument.create()
  out.registerFontkit(fontkit)
  out.setTitle(`ESV ${STAMP.title} (${opts.versionLabel}${opts.confidential ? ', Confidential' : ''})`)
  out.setAuthor('Earlyseed Ventures')
  out.setCreator('ESV Ecosystem')
  // Inter is a CFF font; pdf-lib's subsetter mangles those, so it goes in whole.
  const inter = await out.embedFont(opts.assets.inter, { subset: false })
  const serif = await out.embedFont(opts.assets.serif, { subset: true })
  const template = await PDFDocument.load(opts.assets.pages)

  // Load the IMs first: their page counts decide every page number after the contents.
  const deals = await Promise.all(opts.deals.map(async (d) => ({ title: d.title, doc: await load(d.pdf, `The IM for ${d.title}`) })))

  /** The uploaded design's pages if there is one, else the template's page. */
  async function fixed(slot: keyof BookDesigns, what: string, firstOnly: boolean): Promise<PDFPage[]> {
    const bytes = opts.designs[slot]
    if (!bytes) return append(out, template, [TEMPLATE[slot]])
    const src = await load(bytes, what)
    return append(out, src, firstOnly ? [0] : src.getPageIndices())
  }

  // ── 1. Cover, with today's date ───────────────────────────────────────────
  const [cover] = await fixed('cover', 'The cover design', true)
  const cd = STAMP.coverDate
  cover.drawText(bookDate(opts.date), { x: cd.x, y: cd.yFromBottom, size: cd.size, font: serif, color: COVER_INK })
  const conf = STAMP.confidential
  if (opts.confidential) spaced(cover, 'CONFIDENTIAL', conf.coverX, conf.coverYFromBottom, inter, conf.coverSize, conf.coverTracking, COVER_LABEL)

  // ── 2. About Us (numbered in its own design) ──────────────────────────────
  const aboutPages = new Set(await fixed('about', 'The About Us design', false))

  // ── 3. Contents (as many pages as the list needs) ─────────────────────────
  const c = STAMP.contents
  const contentsPages: PDFPage[] = []
  for (let i = 0; i < Math.max(1, Math.ceil(deals.length / c.perPage)); i++) {
    contentsPages.push(...(await fixed('contents', 'The contents design', true)))
  }

  // ── 4. The IMs ────────────────────────────────────────────────────────────
  const starts: number[] = []
  const imPages = new Set<PDFPage>()
  for (const d of deals) {
    starts.push(out.getPageCount() + 1)  // 1-based page number of the IM's first page
    for (const p of await append(out, d.doc)) imPages.add(p)
  }

  // ── 5. Back page ──────────────────────────────────────────────────────────
  const backFrom = out.getPageCount()  // 0-based index of the back page's first page
  await fixed('back', 'The back page design', false)

  // Contents entries, now that every start page is known: "Title   7", centred as one line.
  contentsPages.forEach((page, pi) => {
    const { width, height } = page.getSize()
    deals.slice(pi * c.perPage, (pi + 1) * c.perPage).forEach((d, i) => {
      const y = height - c.firstBaselineFromTop - i * c.lineGap
      const num = String(starts[pi * c.perPage + i])
      const gap = 14
      const numW = inter.widthOfTextAtSize(num, c.size)
      const title = fitText(drawable(d.title, inter), inter, c.size, c.maxWidth - numW - gap)
      const titleW = inter.widthOfTextAtSize(title, c.size)
      const x = (width - (titleW + gap + numW)) / 2
      page.drawText(title, { x, y, size: c.size, font: inter, color: INK })
      page.drawText(num, { x: x + titleW + gap, y, size: c.size, font: inter, color: MUTED })
    })
  })

  // Page marks on everything between the cover and the back page.
  const pm = STAMP.pageMark
  out.getPages().forEach((page, i) => {
    if (i === 0 || i >= backFrom) return
    const mark = [opts.confidential ? 'Confidential' : '', aboutPages.has(page) ? '' : String(i + 1)].filter(Boolean).join(' · ')
    if (!mark) return
    const y = imPages.has(page) ? page.getSize().height - pm.headYFromTop : pm.footYFromBottom
    centred(page, mark, y, inter, pm.size, MUTED)
  })

  return out.save()
}
