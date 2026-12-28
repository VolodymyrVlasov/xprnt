import { keepPreviousData, queryOptions, useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { useEffect, useMemo, useState } from 'react'

import { useAuthStore, useRole } from '@/features/auth/authStore'
import { api, API_BASE, ApiError } from '@/lib/api'
import type { CursorPage } from '@/types'

import { indexSources } from './model/sources'
import type { Audience, CalculateResponse, CalcValues, Category, Preview, Product, ProductDetail, ProductEvent, ProductFacets, ProductRow, ProductStatus, ProductTemplate, Sources, TemplateKey, ValidationResult } from './types'

export interface ProductFilters {
  templates: TemplateKey[]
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

export const productKeys = {
  all: ['products'] as const,
  list: (q: object) => ['products', 'list', q] as const,
  facets: (q: object) => ['products', 'facets', q] as const,
  one: (id: string) => ['products', 'one', id] as const,
}

const REF = { staleTime: 5 * 60_000 }

export const useTemplates = () => useQuery({ queryKey: ['product-templates'], queryFn: ({ signal }) => api.get<ProductTemplate[]>('/product-templates', undefined, signal), staleTime: Infinity })

/** the categories dictionary (shared with the order calculator) */
export const useCategories = () => useQuery({ queryKey: ['catalog', 'categories'], queryFn: ({ signal }) => api.get<Category[]>('/catalog/categories', undefined, signal), staleTime: Infinity })

/** nomenclature + equipment snapshot; refetched when the editor opens so new items show up enabled */
export function useSources() {
  const q = useQuery({ queryKey: ['products', 'sources'], queryFn: ({ signal }) => api.get<Sources>('/products/sources', undefined, signal), ...REF, refetchOnMount: 'always' })
  const ix = useMemo(() => (q.data ? indexSources(q.data) : null), [q.data])
  return { ...q, ix }
}

/** Product journal: portions of 50 with a cursor («Завантажити ще» + auto-load on scroll). */
export function useProducts(f: ProductFilters) {
  const q = { ...filtersQuery(f), limit: 50 }
  return useInfiniteQuery({
    queryKey: productKeys.list(q),
    queryFn: ({ signal, pageParam }) => api.get<CursorPage<ProductRow>>('/products', { ...q, cursor: pageParam }, signal),
    initialPageParam: '0',
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    placeholderData: keepPreviousData,
  })
}

export function useProductFacets(f: ProductFilters) {
  const q = filtersQuery(f)
  return useQuery({ queryKey: productKeys.facets(q), queryFn: ({ signal }) => api.get<ProductFacets>('/products/facets', q, signal), placeholderData: keepPreviousData })
}

export function useProduct(id: string) {
  return useQuery({ queryKey: productKeys.one(id), queryFn: ({ signal }) => api.get<ProductDetail>(`/products/${id}`, undefined, signal), enabled: id !== 'new' })
}

/** save result: with validation errors the changes are saved, the status stays */
export interface SaveResult {
  product: ProductDetail
  validation: ValidationResult | null
}

export type ProductInput = Omit<Product, 'id' | 'updatedAt' | 'updatedBy'>

/** «Хронологія змін»: the newest first, admin only */
export const useProductHistory = (id: string | null) => useQuery({ queryKey: [...productKeys.all, 'history', id], queryFn: ({ signal }) => api.get<ProductEvent[]>(`/products/${id}/history`, undefined, signal), enabled: id !== null })

export const createProduct = (p: ProductInput) => api.post<SaveResult>('/products', p)
export const saveProduct = (p: Product) => api.put<SaveResult>(`/products/${p.id}`, p)
export const setProductStatus = (id: string, status: ProductStatus) => api.put<ProductDetail>(`/products/${id}/status`, { status })
export const duplicateProduct = (id: string) => api.post<ProductDetail>(`/products/${id}/duplicate`)
export const validateProduct = (id: string, product?: Product) => api.post<ValidationResult>(`/products/${id}/validate`, product ? { product } : {})
export const previewCalculation = (id: string, product: Pick<Product, 'params' | 'templateKey' | 'tech' | 'calculation'>, values: CalcValues, signal?: AbortSignal) =>
  api.post<Preview>(`/products/${id}/calculation/preview`, { product, values }, signal)

/** one request of the calculator: the same values are asked for once, whoever shows them */
export const calculationQuery = (id: string, values: CalcValues | null, audience: Audience, product?: Pick<Product, 'params' | 'templateKey' | 'tech' | 'calculation'>) =>
  queryOptions({
    queryKey: ['products', 'calculate', id, audience, values, product],
    queryFn: ({ signal }) => api.post<CalculateResponse>(`/products/${id}/calculate`, { values, audience, product }, signal),
    enabled: values !== null,
    retry: false,
    staleTime: 60_000,
  })

/** the parts of an unsaved product that its price depends on */
export const draftOf = ({ params, templateKey, tech, calculation }: Product) => ({ params, templateKey, tech, calculation })

/** price, layouts and wrong values of the calculator; the constructor sends its unsaved product (only an admin may) */
export function useCalculation(id: string, values: CalcValues | null, audience: Audience, draft?: Product) {
  const admin = useRole() === 'admin'
  // typing in a field sends one request, not one per digit
  const [settled, setSettled] = useState(values)
  useEffect(() => {
    const t = window.setTimeout(() => setSettled(values), 150)
    return () => window.clearTimeout(t)
  }, [values])
  const product = draft && admin ? draftOf(draft) : undefined
  const q = useQuery({ ...calculationQuery(id, settled, audience, product), placeholderData: keepPreviousData })
  return { ...q, pending: settled !== values || q.isPlaceholderData || q.isPending }
}

/** POST /products/files (multipart): product photo, JPG / PNG / WebP up to 5 МБ */
export async function uploadProductImage(file: File): Promise<{ id: string; url: string }> {
  const form = new FormData()
  form.append('file', file)
  const token = useAuthStore.getState().token
  const res = await fetch(`${API_BASE}/products/files`, { method: 'POST', body: form, headers: token ? { Authorization: `Bearer ${token}` } : undefined })
  const data = (await res.json().catch(() => null)) as ({ id: string; url: string } & { detail?: string }) | null
  if (!res.ok || !data) throw new ApiError(res.status, data?.detail ?? `Помилка сервера (${res.status})`, data)
  return data
}
