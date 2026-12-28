import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query'

import { api } from '@/lib/api'
import type { CursorPage } from '@/types'

import type { PosOrder, PosRow, PosTab } from './types'

// the keys begin with «orders»: every write of money reads them again (useMoneyWrites)

/** a search goes over all orders, whatever the tab */
export const usePosOrders = (tab: PosTab, q: string) =>
  useInfiniteQuery({
    queryKey: ['orders', 'pos', 'list', q ? '' : tab, q],
    queryFn: ({ signal, pageParam }) => api.get<CursorPage<PosRow>>('/pos/orders', { tab: q ? undefined : tab, q: q || undefined, cursor: pageParam }, signal),
    initialPageParam: '0',
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    placeholderData: keepPreviousData,
  })

export const usePosOrder = (number: string | null) =>
  useQuery({ queryKey: ['orders', 'pos', 'doc', number], queryFn: ({ signal }) => api.get<PosOrder>(`/pos/orders/${encodeURIComponent(number!)}`, undefined, signal), enabled: Boolean(number) })
