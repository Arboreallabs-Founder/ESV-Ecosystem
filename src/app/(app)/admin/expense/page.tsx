import type { Metadata } from 'next'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { getUser } from '@/lib/user'
import { createClient } from '@/lib/supabase/server'
import { parseState, type ModelState } from '@/lib/finance/model'
import { EXPENSE_COOKIE } from '@/lib/finance/session'
import ExpenseLock from './_components/ExpenseLock'
import ExpenseApp from './_components/ExpenseApp'

export const metadata: Metadata = { title: 'ESV Expense' }

/*
 * ESV Expense (20261214000000): founders and admins, then the module password. Nothing of the model
 * is read until the database has accepted this person's session token.
 */
export default async function ExpensePage() {
  const user = await getUser()
  if (!user || !['founder', 'admin'].includes(user.role ?? '')) redirect('/dashboard')

  const supabase = await createClient()
  const { data: status, error: statusErr } = await supabase.rpc('finance_status')
  if (statusErr) {
    return <ExpenseLock mode="unavailable" />
  }
  if (!(status as { password_set?: boolean } | null)?.password_set) return <ExpenseLock mode="set" />

  const token = (await cookies()).get(EXPENSE_COOKIE)?.value
  if (!token) return <ExpenseLock mode="enter" />
  const { data, error } = await supabase.rpc('finance_get_state', { p_token: token })
  if (error || !data) return <ExpenseLock mode="enter" />

  const row = data as { state: unknown; updated_at: string | null; updated_by: string | null }
  let state: ModelState | null = null
  let problem: string | null = null
  if (row.state) {
    try { state = parseState(row.state) } catch (e) { problem = (e as Error).message }
  }
  return <ExpenseApp initial={state} problem={problem} version={row.updated_at} updatedBy={row.updated_by} />
}
