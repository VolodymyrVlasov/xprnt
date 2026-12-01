import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'

import { api } from '@/lib/api'
import type { CalcConfig, CalcResponse, CatalogCategory, CatalogProduct, Nomenclature, PreflightResult, ProductListItem } from '@/types/catalog'

export function useNomenclature() {
  return useQuery({
    queryKey: ['catalog', 'nomenclature'],
    queryFn: ({ signal }) => api.get<Nomenclature>('/catalog/nomenclature', undefined, signal),
    staleTime: Infinity,
  })
}

/** Showcase of step ①: only products with the calculator enabled. */
export function useCalcProducts() {
  return useQuery({
    queryKey: ['calculator', 'products'],
    queryFn: ({ signal }) => api.get<{ categories: Array<CatalogCategory & { count: number }>; items: ProductListItem[] }>('/calculator/products', undefined, signal),
  })
}

export function useCalcProduct(id: string | null) {
  return useQuery({
    queryKey: ['calculator', 'product', id],
    queryFn: ({ signal }) => api.get<CatalogProduct>(`/calculator/products/${id}`, undefined, signal),
    enabled: Boolean(id),
  })
}

function useDebounced<T>(value: T, ms: number) {
  const [v, setV] = useState(value)
  useEffect(() => {
    const t = window.setTimeout(() => setV(value), ms)
    return () => window.clearTimeout(t)
  }, [value, ms])
  return v
}

/**
 * Live price: POST /calculator/calculate, debounce 150 ms (logic/11). `product` = unsaved constructor draft (preview).
 */
export function useCalculate(productId: string | null, cfg: CalcConfig | null, product?: CatalogProduct) {
  const body = cfg && productId ? { ...cfg, productId, product } : null
  const debounced = useDebounced(body, 150)
  return useQuery<CalcResponse>({
    queryKey: ['calculator', 'calculate', debounced],
    queryFn: () => api.post<CalcResponse>('/calculator/calculate', debounced),
    enabled: Boolean(debounced),
    placeholderData: keepPreviousData,
    retry: false,
    staleTime: 30_000,
  })
}

export async function runPreflight(body: { fileName: string; sizeBytes: number; productId: string; bleedSize: string }) {
  return api.post<PreflightResult>('/calculator/preflight', body)
}
