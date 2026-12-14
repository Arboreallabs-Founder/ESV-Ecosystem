'use server'

import { cookies } from 'next/headers'
import { requireRole } from '@/lib/guards'
import { UserFacingError } from '@/lib/action-errors'
import { parseState, type ModelState } from '@/lib/finance/model'
import { EXPENSE_COOKIE, EXPENSE_PATH } from '@/lib/finance/session'

/*
 * ESV Expense (20261214000000): the cost and pricing model, founders and admins only, behind a module
 * password. The password is checked in the database, which returns a session token; the token lives
 * in an httpOnly cookie sent only to /admin/expense, and every read or save hands it back to the
 * database, which checks it again.
 */


async function lead() {
  return requireRole(['founder', 'admin'])
}

/** The database's own sentences come through; anything else is a generic failure. */
function fromDb(error: { message?: string; code?: string } | null, what: string): never {
  const msg = error?.message ?? ''
  if (['42501', '28000', '28P01', '22023', '40001'].includes(error?.code ?? '') && msg) throw new UserFacingError(msg)
  console.error(`[expense] ${what} failed:`, error?.code, msg)
  throw new UserFacingError(`Couldn't ${what}. Try again, and tell an admin if it keeps happening.`)
}

async function token(): Promise<string> {
  return (await cookies()).get(EXPENSE_COOKIE)?.value ?? ''
}

export async function unlockExpense(password: string): Promise<void> {
  const { supabase } = await lead()
  const { data, error } = await supabase.rpc('finance_unlock', { p_password: password })
  if (error) fromDb(error, 'unlock ESV Expense')
  if (typeof data !== 'string' || !data) throw new UserFacingError('That password is not right.')
  ;(await cookies()).set(EXPENSE_COOKIE, data, {
    path: EXPENSE_PATH, httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production', maxAge: 2 * 60 * 60,
  })
}

/** Sets the password the first time (current = null), or changes it. Changing it locks everyone out, so it unlocks again with the new one. */
export async function setExpensePassword(current: string | null, next: string): Promise<void> {
  const { supabase } = await lead()
  const { data, error } = await supabase.rpc('finance_set_password', { p_current: current, p_new: next })
  if (error) fromDb(error, 'set the password')
  if (data !== true) throw new UserFacingError('The current password is not right.')
  await unlockExpense(next)
}

export async function lockExpense(): Promise<void> {
  const { supabase } = await lead()
  await supabase.rpc('finance_lock', { p_token: await token() })
  ;(await cookies()).delete({ name: EXPENSE_COOKIE, path: EXPENSE_PATH })
}

/** Saves the whole model. base is the version it was loaded at; returns the new one. */
export async function saveExpenseState(state: ModelState, base: string | null): Promise<string> {
  const { supabase } = await lead()
  let checked: ModelState
  try { checked = parseState(state) } catch (e) { throw new UserFacingError((e as Error).message) }
  const { data, error } = await supabase.rpc('finance_save_state', { p_token: await token(), p_state: checked, p_base: base })
  if (error) fromDb(error, 'save ESV Expense')
  return data as string
}
