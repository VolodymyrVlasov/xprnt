import { http, HttpResponse } from 'msw'

import { canAccessPath } from '@/lib/permissions'
import type { Role } from '@/types'

import { withRights } from '../access'
import { NAV_COUNTERS } from '../data/artboard'
import { chatStore } from '../chatStore'
import { inBranches, scopeOf } from '../branchScope'
import { db, findUser, resetDb, saveDb, userByRole } from '../db'
import { addDemoBranch, DEMO_MANAGER_ID, hasDemoBranch, removeDemoBranch } from '../demoBranch'
import { fundStore } from '../fundStore'
import { officeStore } from '../officeStore'
import { openErrors, preflightRows } from '../prepressStore'
import { helpStore } from '../helpStore'
import { settingsStore } from '../settingsStore'
import { unreadChats } from './chats'
import { createSiteOrder } from './orders'
import { API, error, handle, makeToken } from './utils'

/** Sidebar counters and the bell badge */
export const navCounters = handle((ctx) => {
  const role = ctx.user.role.role
  const ids = scopeOf(ctx)
  const mine = db.orders.filter((o) => inBranches(o, ids)).length / db.orders.length
  const counters = NAV_COUNTERS[role]
  return HttpResponse.json({
    ...counters,
    ...('orders' in counters && { orders: Math.round(counters.orders * mine) }),
    preflight: canAccessPath(role, '/production/preflight') ? openErrors(preflightRows((o) => ids.includes(o.production_branch_id))) : 0,
    chats: Object.values(unreadChats(ctx.user)).reduce((a, b) => a + b),
  })
})

export const systemHandlers = [
  http.get(`${API}/nav/counters`, navCounters),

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
        return HttpResponse.json({ access_token: makeToken(user.id), user: withRights(user) })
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
        return user ? HttpResponse.json({ access_token: makeToken(user.id), user: withRights(user) }) : error(404, 'Другу філію вимкнено')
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
        helpStore.reset()
        officeStore.reset()
        fundStore.reset()
        chatStore.reset()
        return new HttpResponse(null, { status: 204 })
      },
      { auth: false, failable: false },
    ),
  ),
]
