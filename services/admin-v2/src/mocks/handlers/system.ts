import { http, HttpResponse } from 'msw'

import type { Role } from '@/types'

import { NAV_COUNTERS } from '../data/artboard'
import { db, resetDb, saveDb, userByRole } from '../db'
import { settingsStore } from '../settingsStore'
import { unreadCount } from './notifications'
import { createSiteOrder } from './orders'
import { API, error, handle, makeToken } from './utils'

export const systemHandlers = [
  // Sidebar counters and the bell badge
  http.get(`${API}/nav/counters`, handle(({ user }) => HttpResponse.json({ ...NAV_COUNTERS[user.role.role], notifications: unreadCount(user) }))),

  // ---- Prototype-only (Profile → Демо). Not affected by the error flag. ----
  http.post(
    `${API}/__demo/role`,
    handle(
      async ({ request }) => {
        const { role } = (await request.json()) as { role: Role }
        if (!(role in NAV_COUNTERS)) return error(422, 'Unknown role')
        const user = userByRole(role)
        db.currentUserId = user.id
        saveDb()
        return HttpResponse.json({ access_token: makeToken(user.id), user })
      },
      { failable: false },
    ),
  ),

  // Demo: a new site order right now (otherwise the simulation adds one every ~45 s)
  http.post(`${API}/__demo/new-order`, handle(() => HttpResponse.json(createSiteOrder()), { failable: false })),

  http.post(
    `${API}/__demo/reset`,
    handle(
      () => {
        resetDb()
        settingsStore.reset()
        return new HttpResponse(null, { status: 204 })
      },
      { auth: false, failable: false },
    ),
  ),
]
