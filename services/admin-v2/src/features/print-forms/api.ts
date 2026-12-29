import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'

import { usePrintSettings } from '@/features/settings/api'
import type { FormKey } from '@/features/settings/types'
import { api } from '@/lib/api'

import { COPIES, type LabelSize } from './model'
import type { IssuedForm, OrderDocKind, OrderDocRow, PrintPack, PrintReceipts, PrintTarget, Reconciliation } from './types'

/** the window lives in the layout, so any menu may open it */
export const usePrintTarget = create<{ target: PrintTarget | null }>()(() => ({ target: null }))
export const openPrint = (target: PrintTarget) => usePrintTarget.setState({ target })
export const closePrint = () => usePrintTarget.setState({ target: null })

/** «Налаштування → Друк»: how many copies are offered first; null until it is known */
export function useCopies(): ((form: FormKey) => number) | null {
  const q = usePrintSettings()
  if (q.isPending) return null
  return (form) => q.data?.forms[form].copies ?? (form === 'marking100' ? 1 : COPIES[form])
}

/** what is the same from one print to another; kept on this computer */
export interface PrintMemory {
  labelSize: LabelSize
  car: string
  trailer: string
  driver: string
  license: string
}
export const usePrintMemory = create<PrintMemory>()(persist((): PrintMemory => ({ labelSize: 's', car: '', trailer: '', driver: '', license: '' }), { name: 'xprnt-print-forms', storage: createJSONStorage(() => localStorage) }))

export function usePrintPack(p: { refs?: string[]; merged?: string }) {
  const query = { refs: p.refs?.join(','), merged: p.merged }
  return useQuery({ queryKey: ['print-forms', 'documents', query], queryFn: () => api.get<PrintPack>('/print-forms/documents', query), gcTime: 0 })
}
export const usePrintReceipt = (id: string) => useQuery({ queryKey: ['print-forms', 'receipt', id], queryFn: () => api.get<PrintReceipts>(`/print-forms/receipts/${encodeURIComponent(id)}`), gcTime: 0, retry: false })

export interface ReconQuery {
  clientId: string
  /** null — the company the client works with */
  companyId: string | null
  from: string
  to: string
}
export const useReconciliation = (p: ReconQuery) =>
  useQuery({ queryKey: ['print-forms', 'reconciliation', p], queryFn: () => api.get<Reconciliation>('/print-forms/reconciliation', { ...p }), enabled: Boolean(p.from && p.to && p.from <= p.to), placeholderData: keepPreviousData, gcTime: 0 })

/** the invoice and the waybill of an order paid by bank transfer */
export const useOrderDocs = (number: string) => useQuery({ queryKey: ['orders', 'documents', number], queryFn: ({ signal }) => api.get<OrderDocRow[]>(`/orders/${encodeURIComponent(number)}/documents`, undefined, signal), staleTime: 0 })
export function useSendDoc(number: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (kind: OrderDocKind) => api.post<OrderDocRow[]>(`/orders/${encodeURIComponent(number)}/documents/${kind}/send`),
    onSuccess: () => Promise.all(['orders', 'outbox'].map((k) => qc.invalidateQueries({ queryKey: [k] }))),
  })
}

/** writes the printed forms into the history of their orders */
export function useIssue() {
  const qc = useQueryClient()
  return async (forms: Array<Omit<IssuedForm, 'at' | 'author'>>) => {
    await api.post('/print-forms/issued', forms)
    await Promise.all(['orders', 'super-orders', 'outbox'].map((k) => qc.invalidateQueries({ queryKey: [k] })))
  }
}
