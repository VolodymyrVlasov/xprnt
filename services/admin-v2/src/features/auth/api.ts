import { useMutation } from '@tanstack/react-query'
import { toast } from 'sonner'

import { api, ApiError } from '@/lib/api'
import { ROLES } from '@/lib/permissions'
import { queryClient } from '@/lib/queryClient'
import type { Role, SmsVerifyResponse, TokenResponse, User } from '@/types'

import { useAuthStore } from './authStore'
import { useSessionStore } from './sessionStore'

/**
 * Shared tail of every login method. Side effects live here, not in mutate() callbacks:
 * a successful login unmounts the login card (redirect / overlay closes) and per-call
 * callbacks of an unmounted component never fire.
 */
async function finishLogin(token: string): Promise<User> {
  // Store the token first so GET /users/me is authorised.
  useAuthStore.setState({ token })
  const user = await api.get<User>('/users/me')
  if (!ROLES.includes(user.role.role)) {
    // an account of the site: a client has nothing to do here
    await logout()
    throw new ApiError(403, 'Вхід лише для працівників', null)
  }
  const prev = useAuthStore.getState().user
  useAuthStore.getState().setSession(token, user)
  toast.dismiss('login-error')
  const wasExpired = useSessionStore.getState().phase === 'expired'
  useSessionStore.getState().setActive()
  if (prev && prev.id !== user.id) {
    queryClient.clear()
    // Another user signed in over an expired session → their own dashboard.
    if (wasExpired) useSessionStore.getState().requestRedirect('/dashboard')
  } else void queryClient.invalidateQueries()
  return user
}

export function useEmailLogin() {
  return useMutation({
    mutationFn: async (body: { email: string; password: string }) => {
      const res = await api.post<TokenResponse>('/auth/login', body)
      return finishLogin(res.access_token)
    },
  })
}

/** The first password by the link from the card of an employee. */
export function useAcceptLink() {
  return useMutation({
    mutationFn: async (body: { token: string; password: string }) => {
      const res = await api.post<TokenResponse>('/auth/link/accept', body)
      return finishLogin(res.access_token)
    },
  })
}

export function useSmsSendCode() {
  return useMutation({
    mutationFn: (phone: string) => api.post<{ detail: string }>('/auth/sms/send-code', { phone }),
  })
}

export function useSmsVerify() {
  return useMutation({
    mutationFn: async (body: { phone: string; code: string }) => {
      const res = await api.post<SmsVerifyResponse>('/auth/sms/verify', body)
      return finishLogin(res.access_token)
    },
  })
}

export function useGoogleLogin() {
  return useMutation({
    mutationFn: async () => {
      // Real flow: GET /auth/google → redirect to auth_url → /auth/google/callback (GooglePage).
      // The mock returns a token straight away so the prototype stays on the page.
      const res = await api.get<{ auth_url: string; access_token?: string }>('/auth/google', { panel: true })
      if (!res.access_token) {
        // the answer of Google must come back to the browser that has asked
        sessionStorage.setItem(GOOGLE_STATE, new URL(res.auth_url).searchParams.get('state') ?? '')
        window.location.href = res.auth_url
        return new Promise<User>(() => {})
      }
      return finishLogin(res.access_token)
    },
  })
}

const GOOGLE_STATE = 'xprnt-google-state'
/** The end of the sign-in: Google has returned the person with a code. */
export async function finishGoogle(query: URLSearchParams): Promise<User> {
  const [code, state] = [query.get('code'), query.get('state')]
  const own = sessionStorage.getItem(GOOGLE_STATE)
  sessionStorage.removeItem(GOOGLE_STATE)
  if (!code) throw new ApiError(400, 'Google не підтвердив вхід', null)
  if (!state || state !== own) throw new ApiError(400, 'Почніть вхід ще раз', null)
  const res = await api.get<TokenResponse>('/auth/google/callback', { code, state })
  return finishLogin(res.access_token)
}

/** At the start of the page: the role and the rights may have changed since the last visit. */
export async function refreshMe() {
  if (!useAuthStore.getState().token) return
  try {
    useAuthStore.getState().setUser(await api.get<User>('/users/me'))
  } catch {
    // the session is over or there is no connection: the page itself will show it
  }
}

export async function refreshSession() {
  const res = await api.post<TokenResponse>('/auth/refresh')
  useAuthStore.setState({ token: res.access_token })
  useSessionStore.getState().setActive()
}

export async function logout() {
  try {
    await api.post('/auth/logout')
  } catch {
    // logging out locally is enough
  }
  useAuthStore.getState().clear()
  useSessionStore.getState().setActive()
  queryClient.clear()
  toast.dismiss()
}

/** Demo menu: switch the signed-in demo user to another role. */
export const switchDemoRole = (role: Role) => signInDemo('/__demo/role', { role })
/** Demo menu: the manager of the second branch, who sees only its orders. */
export const switchDemoBranchManager = () => signInDemo('/__demo/branch/manager')

async function signInDemo(path: string, body?: unknown) {
  const res = await api.post<{ access_token: string; user: User }>(path, body)
  useAuthStore.getState().setSession(res.access_token, res.user)
  queryClient.clear()
}
