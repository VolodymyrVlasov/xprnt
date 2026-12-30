/**
 * Single fetch wrapper for /api/v1. All data goes through it (+ TanStack Query).
 * While VITE_USE_MOCKS=true the same requests are answered by MSW in the browser.
 */
import { useAuthStore } from '@/features/auth/authStore'
import { chosenBranch } from '@/features/branches/scope'
import { REAL_PEOPLE } from '@/lib/env'
import { useSessionStore } from '@/features/auth/sessionStore'

export const API_BASE = '/api/v1'

export class ApiError extends Error {
  readonly status: number
  readonly detail: string
  readonly data: unknown

  constructor(status: number, detail: string, data: unknown) {
    super(detail)
    this.name = 'ApiError'
    this.status = status
    this.detail = detail
    this.data = data
  }
}

type Query = Record<string, string | number | boolean | undefined | null>

interface RequestOptions {
  query?: Query
  body?: unknown
  signal?: AbortSignal
  /** the answer is a file */
  blob?: boolean
}

function buildUrl(path: string, query?: Query): string {
  const url = `${API_BASE}${path}`
  if (!query) return url
  const qs = new URLSearchParams()
  for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== null) qs.set(k, String(v))
  const s = qs.toString()
  return s ? `${url}?${s}` : url
}

/** One refresh for all the requests that got 401 at the same time. */
let renewing: Promise<string | null> | null = null
function renew(): Promise<string | null> {
  renewing ??= fetch(`${API_BASE}/auth/refresh`, { method: 'POST', credentials: 'include' })
    .then(async (r) => (r.ok ? ((await r.json()) as { access_token: string }).access_token : null))
    .then((token) => {
      // signed out meanwhile: the session must not come back
      if (!token || !useAuthStore.getState().token) return null
      useAuthStore.setState({ token })
      return token
    })
    .catch(() => null)
    .finally(() => (renewing = null))
  return renewing
}

async function request<T>(method: string, path: string, opts: RequestOptions = {}, retried = false): Promise<T> {
  const token = useAuthStore.getState().token
  const headers: Record<string, string> = { Accept: 'application/json' }
  // the browser sets the type of a form itself, with its boundary
  const form = opts.body instanceof FormData ? opts.body : null
  if (opts.body !== undefined && !form) headers['Content-Type'] = 'application/json'
  if (token) headers.Authorization = `Bearer ${token}`
  const branch = chosenBranch()
  if (branch) headers['X-Branch-Id'] = branch

  let res: Response
  try {
    res = await fetch(buildUrl(path, opts.query), {
      method,
      headers,
      body: form ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined),
      signal: opts.signal,
      credentials: 'include',
    })
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e
    throw new ApiError(0, 'Немає звʼязку з сервером', null)
  }

  if (opts.blob && res.ok) return (await res.blob()) as T
  const text = await res.text()
  let data: unknown = null
  if (text) {
    try {
      data = JSON.parse(text)
    } catch {
      data = text
    }
  }

  if (!res.ok) {
    // An authorised request rejected with 401 → session expired (overlay with re-login).
    if (res.status === 401 && token && !path.startsWith('/auth/')) {
      // the token lives for half an hour, the session longer: another request may have renewed it already
      const current = useAuthStore.getState().token
      if (!retried && REAL_PEOPLE && (current !== token ? current : await renew())) return request(method, path, opts, true)
      useSessionStore.getState().expire()
    }
    const detail =
      data && typeof data === 'object' && 'detail' in data && typeof data.detail === 'string'
        ? data.detail
        : `Помилка сервера (${res.status})`
    throw new ApiError(res.status, detail, data)
  }
  return data as T
}

export const api = {
  get: <T>(path: string, query?: Query, signal?: AbortSignal) => request<T>('GET', path, { query, signal }),
  blob: (path: string, query?: Query, signal?: AbortSignal) => request<Blob>('GET', path, { query, signal, blob: true }),
  post: <T>(path: string, body?: unknown, signal?: AbortSignal) => request<T>('POST', path, { body, signal }),
  put: <T>(path: string, body?: unknown) => request<T>('PUT', path, { body }),
  patch: <T>(path: string, body?: unknown) => request<T>('PATCH', path, { body }),
  delete: <T>(path: string) => request<T>('DELETE', path),
}
