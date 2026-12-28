import { keepPreviousData, useQuery } from '@tanstack/react-query'

import { api } from '@/lib/api'

import { MIN_CHARS, type SearchResult } from './types'

export const useSearch = (q: string, limit: number) =>
  useQuery({ queryKey: ['search', q, limit], queryFn: ({ signal }) => api.get<SearchResult>('/search', { q, limit }, signal), enabled: q.length >= MIN_CHARS, placeholderData: keepPreviousData, staleTime: 0 })
