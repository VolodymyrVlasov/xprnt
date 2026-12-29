import {
  CalendarClock,
  CircleAlert,
  ClipboardList,
  type LucideIcon,
  Send,
  Tag,
  TrendingUp,
  Wallet,
} from 'lucide-react'

import { CAPABILITIES, NAV_ACCESS, WIDGET_RIGHTS } from '@/lib/permissions'
import type { DashboardWidget, Role, WidgetId } from '@/types'

export type WidgetCategory = 'analytics' | 'aux'

export interface WidgetMeta {
  id: WidgetId
  title: string
  /** Name in the customize panel (two schedule widgets differ there) */
  panelTitle: string
  icon: LucideIcon
  category: WidgetCategory
  allowed: (role: Role) => boolean
}

const finance = (r: Role) => CAPABILITIES[r].canSeeFinance

/** the choice of the admin in «Права доступу»; the week of the schedule goes with the day, analytics need «Фінансові дані» */
export function widgetAllowed(id: WidgetId, role: Role): boolean {
  const w = WIDGETS[id]
  if (w.category === 'analytics') return w.allowed(role)
  return WIDGET_RIGHTS[role]?.[`w:${id === 'schedule_week' ? 'schedule' : id}`] ?? w.allowed(role)
}

/** logic/03-dashboard.md: «Аналітика» — only with «Фінансові дані»; «Допоміжні» — by the access matrix. */
export const WIDGETS: Record<WidgetId, WidgetMeta> = {
  finance: { id: 'finance', title: 'Фінанси', panelTitle: 'Фінанси', icon: Wallet, category: 'analytics', allowed: finance },
  revenue: { id: 'revenue', title: 'Дохід по днях', panelTitle: 'Дохід по днях', icon: TrendingUp, category: 'analytics', allowed: finance },
  top: { id: 'top', title: 'Топ-5 категорій', panelTitle: 'Топ-5 категорій', icon: Tag, category: 'analytics', allowed: finance },
  channels: { id: 'channels', title: 'Канали продажу', panelTitle: 'Канали продажу', icon: Send, category: 'analytics', allowed: finance },
  attention: {
    id: 'attention',
    title: 'Потребують уваги',
    panelTitle: 'Потребують уваги',
    icon: CircleAlert,
    category: 'aux',
    allowed: () => true,
  },
  schedule: {
    id: 'schedule',
    title: 'Графік виробництва',
    panelTitle: 'Графік виробництва · день',
    icon: CalendarClock,
    category: 'aux',
    allowed: (r) => r === 'admin' || NAV_ACCESS[r].includes('schedule'),
  },
  schedule_week: {
    id: 'schedule_week',
    title: 'Графік виробництва',
    panelTitle: 'Графік виробництва · тиждень',
    icon: CalendarClock,
    category: 'aux',
    allowed: (r) => r === 'admin' || NAV_ACCESS[r].includes('schedule'),
  },
  // «Замовлення» (створити / видати) is switched off for production roles by the access matrix.
  orders: { id: 'orders', title: 'Замовлення', panelTitle: 'Замовлення', icon: ClipboardList, category: 'aux', allowed: (r) => !CAPABILITIES[r].isWorker },
}

export const WIDGET_ORDER: WidgetId[] = ['finance', 'revenue', 'top', 'channels', 'attention', 'schedule', 'schedule_week', 'orders']

/** Widgets the role may place on its dashboard, merged with the saved layout (unknown → appended hidden). */
export function normalizeLayout(role: Role, widgets: DashboardWidget[]): DashboardWidget[] {
  const allowed = WIDGET_ORDER.filter((id) => widgetAllowed(id, role))
  const saved = widgets.filter((w) => allowed.includes(w.id)).sort((a, b) => a.order - b.order)
  const missing = allowed
    .filter((id) => !saved.some((w) => w.id === id))
    .map((id) => ({ id, w: (id === 'finance' ? 3 : 1) as DashboardWidget['w'], order: 0, hidden: true, settings: {} }))
  return [...saved, ...missing].map((w, order) => ({ ...w, order }))
}

/**
 * Which grid a widget is drawn in. The artboard places «Графік виробництва» inside the analytics grid
 * for admin (next to «Канали продажу»); without analytics widgets it goes to «Допоміжні».
 */
export function sectionOf(id: WidgetId, hasAnalytics: boolean): WidgetCategory {
  if (id === 'schedule' && hasAnalytics) return 'analytics'
  return WIDGETS[id].category
}
