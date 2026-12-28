import { useMemo, useState } from 'react'
import { toast } from 'sonner'

import { showError } from '@/features/merged/showError'
import { useSelection } from '@/features/orders/useSelection'

import type { Receipt } from './types'

/** one key per opened form (see PaymentForm.key) */
export const useFormKey = () => useState(() => crypto.randomUUID())[0]

/** request → toast → close; the form stays open with the reason of a refusal */
export const attempt = (failed: string) => async <T,>(p: Promise<T>, done: (r: T) => void) => {
  try {
    done(await p)
  } catch (e) {
    showError(failed)(e)
  }
}

/** one selected row of a journal */
export function useOne<R extends { id: string }>(rows: R[], scope: string) {
  const ids = useMemo(() => rows.map((r) => r.id), [rows])
  const sel = useSelection(ids, scope)
  return { row: rows.find((r) => r.id === sel.selected[0]) ?? null, select: sel.selectOnly }
}

/** toast of an issued or failed receipt */
export function receiptToast(r: Pick<Receipt, 'state' | 'number' | 'error'>) {
  if (r.state === 'done') toast.success(`Чек пробито: ФН ${r.number}`)
  else toast.error('Чек не пробито', { description: r.error?.text })
}
