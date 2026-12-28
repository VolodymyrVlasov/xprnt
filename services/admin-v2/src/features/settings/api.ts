import { useQuery, useQueryClient } from '@tanstack/react-query'

import { useRole } from '@/features/auth/authStore'
import { api } from '@/lib/api'

import type { Dictionaries, DictionaryKey, DiscountSettings, ExchangeRates, MessageSettings, PrintSettings, RateRule, Rates, RatesPreview } from './types'

const setting = <T,>(path: string) => ({ queryKey: [path], queryFn: ({ signal }: { signal: AbortSignal }) => api.get<T>(`/${path}`, undefined, signal) })
function useSave<B, T = B>(path: string) {
  const qc = useQueryClient()
  return async (b: B) => {
    const saved = await api.put<T>(`/${path}`, b)
    qc.setQueryData([path], saved)
    return saved
  }
}

/** without an id — of the branch chosen in the header */
export const usePrintSettings = (branchId?: string) => useQuery({ queryKey: ['print-settings', branchId ?? null], queryFn: ({ signal }) => api.get<PrintSettings>('/print-settings', { branchId }, signal) })
export function useSavePrint() {
  const qc = useQueryClient()
  return async (b: PrintSettings) => {
    const saved = await api.put<PrintSettings>(`/print-settings?branchId=${encodeURIComponent(b.branchId)}`, b)
    await qc.invalidateQueries({ queryKey: ['print-settings'] })
    return saved
  }
}

export const useMessageSettings = () => useQuery(setting<MessageSettings>('message-settings'))
export const useSaveMessages = () => useSave<MessageSettings>('message-settings')

export const useDiscountSettings = () => useQuery(setting<DiscountSettings>('discount-settings'))
export const useSaveDiscounts = () => useSave<DiscountSettings>('discount-settings')
/** limits of the person who is signed in; the admin has none */
export function useDiscountLimits(): DiscountSettings {
  const admin = useRole() === 'admin'
  const own = useDiscountSettings().data
  // until they are loaded nothing can be given, the server would refuse anyway
  return admin ? { managerItemPct: 100, managerOrderPct: 100 } : (own ?? { managerItemPct: 0, managerOrderPct: 0 })
}

export const useExchangeRates = () => useQuery(setting<ExchangeRates>('exchange-rates'))
export const previewRates = (r: Rates) => api.post<RatesPreview>('/exchange-rates/preview', r)
export function useSaveRates() {
  const qc = useQueryClient()
  const save = useSave<RateRule & { rates: Rates }, ExchangeRates>('exchange-rates')
  return async (b: RateRule & { rates: Rates }) => {
    const saved = await save(b)
    // every price counted from a cost in EUR or USD is another one now
    void qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'exchange-rates' })
    return saved
  }
}

export const useDictionaries = () => useQuery(setting<Dictionaries>('dictionaries'))
/** names of one list in its order, for a select */
export const useReasons = (key: DictionaryKey) => (useDictionaries().data?.[key] ?? []).map((r) => r.name)
export function useSaveDictionaries() {
  const qc = useQueryClient()
  const save = useSave<Dictionaries>('dictionaries')
  return async (b: Dictionaries) => {
    const saved = await save(b)
    void qc.invalidateQueries({ queryKey: ['suppliers'] })
    void qc.invalidateQueries({ queryKey: ['nomenclature'] })
    return saved
  }
}
