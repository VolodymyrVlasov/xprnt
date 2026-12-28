import { useMemo, useState } from 'react'
import { toast } from 'sonner'

import { showError } from '@/features/merged/showError'
import { useSelection } from '@/features/orders/useSelection'
import { formatMoney } from '@/lib/format'

import { offerPrint } from './print'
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

/** an issued or failed receipt; for cash a paper one is offered instead of the toast */
export function receiptDone(r: Pick<Receipt, 'id' | 'kind' | 'state' | 'method' | 'number' | 'amount' | 'error'>, change = 0) {
  const back = r.kind === 'return'
  if (r.state === 'error') toast.error(back ? 'Гроші повернено, чек не фіскалізовано' : 'Чек не фіскалізовано', { description: r.error?.text })
  else if (r.method === 'cash') offerPrint(r, change)
  else toast.success(back ? `Повернено ${formatMoney(r.amount)}` : 'Чек фіскалізовано', { description: `ФН ${r.number}` })
}
