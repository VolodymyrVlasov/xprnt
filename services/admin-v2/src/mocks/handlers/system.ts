import { http, HttpResponse } from 'msw'

import { canAccessPath } from '@/lib/permissions'
import type { Role } from '@/types'

import { NAV_COUNTERS } from '../data/artboard'
import { chatStore } from '../chatStore'
import { db, findUser, resetDb, saveDb, userByRole } from '../db'
import { addDemoBranch, DEMO_MANAGER_ID, hasDemoBranch, removeDemoBranch } from '../demoBranch'
import { officeStore } from '../officeStore'
import { openErrors } from '../prepressStore'
import { settingsStore } from '../settingsStore'
import { unreadChats } from './chats'
import { createSiteOrder } from './orders'
import { API, error, handle, makeToken } from './utils'

export const systemHandlers = [
  // Sidebar counters and the bell badge
  http.get(`${API}/nav/counters`, handle(({ user }) => HttpResponse.json({ ...NAV_COUNTERS[user.role.role], preflight: canAccessPath(user.role.role, '/production/preflight') ? openErrors() : 0, chats: Object.values(unreadChats(user)).reduce((a, b) => a + b) }))),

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

  // Demo: the second branch, its manager
  http.get(`${API}/__demo/branch`, handle(() => HttpResponse.json({ on: hasDemoBranch() }), { failable: false })),
  http.post(
    `${API}/__demo/branch`,
    handle(
      async ({ request, user }) => {
        if (user.id === DEMO_MANAGER_ID) return error(409, 'Спершу змініть роль: це менеджер другої філії')
        const { on } = (await request.json()) as { on: boolean }
        if (on) addDemoBranch()
        else removeDemoBranch()
        return HttpResponse.json({ on })
      },
      { failable: false },
    ),
  ),
  http.post(
    `${API}/__demo/branch/manager`,
    handle(
      () => {
        const user = findUser(DEMO_MANAGER_ID)
        return user ? HttpResponse.json({ access_token: makeToken(user.id), user }) : error(404, 'Другу філію вимкнено')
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
        officeStore.reset()
        chatStore.reset()
        return new HttpResponse(null, { status: 204 })
      },
      { auth: false, failable: false },
    ),
  ),
]
