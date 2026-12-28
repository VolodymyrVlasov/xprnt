import { keepPreviousData, useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query'

import type { Tech } from '@/features/constructor/types'
import { journal } from '@/features/money/api'
import { api } from '@/lib/api'

import type { ImpositionPage, ImpositionParams, ImpositionRow, ImpositionSetup, ImpositionState, ImpositionTab, PreflightPage, PreflightProfile, PreflightRow, PreflightState, PreflightTab, SheetLayout } from './types'

export type PreflightCol = 'at' | 'order' | 'item' | 'profile' | 'issues' | 'state'
export interface PreflightFilters {
  q: string
  from: string | null
  to: string | null
  /** null — all */
  profiles: string[] | null
  results: PreflightState[] | null
}
export type ImpositionCol = 'deadline' | 'order' | 'item' | 'sheet' | 'per' | 'sheets' | 'fill' | 'state'
export interface ImpositionFilters {
  q: string
  from: string | null
  to: string | null
  sheets: string[] | null
  machines: string[] | null
  states: ImpositionState[] | null
}
export const usePreflightStore = journal<PreflightTab | 'profiles', PreflightFilters, PreflightCol>('xprnt-preflight', 'errors', () => ({ q: '', from: null, to: null, profiles: null, results: null }), [])
export const useImpositionStore = journal<ImpositionTab, ImpositionFilters, ImpositionCol>('xprnt-imposition', 'queue', () => ({ q: '', from: null, to: null, sheets: null, machines: null, states: null }), [])

const PREFLIGHT = 'preflight'
const IMPOSITION = 'imposition'
const enc = encodeURIComponent
const many = (v: string[] | null) => (v ? v.join(',') || 'none' : undefined)

export function usePreflightList(tab: PreflightTab, f: PreflightFilters) {
  const query = { tab, q: f.q || undefined, from: f.from ?? undefined, to: f.to ?? undefined, profiles: many(f.profiles), results: many(f.results) }
  return useInfiniteQuery({
    queryKey: [PREFLIGHT, 'list', query],
    queryFn: ({ signal, pageParam }) => api.get<PreflightPage>('/preflight', { ...query, limit: 50, cursor: pageParam }, signal),
    initialPageParam: '0',
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    placeholderData: keepPreviousData,
  })
}
export function useImpositionList(tab: ImpositionTab, f: ImpositionFilters) {
  const query = { tab, q: f.q || undefined, from: f.from ?? undefined, to: f.to ?? undefined, sheets: many(f.sheets), machines: many(f.machines), states: many(f.states) }
  return useInfiniteQuery({
    queryKey: [IMPOSITION, 'list', query],
    queryFn: ({ signal, pageParam }) => api.get<ImpositionPage>('/imposition', { ...query, limit: 50, cursor: pageParam }, signal),
    initialPageParam: '0',
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    placeholderData: keepPreviousData,
  })
}
export const useProfiles = (enabled: boolean) => useQuery({ queryKey: [PREFLIGHT, 'profiles'], queryFn: ({ signal }) => api.get<PreflightProfile[]>('/preflight/profiles', undefined, signal), enabled })
export const useSetup = (id: string) => useQuery({ queryKey: [IMPOSITION, 'setup', id], queryFn: ({ signal }) => api.get<ImpositionSetup>(`/imposition/${enc(id)}/setup`, undefined, signal), staleTime: 0, gcTime: 0 })
/** the sheet with these parameters as the module would lay it out; null — the item does not fit */
export const usePreview = (id: string, params: ImpositionParams | null) =>
  useQuery({ queryKey: [IMPOSITION, 'preview', id, params], queryFn: ({ signal }) => api.post<{ layout: SheetLayout | null }>(`/imposition/${enc(id)}/preview`, params, signal), enabled: params !== null, placeholderData: keepPreviousData })

/** a check decides whether the line is laid out and whether its order may be printed: all of them are read again */
export function usePrepressWrites() {
  const qc = useQueryClient()
  const done = async <T,>(p: Promise<T>) => {
    const r = await p
    await Promise.all([PREFLIGHT, IMPOSITION, 'orders', 'nav-counters'].map((key) => qc.invalidateQueries({ queryKey: [key] })))
    return r
  }
  return {
    check: (id: string) => done(api.post<PreflightRow>(`/preflight/${enc(id)}/check`)),
    approve: (id: string, reason: string) => done(api.post<PreflightRow>(`/preflight/${enc(id)}/approve`, { reason })),
    /** the mock takes only the name of the file */
    replace: (id: string, file: File) => done(api.post<PreflightRow>(`/preflight/${enc(id)}/file`, { name: file.name })),
    saveBase: (tech: Tech) => done(api.put<Tech>('/preflight/profiles/base', tech)),
    run: (id: string) => done(api.post<ImpositionRow>(`/imposition/${enc(id)}/run`)),
    setParams: (id: string, p: ImpositionParams) => done(api.put<ImpositionRow>(`/imposition/${enc(id)}/params`, p)),
  }
}
