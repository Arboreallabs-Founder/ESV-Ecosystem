// Renders one HR letter template with sample data to a local PDF, through the real letterhead, so
// wording changes can be checked against the approved copy without issuing anything.
//   npx tsx scripts/preview-letter.tsx appointment_letter out.pdf
import { renderToFile } from '@react-pdf/renderer'
import { Letterhead } from '../src/lib/documents/letterhead'
import { TEMPLATES, missingRequirements, type DocContext } from '../src/lib/documents/templates'
import { formatLetterDate } from '../src/lib/documents/engine'
import type { EmployeeProfile, EmployeeCompensation } from '../src/lib/types'

const [code = 'appointment_letter', out = 'letter-preview.pdf'] = process.argv.slice(2)
const tpl = TEMPLATES[code]
if (!tpl) throw new Error(`No template "${code}"`)

const profile = {
  date_of_joining: '2026-12-15', work_location: 'Mumbai', probation_end_date: '2027-06-14',
  notice_period_days: 30, confirmation_date: null, employee_code: 'ESV-014',
} as unknown as EmployeeProfile
const compensation = { annual_ctc: 1200000, effective_from: '2026-12-15' } as unknown as EmployeeCompensation

const ctx: DocContext = {
  name: 'Sample Employee', legalName: 'Sample Employee Name', designation: 'Associate',
  profile, compensation, extras: { reporting_to: 'Sample Manager, Vice President' }, issueDate: formatLetterDate(),
}

const missing = missingRequirements(code, profile, compensation)
if (missing.length) console.warn('would be blocked, missing:', missing.join(', '))

renderToFile(
  <Letterhead
    humanId="ESV/2026/APT/0001 (PREVIEW)" issueDate={formatLetterDate()} title={tpl.title}
    signatureMode="system" signatoryName="Signatory Name" signatoryDesignation="Signatory Designation"
    verifyUrl="https://ecosystem.earlyseedventures.com/verify/preview"
  >
    {tpl.body(ctx)}
  </Letterhead>,
  out,
).then(() => console.log('wrote', out))
