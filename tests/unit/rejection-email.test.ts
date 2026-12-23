import { describe, expect, it } from 'vitest'
import { REJECTION_EMAIL_DEFAULT, fillRejectionEmail, gmailDraftUrl } from '@/lib/rejection-email'

describe('rejection email', () => {
  it('fills the default completely and never carries the internal reason', () => {
    const body = fillRejectionEmail(REJECTION_EMAIL_DEFAULT.body, { name: 'Asha', company: 'Acme', sender: 'Ravi', organisation: 'ESV', reason: 'weak team' })
    expect(body).toContain('Hi Asha,')
    expect(body).not.toMatch(/[{}]|weak team|—/)
  })
  it('falls back when a value is missing and leaves unknown braces alone', () => {
    expect(fillRejectionEmail('Hi {name}, {company} {other}', { name: ' ' })).toBe('Hi there, your company {other}')
  })
  it('does not treat a $ in a name as a pattern', () => {
    expect(fillRejectionEmail('{company}', { company: 'A$&B' })).toBe('A$&B')
  })
  it('survives awkward characters in the link', () => {
    const url = new URL(gmailDraftUrl({ to: 'a+b@x.com', subject: 'R&D?', body: 'one\n\n100% & more', from: 'me@esv.com' }))
    expect(url.searchParams.get('to')).toBe('a+b@x.com')
    expect(url.searchParams.get('su')).toBe('R&D?')
    expect(url.searchParams.get('body')).toBe('one\n\n100% & more')
    expect(url.searchParams.get('authuser')).toBe('me@esv.com')
  })
})
