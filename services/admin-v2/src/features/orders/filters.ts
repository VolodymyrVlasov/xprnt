import { format, startOfMonth, startOfWeek, startOfYear } from 'date-fns'
import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'

import { now } from '@/lib/clock'
import { ORDER_STATUS_LABEL } from '@/lib/status'
import type { OrderStatus, OrderTabKey, ParticipantHit, SalesChannel } from '@/types'

export type PeriodPreset = 'today' | 'week' | 'month' | 'year' | null
export type PaymentFilter = 'all' | 'paid' | 'unpaid' | 'refunded'
export type JournalSort = 'created_desc' | 'created_asc' | 'deadline_asc' | 'deadline_desc'

export interface Participant {
  id: string
  role: ParticipantHit['role']
  name: string
}

export interface JournalFilters {
  preset: PeriodPreset
  /** yyyy-MM-dd, null = no bound */
  from: string | null
  to: string | null
  statuses: OrderStatus[]
  participants: Participant[]
  noExecutor: boolean
  channels: SalesChannel[]
  payment: PaymentFilter
  /** «Філія»: accepts and hands over / makes; null — any */
  branch: string | null
  production: string | null
  /** opened from a report: orders with the first payment in these days (yyyy-MM-dd), of one own company */
  paid?: { from: string; to: string } | null
  seller?: { id: string; name: string } | null
}

const ymd = (d: Date) => format(d, 'yyyy-MM-dd')

/** Сьогодні / Тиждень (з понеділка) / Місяць (з 1-го) / Рік (з 1 січня) — усі до сьогодні включно. */
export function presetRange(p: Exclude<PeriodPreset, null>) {
  const n = now()
  const from = p === 'today' ? n : p === 'week' ? startOfWeek(n, { weekStartsOn: 1 }) : p === 'month' ? startOfMonth(n) : startOfYear(n)
  return { from: ymd(from), to: ymd(n) }
}

/** Active pipeline ticked by default (OPanel-2-status; confirmed by the product manager). */
export const DEFAULT_STATUSES: OrderStatus[] = ['calculation', 'remind', 'pending', 'paid', 'execution', 'printing', 'printed']

/** Default: current month (logic/05, «Період») + the 7 pipeline states. «Скинути» returns here. */
export function defaultFilters(): JournalFilters {
  return { preset: 'month', ...presetRange('month'), statuses: [...DEFAULT_STATUSES], participants: [], noExecutor: false, channels: [], payment: 'all', branch: null, production: null, paid: null, seller: null }
}

interface JournalState {
  filters: JournalFilters
  sort: JournalSort
  /** active journal tab (Orders-Tab-*): «Усі» by default */
  tab: OrderTabKey
  setFilters: (patch: Partial<JournalFilters>) => void
  resetFilters: (f?: JournalFilters) => void
  setSort: (s: JournalSort) => void
  setTab: (t: OrderTabKey) => void
}

export const useJournalStore = create<JournalState>()(
  persist(
    (set) => ({
      filters: defaultFilters(),
      sort: 'created_desc',
      tab: 'all',
      setFilters: (patch) => set((s) => ({ filters: { ...s.filters, ...patch } })),
      resetFilters: (f) => set({ filters: f ?? defaultFilters() }),
      setSort: (sort) => set({ sort }),
      setTab: (tab) => set({ tab }),
    }),
    { name: 'xprnt-orders-journal-v2', storage: createJSONStorage(() => sessionStorage) },
  ),
)

const OWNER = 'xprnt-orders-owner'
/** whose filters are kept in this tab of the browser: `user:role` */
export const journalOwner = () => sessionStorage.getItem(OWNER)
export const ownJournal = (key: string) => sessionStorage.setItem(OWNER, key)

/** «Замовлення» with exactly the orders a report has counted */
export function openReported(owner: string, f: Pick<JournalFilters, 'paid'> & Partial<JournalFilters>) {
  ownJournal(owner)
  const s = useJournalStore.getState()
  s.setTab('all')
  s.resetFilters({ ...defaultFilters(), preset: null, from: null, to: null, statuses: [], ...f })
}

/** Query params for GET /orders and /orders/facets */
export function filtersToQuery(f: JournalFilters) {
  return {
    from: f.from ?? undefined,
    to: f.to ?? undefined,
    status: f.statuses.length ? f.statuses.join(',') : undefined,
    participants: f.participants.length ? f.participants.map((p) => `${p.role}:${p.id}`).join(',') : undefined,
    no_executor: f.noExecutor || undefined,
    channel: f.channels.length ? f.channels.join(',') : undefined,
    payment: f.payment !== 'all' ? f.payment : undefined,
    branch: f.branch ?? undefined,
    production: f.production ?? undefined,
    paid_from: f.paid?.from,
    paid_to: f.paid?.to,
    seller: f.seller?.id,
  }
}

