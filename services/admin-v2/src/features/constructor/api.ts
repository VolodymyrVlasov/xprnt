import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query'

import { api } from '@/lib/api'
import type { CursorPage } from '@/types'
import type { CatalogCategory, CatalogProduct, CatalogTemplate, ProductListItem, ProductStatus, TemplateId, ValidationResult } from '@/types/catalog'

export interface ProductFilters {
  templates: TemplateId[]
  categories: string[]
  statuses: ProductStatus[]
  calculator: 'all' | 'on' | 'off'
  from: string | null
  to: string | null
}

export function filtersQuery(f: ProductFilters) {
  return {
    template: f.templates.join(',') || undefined,
    category: f.categories.join(',') || undefined,
    status: f.statuses.join(',') || undefined,
    calculator: f.calculator !== 'all' ? f.calculator : undefined,
    from: f.from ?? undefined,
    to: f.to ?? undefined,
  }
}

export const useTemplates = () =>
  useQuery({ queryKey: ['catalog', 'templates'], queryFn: ({ signal }) => api.get<CatalogTemplate[]>('/catalog/templates', undefined, signal), staleTime: Infinity })

export const useCategories = () =>
  useQuery({ queryKey: ['catalog', 'categories'], queryFn: ({ signal }) => api.get<CatalogCategory[]>('/catalog/categories', undefined, signal), staleTime: Infinity })

/** Product journal: portions of 50 with a cursor («Завантажити ще» + auto-load on scroll). */
export function useProducts(f: ProductFilters) {
  const q = { ...filtersQuery(f), limit: 50 }
  return useInfiniteQuery({
    queryKey: ['catalog', 'products', q],
    queryFn: ({ signal, pageParam }) => api.get<CursorPage<ProductListItem> & { all_total: number }>('/catalog/products', { ...q, cursor: pageParam }, signal),
    initialPageParam: '0',
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    placeholderData: keepPreviousData,
  })
}

export function useProductFacets(f: ProductFilters) {
  const q = filtersQuery(f)
  return useQuery({
    queryKey: ['catalog', 'facets', q],
    queryFn: ({ signal }) => api.get<{ status: Record<ProductStatus, number>; total: number }>('/catalog/products/facets', q, signal),
    placeholderData: keepPreviousData,
  })
}

export function useProduct(id: string) {
  return useQuery({ queryKey: ['catalog', 'product', id], queryFn: ({ signal }) => api.get<CatalogProduct>(`/catalog/products/${id}`, undefined, signal) })
}

export const createProduct = (b: { name: string; templateId: TemplateId; categoryId: string; copyFromId: string | null }) => api.post<CatalogProduct>('/catalog/products', b)
export const saveProduct = (p: CatalogProduct) => api.put<CatalogProduct>(`/catalog/products/${p.id}`, p)
export const setCalculator = (id: string, enabled: boolean, product?: CatalogProduct) =>
  api.put<{ product: CatalogProduct; warnings: ValidationResult['warnings'] }>(`/catalog/products/${id}/calculator`, { enabled, product })
export const duplicateProduct = (id: string) => api.post<CatalogProduct>(`/catalog/products/${id}/duplicate`)
export const archiveProduct = (id: string) => api.post<CatalogProduct>(`/catalog/products/${id}/archive`)

export const STATUS_LABEL: Record<ProductStatus, string> = { draft: 'Чернетка', enabled: 'Увімкнено', disabled: 'Вимкнено', archived: 'Архів' }
