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
  ScheduleResponse,
  TopCategory,
  TopProduct,
} from '@/types'

import type { Period } from './period'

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

export function useFinance(p: Period) {
  return useQuery({
    queryKey: ['analytics', 'finance', p.from, p.to],
    queryFn: ({ signal }) => api.get<FinanceResponse>('/analytics/finance', { ...range(p), compare: 'prev' }, signal),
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

export function useRevenuePlan(month: string) {
  return useQuery({
    queryKey: ['analytics', 'plan', month],
    queryFn: ({ signal }) => api.get<RevenuePlan>('/analytics/plan', { month }, signal),
  })
}

export function useMonthToDate(from: string, to: string) {
  return useQuery({
    queryKey: ['analytics', 'revenue', from, to, 'day'],
    queryFn: ({ signal }) => api.get<RevenuePoint[]>('/analytics/revenue/daily', { from, to, group: 'day' }, signal),
  })
}

export function useTopCategories(p: Period, metric: 'revenue' | 'qty') {
  return useQuery({
    queryKey: ['analytics', 'categories-top', p.from, p.to, metric],
    queryFn: ({ signal }) => api.get<TopCategory[]>('/analytics/categories/top', { ...range(p), metric, limit: 5 }, signal),
    placeholderData: keepPreviousData,
  })
}

export function useCategoryProducts(p: Period, categoryId: string | null) {
  return useQuery({
    queryKey: ['analytics', 'category-products', categoryId, p.from, p.to],
    queryFn: ({ signal }) =>
      api.get<TopProduct[]>(`/analytics/categories/${categoryId}/products/top`, { ...range(p), limit: 5 }, signal),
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

export function useSchedule(date: string, scope: 'day' | 'week') {
  return useQuery({
    queryKey: ['production', 'schedule', date, scope],
    queryFn: ({ signal }) => api.get<ScheduleResponse>('/production/schedule', { date, scope }, signal),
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