const dm = (s: string) => s.split('-').reverse().join('.')

export function periodLabel(f: JournalFilters, short = false): string {
  if (!f.from && !f.to) return 'За весь час'
  if (f.preset === 'today') return 'Сьогодні'
  const from = f.from ? dm(f.from) : '…'
  const to = f.to ? dm(f.to) : '…'
  if (short && f.from && f.to && f.from.slice(0, 7) === f.to.slice(0, 7)) return `${from.slice(0, 2)}–${to}`
  return `${from} – ${to}`
}

export const CHANNEL_LABEL: Record<SalesChannel, string> = {
  viber: 'Viber',
  telegram: 'Telegram',
  email: 'E-mail',
  site: 'Сайт',
  offline: 'Офлайн',
}

export const PAYMENT_FILTER_LABEL: Record<PaymentFilter, string> = {
  all: 'будь-яка оплата',
  paid: 'оплачено',
  unpaid: 'не оплачено',
  refunded: 'повернено',
}

const ROLE_SHORT: Record<Participant['role'], string> = { client: 'Клієнт', manager: 'Менеджер', exec: 'Виконавець' }
export const participantRole = (r: Participant['role']) => ROLE_SHORT[r]

export interface FilterChip {
  key: 'status' | 'period' | 'participants' | 'sale' | 'branch' | 'paid' | 'seller'
  label: string
  clear: Partial<JournalFilters>
}

/** Active filters as chips in the actions row («× прибирає один»). */
export function filterChips(f: JournalFilters): FilterChip[] {
  const chips: FilterChip[] = []
  if (f.statuses.length)
    chips.push({ key: 'status', label: f.statuses.length === 1 ? `Статус: ${ORDER_STATUS_LABEL[f.statuses[0]]}` : `Статус: ${f.statuses.length}`, clear: { statuses: [] } })
  if (f.from || f.to) chips.push({ key: 'period', label: `Період: ${periodLabel(f, true)}`, clear: { from: null, to: null, preset: null } })
  const people = f.participants.length + (f.noExecutor ? 1 : 0)
  if (people) chips.push({ key: 'participants', label: `Учасники: ${people}`, clear: { participants: [], noExecutor: false } })
  if (f.channels.length || f.payment !== 'all') chips.push({ key: 'sale', label: `Продаж: ${saleSummary(f)}`, clear: { channels: [], payment: 'all' } })
  if (f.branch || f.production) chips.push({ key: 'branch', label: 'Філія', clear: { branch: null, production: null } })
  if (f.paid) chips.push({ key: 'paid', label: `Оплачено: ${f.paid.from === f.paid.to ? dm(f.paid.from) : `${dm(f.paid.from)} – ${dm(f.paid.to)}`}`, clear: { paid: null } })
  if (f.seller) chips.push({ key: 'seller', label: `Компанія: ${f.seller.name}`, clear: { seller: null } })
  return chips
}

export function saleSummary(f: JournalFilters): string {
  const ch = f.channels.length ? f.channels.map((c) => CHANNEL_LABEL[c]).join(', ') : 'Усі канали'
  return `${ch} · ${PAYMENT_FILTER_LABEL[f.payment]}`
}

export function branchSummary(f: JournalFilters, nameOf: (id: string) => string): string {
  return [f.branch && `приймає ${nameOf(f.branch)}`, f.production && `виготовляє ${nameOf(f.production)}`].filter(Boolean).join(' · ') || 'Усі'
}

export function participantsSummary(f: JournalFilters): string {
  const names = [...f.participants.map((p) => p.name), ...(f.noExecutor ? ['Без виконавця'] : [])]
  if (!names.length) return 'Усі'
  return names.length <= 2 ? names.join(', ') : `${names.slice(0, 2).join(', ')} +${names.length - 2}`
}

/** Status groups of «Нова вкладка» (Orders-Tab-Add) and of the status section. */
export const STATUS_GROUPS: Array<{ title: string; statuses: OrderStatus[] }> = [
  { title: 'Розрахунок', statuses: ['calculation', 'remind'] },
  { title: 'Оплата', statuses: ['pending', 'paid'] },
  { title: 'Виробництво', statuses: ['execution', 'printing', 'printed', 'postprint', 'done'] },
  { title: 'Логістика', statuses: ['waiting_delivery', 'shipped'] },
  { title: 'Фінал', statuses: ['successful', 'canceled', 'returned'] },
]
