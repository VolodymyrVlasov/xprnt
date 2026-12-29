import { http, HttpResponse } from 'msw'

import { db, findUser } from '../db'
import { keyedOn } from '../settingsStore'
import { API, error, handle, makeToken } from './utils'

/** Demo: whoever logs in becomes the email/phone owner if it matches a demo user, else the current demo user. */
function loginUser(match?: (u: (typeof db.users)[number]) => boolean) {
  return (match && db.users.find(match)) || findUser(db.currentUserId) || db.users[0]
}

const digits = (s: string) => s.replace(/\D/g, '')

export const authHandlers = [
  http.post(
    `${API}/auth/login`,
    handle(
      async ({ request }) => {
        const body = (await request.json()) as { email?: string; password?: string }
        if (!body.email?.trim() || !body.password) return error(422, 'Вкажіть email і пароль')
        const user = loginUser((u) => u.email.toLowerCase() === body.email!.trim().toLowerCase())
        return HttpResponse.json({ access_token: makeToken(user.id), token_type: 'bearer' })
      },
      { auth: false },
    ),
  ),

  http.post(
    `${API}/auth/sms/send-code`,
    handle(
      async ({ request }) => {
        const body = (await request.json()) as { phone?: string }
        if (!keyedOn('sms')) return error(409, 'Вхід за кодом із SMS вимкнено')
        if (digits(body.phone ?? '').length < 9) return error(422, 'Вкажіть номер телефону')
        return HttpResponse.json({ detail: 'Код надіслано' })
      },
      { auth: false },
    ),
  ),

  http.post(
    `${API}/auth/sms/verify`,
    handle(
      async ({ request }) => {
        const body = (await request.json()) as { phone?: string; code?: string }
        if (!/^\d{6}$/.test(body.code ?? '')) return error(422, 'Введіть 6 цифр коду')
        const phone = digits(body.phone ?? '')
        const user = loginUser((u) => digits(u.phone1 ?? '').endsWith(phone.slice(-9)))
        return HttpResponse.json({ access_token: makeToken(user.id), token_type: 'bearer', is_new_user: false })
      },
      { auth: false },
    ),
  ),

  http.get(
    `${API}/auth/google`,
    handle(
      () => {
        if (!keyedOn('google')) return error(409, 'Вхід через Google вимкнено')
        const user = loginUser()
        // Prototype shortcut: hand back a token instead of redirecting to Google.
        return HttpResponse.json({ auth_url: '/login', access_token: makeToken(user.id) })
      },
      { auth: false },
    ),
  ),

  http.post(
    `${API}/auth/refresh`,
    handle(({ user }) => HttpResponse.json({ access_token: makeToken(user.id), token_type: 'bearer' })),
  ),

  http.post(`${API}/auth/logout`, handle(() => new HttpResponse(null, { status: 204 }), { auth: false, failable: false })),
]
