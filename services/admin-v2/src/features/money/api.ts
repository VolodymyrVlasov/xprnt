import { keepPreviousData, useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query'
import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'

import { api } from '@/lib/api'
import type { CursorPage } from '@/types'

import type { BankAccount, BankLink, BankOperation, CompanyShift, MoneyRules, MoneySettings, NewConnection, OperationRow, OperationState, OperationView, OrderMoney, OrderReturn, Payment, PayWay, Receipt, ReceiptPage, ReceiptRow, ReceiptState, ReceiptView, ServiceId, ShiftView, Target, Till } from './types'

// ---------------------------------------------------------------- journal state (session)

export type ReceiptCol = 'number' | 'company' | 'branch' | 'order' | 'method' | 'amount' | 'state' | 'sent' | 'comment'
export interface ReceiptFilters {
  q: string
  from: string | null
  to: string | null
  /** null — all */
  companies: string[] | null
  methods: Array<PayWay | 'service'> | null
  states: ReceiptState[] | null
  by: Array<'system' | 'manual'> | null
}
export type BankTab = 'new' | 'in' | 'out' | 'all'
export type BankCol = 'at' | 'company' | 'party' | 'amount' | 'order' | 'state' | 'document' | 'code'
export interface BankFilters {
  q: string
  from: string | null
  to: string | null
  /** «company:bank» */
  accounts: string[] | null
  states: OperationState[] | null
  by: Array<'system' | 'manual'> | null
  min: string
  max: string
}

interface Journal<T, F, C> {
  tab: T
  filters: F
  hidden: C[]
  setTab: (t: T) => void
  setFilters: (p: Partial<F>) => void
  reset: () => void
  toggleCol: (c: C) => void
}
export function journal<T, F extends object, C>(name: string, tab: T, filters: () => F, hidden: C[]) {
  return create<Journal<T, F, C>>()(
    persist(
      (set) => ({
        tab,
        filters: filters(),
        hidden,
        setTab: (t) => set({ tab: t }),
        setFilters: (p) => set((s) => ({ filters: { ...s.filters, ...p } })),
        reset: () => set({ filters: filters() }),
        toggleCol: (c) => set((s) => ({ hidden: s.hidden.includes(c) ? s.hidden.filter((x) => x !== c) : [...s.hidden, c] })),
      }),
      { name, storage: createJSONStorage(() => sessionStorage) },
    ),
  )
}
export const useCashStore = journal<'all' | 'errors', ReceiptFilters, ReceiptCol>('xprnt-cash', 'all', () => ({ q: '', from: null, to: null, companies: null, methods: null, states: null, by: null }), ['sent', 'comment'])
export const useBankStore = journal<BankTab, BankFilters, BankCol>('xprnt-bank', 'new', () => ({ q: '', from: null, to: null, accounts: null, states: null, by: null, min: '', max: '' }), ['document', 'code'])

// ---------------------------------------------------------------- queries

const FISCAL = 'fiscal'
const BANK = 'bank'
const enc = encodeURIComponent
/** the branch matters only for a cash register */
const servicePath = (t: Till, s: ServiceId, end = '') => `/payment-settings/${enc(t.companyId)}/${s}${end}${s === 'prro' ? `?branchId=${enc(t.branchId)}` : ''}`
const many = (v: string[] | null) => (v ? v.join(',') || 'none' : undefined)

function useJournal<P extends CursorPage<unknown>>(path: string, key: string, query: Record<string, string | undefined>) {
  return useInfiniteQuery({
    queryKey: [key, 'list', query],
    queryFn: ({ signal, pageParam }) => api.get<P>(path, { ...query, limit: 50, cursor: pageParam }, signal),
    initialPageParam: '0',
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    placeholderData: keepPreviousData,
  })
}
export const useReceipts = (tab: 'all' | 'errors', f: ReceiptFilters) =>
  useJournal<ReceiptPage>('/fiscal/receipts', FISCAL, { tab, q: f.q || undefined, from: f.from ?? undefined, to: f.to ?? undefined, companies: many(f.companies), methods: many(f.methods), states: many(f.states), by: many(f.by) })
export const useOperations = (tab: BankTab, f: BankFilters, min: number | null, max: number | null) =>
  useJournal<CursorPage<OperationRow>>('/bank/operations', BANK, { tab, q: f.q || undefined, from: f.from ?? undefined, to: f.to ?? undefined, accounts: many(f.accounts), states: many(f.states), by: many(f.by), min: min === null ? undefined : String(min), max: max === null ? undefined : String(max) })

export const useFailedCount = () => useQuery({ queryKey: [FISCAL, 'failed'], queryFn: ({ signal }) => api.get<{ count: number }>('/fiscal/receipts/errors/count', undefined, signal) }).data?.count
export const useNewCount = () => useQuery({ queryKey: [BANK, 'new'], queryFn: ({ signal }) => api.get<{ count: number }>('/bank/operations/new/count', undefined, signal) }).data?.count

export const useReceipt = (id: string) => useQuery({ queryKey: [FISCAL, 'doc', id], queryFn: ({ signal }) => api.get<ReceiptView>(`/fiscal/receipts/${enc(id)}`, undefined, signal) })
export const useOperation = (id: string) => useQuery({ queryKey: [BANK, 'doc', id], queryFn: ({ signal }) => api.get<OperationView>(`/bank/operations/${enc(id)}`, undefined, signal) })
export const useShifts = () => useQuery({ queryKey: [FISCAL, 'shifts'], queryFn: ({ signal }) => api.get<CompanyShift[]>('/fiscal/shifts', undefined, signal) })
export const useClosedShifts = () => useJournal<CursorPage<ShiftView>>('/fiscal/shifts/closed', `${FISCAL}-closed`, {})
export const useOrderMoney = (ref: string, enabled = true) => useQuery({ queryKey: ['orders', 'money', ref], queryFn: ({ signal }) => api.get<OrderMoney>(`/orders/${enc(ref)}/money`, undefined, signal), enabled })
/** what of the order may be returned */
export const useReturnable = (ref: string) => useQuery({ queryKey: ['orders', 'returnable', ref], queryFn: ({ signal }) => api.get<OrderReturn>(`/orders/${enc(ref)}/returnable`, undefined, signal), staleTime: 0 })
/** paid orders for «Фіскалізувати чек» */
export const useReceiptOrders = (q: string, enabled: boolean) =>
  useQuery({ queryKey: [FISCAL, 'orders', q], queryFn: ({ signal }) => api.get<OrderMoney[]>('/fiscal/orders', { q: q || undefined }, signal), enabled, placeholderData: keepPreviousData })
/** digits from the tax service; a receipt issued offline has letters and dashes */
const FISCAL_NUMBER = /^[\w-]{10,64}$/
export const useLookup = (orderId: string | undefined, number: string) =>
  useQuery({ queryKey: ['fiscal-lookup', orderId, number], queryFn: ({ signal }) => api.get<{ number: string; amount: number; register: string }>('/fiscal/lookup', { orderId, number }, signal), enabled: Boolean(orderId) && FISCAL_NUMBER.test(number), retry: false })
export const useTargets = (operationId: string | null, q: string) =>
  useQuery({ queryKey: [BANK, 'targets', operationId, q], queryFn: ({ signal }) => api.get<Target[]>('/bank/targets', { operationId: operationId ?? undefined, q: q || undefined }, signal), placeholderData: keepPreviousData })
export const useMoneySettings = (enabled = true) => useQuery({ queryKey: ['payment-settings'], queryFn: ({ signal }) => api.get<MoneySettings>('/payment-settings', undefined, signal), enabled })

/** connected accounts of the companies; the balance comes only to the admin */
export const useAccounts = () => useQuery({ queryKey: [BANK, 'accounts'], queryFn: ({ signal }) => api.get<BankAccount[]>('/bank/accounts', undefined, signal) })

// ---------------------------------------------------------------- writes

export interface PaymentForm {
  /** made when the dialog opens: a second click or a repeat after a lost answer changes nothing */
  key: string
  method: PayWay
  amount: number
  at?: string
  externalId?: string
  reason?: string
  receipt?: boolean
  send?: boolean
}
export interface PaymentResult {
  money: OrderMoney
  /** the service has confirmed the payment itself */
  found: boolean
  receipt: Receipt | null
}

/** a page of LiqPay or monopay for the client */
export interface PayLink {
  url: string
  method: PayWay
  amount: number
  until: string
}

/** Money changes orders, journals, super-orders and shifts at once: everything of them is read again. */
export function useMoneyWrites() {
  const qc = useQueryClient()
  const w = async <T>(p: Promise<T>): Promise<T> => {
    const r = await p
    await Promise.all([FISCAL, `${FISCAL}-closed`, BANK, 'orders', 'super-orders', 'own-companies'].map((k) => qc.invalidateQueries({ queryKey: [k] })).concat(qc.invalidateQueries({ queryKey: ['references', 'organizations'] })))
    return r
  }
  const settings = async (p: Promise<MoneySettings>) => {
    qc.setQueryData(['payment-settings'], await p)
    void qc.invalidateQueries({ queryKey: ['modules'] })
    void qc.invalidateQueries({ queryKey: [FISCAL] })
    void qc.invalidateQueries({ queryKey: [BANK] })
  }
  const receipt = (id: string) => `/fiscal/receipts/${enc(id)}`
  const operation = (id: string) => `/bank/operations/${enc(id)}`
  return {
    pay: (ref: string, b: PaymentForm) => w(api.post<PaymentResult>(`/orders/${enc(ref)}/payments`, b)),
    check: (ref: string) => w(api.post<{ payment: Payment | null; money: OrderMoney }>(`/orders/${enc(ref)}/payments/check`)),
    payLink: (ref: string, method: PayWay) => w(api.post<PayLink>(`/orders/${enc(ref)}/pay-link`, { method })),
    cancelPayment: (id: string, reason: string) => w(api.post<Payment>(`/payments/${enc(id)}/cancel`, { reason })),
    issue: (b: { key: string; orderId: string; method: PayWay; amount: number; reason: string; send: boolean }) => w(api.post<ReceiptView>('/fiscal/receipts', b)),
    recordOutside: (b: { key: string; orderId: string; number: string; at: string; reason: string }) => w(api.post<ReceiptView>('/fiscal/receipts/outside', b)),
    retry: (id: string) => w(api.post<ReceiptView>(`${receipt(id)}/retry`)),
    returnOrder: (ref: string, b: { key: string; items: Array<{ id: string; quantity: number; materials?: number }>; reason: string; comment: string }) => w(api.post<ReceiptRow[]>(`/orders/${enc(ref)}/return`, b)),
    sendReceipt: (id: string) => w(api.post<ReceiptView>(`${receipt(id)}/send`)),
    moveCash: (t: Till, b: { key: string; kind: 'cashIn' | 'cashOut'; amount: number; comment: string }) => w(api.post<ReceiptRow>(`/fiscal/shifts/${enc(t.companyId)}/${enc(t.branchId)}/cash`, b)),
    closeShift: (t: Till) => w(api.post<ShiftView>(`/fiscal/shifts/${enc(t.companyId)}/${enc(t.branchId)}/close`)),
    sync: () => w(api.post<{ added: number; allocated: number; confirmed: number }>('/bank/sync')),
    addIncome: (b: { key: string; companyId: string; service: 'privat' | 'mono'; targetId: string; amount: number; at: string; documentNo: string; party: string }) => w(api.post<OperationView>('/bank/operations', b)),
    allocate: (id: string, items: Array<{ id: string; amount: number }>) => w(api.post<OperationView>(`${operation(id)}/allocate`, { items })),
    unallocate: (id: string, reason: string) => w(api.post<OperationView>(`${operation(id)}/unallocate`, { reason })),
    refund: (id: string, b: Omit<BankOperation['refunds'][number], 'posting'>) => w(api.post<OperationView>(`${operation(id)}/refund`, b)),
    saveRules: (b: MoneyRules) => settings(api.put<MoneySettings>('/payment-settings', b)),
    connect: (t: Till, s: ServiceId, b: NewConnection) => settings(api.put<MoneySettings>(servicePath(t, s), b)),
    disconnect: (t: Till, s: ServiceId) => settings(api.delete<MoneySettings>(servicePath(t, s))),
    listAccounts: (t: Till, s: ServiceId, b: NewConnection) => api.post<{ accounts: Array<BankLink & { balance: number }> }>(servicePath(t, s, '/accounts'), b),
    checkConnection: (t: Till, s: ServiceId, b: NewConnection) => api.post<{ ok: boolean; text: string }>(servicePath(t, s, '/check'), b),
  }
}
