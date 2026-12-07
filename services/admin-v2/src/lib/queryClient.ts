import { QueryClient } from '@tanstack/react-query'

import { ApiError } from '@/lib/api'

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
      // Do not retry client errors (4xx) or the simulated 500 — show the error state right away.
      retry: (count, error) => !(error instanceof ApiError && error.status > 0) && count < 1,
    },
    mutations: { retry: false },
  },
})
