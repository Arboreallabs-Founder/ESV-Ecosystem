import { Document, Page, Text, View, Image, Link, StyleSheet, Font } from '@react-pdf/renderer'
import type { SignatureMode } from '@/lib/types'
import { ESV_WORDMARK_DATA_URI } from './wordmark'
import { ORG } from './org'
import { LETTER_SERIF_REGULAR, LETTER_SERIF_BOLD, LETTER_SERIF_ITALIC } from './letter-font'

/* The ESV letterhead, as a react-pdf component.

   Values are transcribed from ESV Letterhead-Updated.docx and are the registered entity's, so
   they are constants rather than configuration — getting them from a database would invite them
   being wrong on a legal document.

   Typeface: the .docx is set in Book Antiqua, a licensed Monotype face. Embedding it into PDFs
   distributed to banks and consulates is a licensing question nobody has answered, so this uses
   an openly licensed Times equivalent, embedded — see letter-font.ts. Not the PDF base Times-Roman,
   which has no ₹ and prints every amount wrongly. */

export const LETTER_FONT = 'ESV Letter Serif'

Font.register({
  family: LETTER_FONT,
  fonts: [
    { src: LETTER_SERIF_REGULAR },
    { src: LETTER_SERIF_BOLD, fontWeight: 'bold' },
    { src: LETTER_SERIF_ITALIC, fontStyle: 'italic' },
  ],
})

// No hyphenation. react-pdf splits words to fill justified lines ("De-cember"), which reads as a
// typo on a legal letter and isn't in any approved copy. Whole words only.
Font.registerHyphenationCallback((word) => [word])

export { ORG }

// Layout follows ESV Letterhead-Updated.docx (as Word renders it, 2026-12-08): a full-width crema
// band across the top with the wordmark centred in it, and a centred four-line footer in black
// with the email and website as blue links. Measurements are the .docx's, in points.
const COLOR = {
  ink: '#2C2C3A',
  muted: '#A39B95',
  /** The header band, sampled from the .docx as Word renders it. */
  band: '#FAECE1',
  footer: '#000000',
  link: '#0563C1',
}
const BAND_HEIGHT = 98   // 1247775 EMU
const LOGO_WIDTH = 136   // 1730375 EMU; the image's own aspect gives ~71pt tall
const LOGO_TOP = 14

const styles = StyleSheet.create({
  page: {
    paddingTop: BAND_HEIGHT + 22,
    paddingBottom: 100, // room for the fixed footer
    paddingHorizontal: 56,
    fontFamily: LETTER_FONT,
    fontSize: 10.5,
    lineHeight: 1.55,
    color: COLOR.ink,
  },
  band: {
    position: 'absolute', top: 0, left: 0, right: 0, height: BAND_HEIGHT,
    backgroundColor: COLOR.band, alignItems: 'center',
  },
  wordmark: { width: LOGO_WIDTH, marginTop: LOGO_TOP },

  meta: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 20 },
  metaText: { fontSize: 9, color: COLOR.muted },

  title: {
    fontWeight: 'bold',
    fontSize: 13,
    textAlign: 'center',
    marginBottom: 18,
    textTransform: 'uppercase',
    letterSpacing: 1.1,
  },

  body: { marginBottom: 14 },
  paragraph: { marginBottom: 10, textAlign: 'justify' },

  signBlock: { marginTop: 34 },
  signImage: { width: 132, height: 44, marginBottom: 4, objectFit: 'contain' },
  signLine: { width: 180, borderBottomWidth: 0.75, borderBottomColor: COLOR.ink, marginBottom: 4, marginTop: 34 },
  signName: { fontWeight: 'bold', fontSize: 10.5 },
  signRole: { fontSize: 9, color: COLOR.muted },
  signNote: { fontSize: 8, color: COLOR.muted, marginTop: 8, fontStyle: 'italic' },

  footer: {
    position: 'absolute',
    bottom: 20,
    left: 40,
    right: 40,
    textAlign: 'center',
    fontSize: 9,
    color: COLOR.footer,
    lineHeight: 1.25,
  },
  footerLink: { color: COLOR.link, textDecoration: 'underline' },
  // Not on the .docx: every issued letter carries its verification link, so it sits under the
  // letterhead's own footer, small and grey.
  verify: { fontSize: 7, color: COLOR.muted, marginTop: 4 },
})

export type LetterheadProps = {
  /** Printed top-left, e.g. ESV/2026/EVL/0042. */
  humanId: string
  /** Long-form issue date, already formatted. */
  issueDate: string
  title: string
  signatureMode: SignatureMode
  signatoryName: string
  signatoryDesignation: string
  /** Public verification URL, printed in the footer. */
  verifyUrl: string
  /** Data URI of the signature image; only used when signatureMode is 'visual'. */
  signatureImage?: string | null
  children: React.ReactNode
}

/** A paragraph of letter body text. Templates compose these. */
export function P({ children }: { children: React.ReactNode }) {
  return <Text style={styles.paragraph}>{children}</Text>
}

export function Letterhead({
  humanId, issueDate, title, signatureMode, signatoryName, signatoryDesignation,
  verifyUrl, signatureImage, children,
}: LetterheadProps) {
  return (
    <Document title={`${title} — ${humanId}`} author={ORG.legalName}>
      <Page size="A4" style={styles.page}>
        <View style={styles.band} fixed>
          {/* eslint-disable-next-line jsx-a11y/alt-text -- react-pdf's Image takes no alt */}
          <Image style={styles.wordmark} src={ESV_WORDMARK_DATA_URI} />
        </View>

        <View style={styles.meta}>
          <Text style={styles.metaText}>Ref: {humanId}</Text>
          <Text style={styles.metaText}>{issueDate}</Text>
        </View>

        <Text style={styles.title}>{title}</Text>

        <View style={styles.body}>{children}</View>

        <View style={styles.signBlock}>
          {/* A rendered signature image is a picture of a name, not a digital signature — the
              distinction is documented in docs/DOCUMENTS.md and stated on the page below. */}
          {signatureMode === 'visual' && signatureImage && (
            // eslint-disable-next-line jsx-a11y/alt-text
            <Image style={styles.signImage} src={signatureImage} />
          )}
          {signatureMode === 'physical' && <View style={styles.signLine} />}

          <Text style={styles.signName}>{signatoryName}</Text>
          <Text style={styles.signRole}>{signatoryDesignation}</Text>
          <Text style={styles.signRole}>{ORG.legalName}</Text>

          {signatureMode === 'system' && (
            <Text style={styles.signNote}>
              This is a system-generated document and does not require a signature.
            </Text>
          )}
          {signatureMode === 'physical' && (
            <Text style={styles.signNote}>
              This document is valid only when signed above by an authorised signatory.
            </Text>
          )}
        </View>

        <View style={styles.footer} fixed>
          <Text>{ORG.legalName}.</Text>
          <Text>{ORG.address}</Text>
          <Text>
            <Link src={`mailto:${ORG.email}`} style={styles.footerLink}>{ORG.email}</Link>
            {'  |  '}
            <Link src={`https://${ORG.website.replace(/^https?:\/\//, '')}`} style={styles.footerLink}>{ORG.website}</Link>
          </Text>
          <Text>T: {ORG.phone}  |  CIN No.: {ORG.cin}</Text>
          <Text style={styles.verify}>Verify this document at {verifyUrl}</Text>
        </View>
      </Page>
    </Document>
  )
}
