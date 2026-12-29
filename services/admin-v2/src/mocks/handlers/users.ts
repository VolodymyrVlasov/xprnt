import { http, HttpResponse } from 'msw'

import type { DashboardLayout, Role, WidgetId, WidgetWidth } from '@/types'

import { withRights } from '../access'
import { db, saveDb } from '../db'
import { API, error, handle } from './utils'

type Item = [WidgetId, WidgetWidth]

/** Default layouts per role (Dashboard-Admin, Dashboard-Prepress artboards). */
const DEFAULTS: Record<Role, Item[]> = {
  admin: [['finance', 3], ['revenue', 2], ['top', 1], ['channels', 1], ['schedule', 2], ['attention', 2], ['orders', 1]],
  manager: [['attention', 2], ['orders', 1]],
  prepress: [['schedule', 2], ['schedule_week', 1], ['attention', 3]],
  postpress: [['schedule', 2], ['schedule_week', 1], ['attention', 3]],
}

export function defaultLayout(role: Role): DashboardLayout {
  return { widgets: DEFAULTS[role].map(([id, w], order) => ({ id, w, order, hidden: false, settings: {} })) }
}

const key = (userId: string, role: Role) => `${userId}:${role}`

export const userHandlers = [
  http.get(`${API}/users/me`, handle(({ user }) => HttpResponse.json(withRights(user)))),

  http.get(
    `${API}/users/me/dashboard`,
    handle(({ user }) => HttpResponse.json(db.dashboards[key(user.id, user.role.role)] ?? defaultLayout(user.role.role))),
  ),

  http.put(
    `${API}/users/me/dashboard`,
    handle(async ({ request, user }) => {
      const body = (await request.json()) as DashboardLayout
      if (!Array.isArray(body?.widgets)) return error(422, 'widgets: list required')
      db.dashboards[key(user.id, user.role.role)] = body
      saveDb()
      return HttpResponse.json(body)
    }),
  ),

  /** Reset to the role default (customize panel «Скинути») */
  http.delete(
    `${API}/users/me/dashboard`,
    handle(({ user }) => {
      delete db.dashboards[key(user.id, user.role.role)]
      saveDb()
      return HttpResponse.json(defaultLayout(user.role.role))
    }),
  ),
]
