import { useQuery } from '@tanstack/react-query'

import type { ProductRow } from '@/features/constructor/types'
import { api } from '@/lib/api'
import type { CursorPage } from '@/types'

import type { LayoutFile, PreflightResult } from './types'

/** Step ①: the products with the calculator switched on, with «від … ₴/шт». */
export function useCalcProducts() {
  return useQuery({
    queryKey: ['products', 'calculator'],
    queryFn: ({ signal }) => api.get<CursorPage<ProductRow>>('/products', { calculator: 'on', sort: 'name', limit: 200 }, signal),
    select: (d) => d.items,
  })
}

export const runPreflight = (productId: string, body: { fileName: string; sizeBytes: number; bleedSize: string; cut: boolean }) => api.post<PreflightResult>(`/products/${productId}/preflight`, body)

/** a layout or a file of a comment: stored first, then named in the item or in the comment */
export function uploadOrderFile(file: File) {
  const body = new FormData()
  body.append('file', file)
  return api.post<Required<Pick<LayoutFile, 'id' | 'name' | 'size' | 'url'>>>('/orders/files', body)
}
