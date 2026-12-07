import { keepPreviousData, useQuery } from '@tanstack/react-query'

import { api } from '@/lib/api'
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

export function useProducts(f: ProductFilters, page: number, pageSize: number, enabled: boolean) {
  const q = { ...filtersQuery(f), page, page_size: pageSize }
  return useQuery({
    queryKey: ['catalog', 'products', q],
    queryFn: ({ signal }) => api.get<{ total: number; all_total: number; items: ProductListItem[] }>('/catalog/products', q, signal),
    placeholderData: keepPreviousData,
    enabled,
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
