import { format } from 'date-fns'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { useCurrentUser } from '@/features/auth/authStore'
import { api } from '@/lib/api'
import type {
  AttentionItem,
  ChannelStat,
  DashboardLayout,
  FinanceResponse,
  ReadyOrder,
  RevenuePlan,
  RevenuePoint,
  TopCategory,
  TopProduct,
} from '@/types'

import { type Period, prevRange } from './period'

function useUserKey() {
  const u = useCurrentUser()
  return `${u.id}:${u.role.role}`
}

export function useDashboardLayout() {
  const key = useUserKey()
  return useQuery({
    queryKey: ['dashboard-layout', key],
    queryFn: ({ signal }) => api.get<DashboardLayout>('/users/me/dashboard', undefined, signal),
  })
}

export function useSaveDashboardLayout() {
  const key = useUserKey()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (layout: DashboardLayout) => api.put<DashboardLayout>('/users/me/dashboard', layout),
    onSuccess: (data) => qc.setQueryData(['dashboard-layout', key], data),
  })
}

export function useResetDashboardLayout() {
  return useMutation({ mutationFn: () => api.delete<DashboardLayout>('/users/me/dashboard') })
}

const range = (p: Period) => ({ from: p.from, to: p.to })
type Dates = { from: Date; to: Date }
const against = (d: Dates) => ({ compare_from: format(d.from, 'yyyy-MM-dd'), compare_to: format(d.to, 'yyyy-MM-dd') })

export function useFinance(p: Period, prev: Dates = prevRange(p)) {
  return useQuery({
    queryKey: ['analytics', 'finance', p.from, p.to, against(prev)],
    queryFn: ({ signal }) => api.get<FinanceResponse>('/analytics/finance', { ...range(p), ...against(prev) }, signal),
    placeholderData: keepPreviousData,
  })
}

export function useRevenueDaily(p: Period, group: 'hour' | 'day' | 'month') {
  return useQuery({
    queryKey: ['analytics', 'revenue', p.from, p.to, group],
    queryFn: ({ signal }) => api.get<RevenuePoint[]>('/analytics/revenue/daily', { ...range(p), group }, signal),
    placeholderData: keepPreviousData,
  })
}

export function useRevenuePlan(month: string, enabled = true) {
  return useQuery({
    queryKey: ['analytics', 'plan', month],
    queryFn: ({ signal }) => api.get<RevenuePlan>('/analytics/plan', { month }, signal),
    enabled,
  })
}

export function useSavePlan() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (b: Pick<RevenuePlan, 'month' | 'amount' | 'distribution'>) => api.put<RevenuePlan>('/analytics/plan', b),
    // the bars carry their plan
    onSuccess: () => qc.invalidateQueries({ queryKey: ['analytics'] }),
  })
}

export function useMonthToDate(from: string, to: string) {
  return useQuery({
    queryKey: ['analytics', 'revenue', from, to, 'day'],
    queryFn: ({ signal }) => api.get<RevenuePoint[]>('/analytics/revenue/daily', { from, to, group: 'day' }, signal),
  })
}

export function useTopCategories(p: Period, metric: 'revenue' | 'orders') {
  return useQuery({
    queryKey: ['analytics', 'categories-top', p.from, p.to, metric],
    queryFn: ({ signal }) => api.get<TopCategory[]>('/analytics/categories/top', { ...range(p), metric, limit: 5 }, signal),
    placeholderData: keepPreviousData,
  })
}

export function useCategoryProducts(p: Period, categoryId: string | null, metric: CategoryMetric = 'revenue', limit = 5) {
  return useQuery({
    queryKey: ['analytics', 'category-products', categoryId, p.from, p.to, metric, limit],
    queryFn: ({ signal }) =>
      api.get<TopProduct[]>(`/analytics/categories/${categoryId}/products/top`, { ...range(p), metric, limit }, signal),
    enabled: Boolean(categoryId),
  })
}

export function useChannels(p: Period) {
  return useQuery({
    queryKey: ['analytics', 'channels', p.from, p.to],
    queryFn: ({ signal }) => api.get<ChannelStat[]>('/analytics/channels', range(p), signal),
    placeholderData: keepPreviousData,
  })
}

export function useAttention() {
  return useQuery({
    queryKey: ['dashboard', 'attention'],
    queryFn: ({ signal }) => api.get<{ total: number; items: AttentionItem[] }>('/dashboard/attention', undefined, signal),
  })
}

export function useReadyOrders() {
  return useQuery({
    queryKey: ['orders', 'ready-for-pickup'],
    queryFn: ({ signal }) => api.get<{ total: number; items: ReadyOrder[] }>('/orders/ready-for-pickup', undefined, signal),
  })
}

export interface FinanceMonths {
  months: Array<{ month: string; by_company: Array<{ company_id: string; name: string; revenue: number }> }>
  unpaid: Record<string, number>
}

/** revenue by months of the year of the period, debts at its end */
export function useFinanceMonths(p: Period) {
  return useQuery({
    queryKey: ['analytics', 'finance', 'monthly', p.to],
    queryFn: ({ signal }) => api.get<FinanceMonths>('/analytics/finance/monthly', { year: p.to.slice(0, 4), to: p.to }, signal),
    placeholderData: keepPreviousData,
  })
}

export type CategoryMetric = 'revenue' | 'qty' | 'orders'

/** all the categories; the tenth row is «Інше» */
export function useCategories(p: Period, metric: CategoryMetric) {
  return useQuery({
    queryKey: ['analytics', 'categories', 'all', p.from, p.to, metric],
    queryFn: ({ signal }) => api.get<TopCategory[]>('/analytics/categories/top', { ...range(p), metric, limit: 10, rest: true }, signal),
    placeholderData: keepPreviousData,
  })
}

export interface ChannelWeeks {
  weeks: Array<{ week: string } & Partial<Record<ChannelStat['channel'], number>>>
  extra: Partial<Record<ChannelStat['channel'], { new_clients: number; conversion: number | null; delta: number | null }>>
}

export function useChannelWeeks(p: Period) {
  return useQuery({
    queryKey: ['analytics', 'channels', 'weekly', p.from, p.to, p.preset],
    queryFn: ({ signal }) => api.get<ChannelWeeks>('/analytics/channels/weekly', { ...range(p), ...against(prevRange(p)) }, signal),
    placeholderData: keepPreviousData,
  })
}
