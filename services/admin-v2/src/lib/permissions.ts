/**
 * Role → menu items and capabilities.
 * Sources: docs/admin-design/screens/Sidebars.html (menu per role)
 * and screens/13-system/Permissions.html (saved state of the matrix).
 */
import {
  Banknote,
  Blocks,
  Boxes,
  Building2,
  CalendarClock,
  CircleHelp,
  ClipboardList,
  ContactRound,
  FileCheck2,
  Landmark,
  Layers,
  LayoutDashboard,
  LayoutGrid,
  List,
  type LucideIcon,
  MapPin,
  MessageCircle,
  Printer,
  Package,
  Send,
  Settings,
  SlidersHorizontal,
  Tag,
  Trash2,
  TrendingUp,
  UserRound,
  Users,
  Wallet,
} from 'lucide-react'

import type { Role } from '@/types'

export const ROLES: Role[] = ['admin', 'manager', 'prepress', 'postpress']

export const ROLE_LABEL: Record<Role, string> = {
  admin: 'Адміністратор',
  manager: 'Менеджер',
  prepress: 'Допечатка',
  postpress: 'Післядрук',
}

/** all the rights of a person, the highest first */
export const rolesOf = (u: { role: { role: Role }; roles?: Role[] }): Role[] => (u.roles?.length ? u.roles : [u.role.role])
export const sortRoles = (roles: Role[]): Role[] => ROLES.filter((r) => roles.includes(r))
/** «Допечатка, післядрук» */
export const roleNames = (roles: Role[]) => roles.map((r, i) => (i ? ROLE_LABEL[r].toLowerCase() : ROLE_LABEL[r])).join(', ')

export type NavKey =
  | 'dashboard'
  | 'chats'
  | 'orders'
  | 'super_orders'
  | 'cash'
  | 'bank'
  | 'an_finance'
  | 'an_revenue'
  | 'an_categories'
  | 'an_channels'
  | 'products'
  | 'constructor'
  | 'nomenclature'
  | 'clients'
  | 'preflight'
  | 'imposition'
  | 'schedule'
  | 'equipment'
  | 'stock'
  | 'profile'
  | 'help'
  | 'companies'
  | 'branches'
  | 'employees'
  | 'modules'
  | 'settings'
  | 'purge'

export type CounterKey = 'chats' | 'orders' | 'preflight'

export interface NavItem {
  key: NavKey
  label: string
  /** for the bottom bar of a phone, when the label is long */
  short?: string
  path: string
  icon: LucideIcon
  counter?: CounterKey
  /** a section with rights of its own that has no line in the menu: it is a part of the dashboard */
  hidden?: boolean
}

export interface NavGroup {
  label: string
  items: NavItem[]
}

export const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Робота',
    items: [
      { key: 'dashboard', label: 'Дашборд', path: '/dashboard', icon: LayoutDashboard },
      { key: 'chats', label: 'Чати', path: '/chats', icon: MessageCircle, counter: 'chats' },
      { key: 'orders', label: 'Замовлення', path: '/orders', icon: ClipboardList, counter: 'orders' },
      { key: 'super_orders', label: 'Зведені замовлення', path: '/super-orders', icon: Layers },
      { key: 'cash', label: 'Каса', path: '/cash', icon: Banknote },
      { key: 'bank', label: 'Банк', path: '/bank', icon: Landmark },
    ],
  },
  {
    label: 'Аналітика',
    items: [
      { key: 'an_finance', label: 'Фінанси', path: '/analytics/finance', icon: Wallet },
      { key: 'an_revenue', label: 'Дохід по днях', path: '/analytics/revenue', icon: TrendingUp },
      { key: 'an_categories', label: 'Категорії й товари', path: '/analytics/categories', icon: Tag },
      { key: 'an_channels', label: 'Канали продажу', path: '/analytics/channels', icon: Send },
    ],
  },
  {
    label: 'Каталоги',
    items: [
      { key: 'products', label: 'Вироби', path: '/catalog/products', icon: Package, hidden: true },
      { key: 'constructor', label: 'Конструктор виробів', path: '/catalog/constructor', icon: SlidersHorizontal },
      { key: 'nomenclature', label: 'Номенклатура', path: '/catalog/nomenclature', icon: List },
      { key: 'clients', label: 'Клієнти', path: '/clients', icon: Users },
    ],
  },
  {
    label: 'Цех',
    items: [
      { key: 'preflight', label: 'Префлайт', path: '/production/preflight', icon: FileCheck2, counter: 'preflight' },
      { key: 'imposition', label: 'Імпозинг', path: '/production/imposition', icon: LayoutGrid },
      { key: 'schedule', label: 'Графік робіт', short: 'Графік', path: '/production/schedule', icon: CalendarClock },
      { key: 'equipment', label: 'Обладнання', path: '/workshop/equipment', icon: Printer },
      { key: 'stock', label: 'Склад', path: '/stock', icon: Boxes },
    ],
  },
  {
    label: 'Система',
    items: [
      { key: 'profile', label: 'Профіль', path: '/profile', icon: UserRound },
      { key: 'companies', label: 'Компанії', path: '/system/companies', icon: Building2 },
      { key: 'branches', label: 'Філії', path: '/system/branches', icon: MapPin },
      { key: 'employees', label: 'Працівники', path: '/system/employees', icon: ContactRound },
      { key: 'modules', label: 'Модулі', path: '/system/modules', icon: Blocks },
      { key: 'settings', label: 'Налаштування', path: '/system/settings', icon: Settings },
      { key: 'purge', label: 'Видалення обʼєктів', path: '/admin/purge', icon: Trash2 },
    ],
  },
]

/** apart from the groups, at the very bottom of the menu; every role */
export const HELP_ITEM: NavItem = { key: 'help', label: 'Довідка', path: '/help', icon: CircleHelp }

export const NAV_ITEMS: NavItem[] = [...NAV_GROUPS.flatMap((g) => g.items), HELP_ITEM]

const ALL = NAV_ITEMS.map((i) => i.key)

/** Menu access per role — exactly the Sidebars artboard; the server has the same (order-service, rights_default.json). */
export const DEFAULT_ACCESS: Record<Role, NavKey[]> = {
  admin: ALL,
  manager: ['dashboard', 'chats', 'orders', 'super_orders', 'cash', 'bank', 'products', 'clients', 'schedule', 'equipment', 'stock', 'profile', 'help'],
  prepress: ['dashboard', 'chats', 'orders', 'products', 'preflight', 'imposition', 'schedule', 'equipment', 'stock', 'profile', 'help'],
  postpress: ['dashboard', 'chats', 'orders', 'products', 'schedule', 'equipment', 'stock', 'profile', 'help'],
}

/** what the signed-in person may do: the defaults with «Права доступу» of all the roles, see `applyRights` */
export const NAV_ACCESS: Record<Role, NavKey[]> = { ...DEFAULT_ACCESS }

export function navGroupsFor(role: Role): NavGroup[] {
  const allowed = new Set(NAV_ACCESS[role])
  return NAV_GROUPS.map((g) => ({ ...g, items: g.items.filter((i) => allowed.has(i.key) && !i.hidden) })).filter(
    (g) => g.items.length > 0,
  )
}

/** Bottom bar of a phone: the first four of the list that the role may open (assumption, 28.12.2026). */
const BOTTOM: NavKey[] = ['dashboard', 'orders', 'chats', 'cash', 'schedule', 'stock']
export function bottomNavFor(role: Role): NavItem[] {
  return BOTTOM.filter((k) => NAV_ACCESS[role].includes(k))
    .slice(0, 4)
    .map((k) => NAV_ITEMS.find((i) => i.key === k)!)
}

/** Nav item whose path is the longest prefix of the given pathname. */
export function navItemForPath(pathname: string): NavItem | undefined {
  return NAV_ITEMS.filter((i) => pathname === i.path || pathname.startsWith(i.path + '/')).sort(
    (a, b) => b.path.length - a.path.length,
  )[0]
}

/** the line of the menu to light up on a page */
export function menuKeyForPath(pathname: string): NavKey | undefined {
  const item = navItemForPath(pathname)
  return item?.hidden ? 'dashboard' : item?.key
}

export function canAccessPath(role: Role, pathname: string): boolean {
  const item = navItemForPath(pathname)
  if (!item) return true
  return NAV_ACCESS[role].includes(item.key)
}

export interface Capabilities {
  /** Фінансові дані: собівартість, виручка, множники; analytics widgets */
  canSeeFinance: boolean
  /** Вартість у замовленнях: prices, sums and totals in an order */
  canSeePrices: boolean
  canCreateOrder: boolean
  canEditOrder: boolean
  /** Конструктор виробів — admin only */
  canUseConstructor: boolean
  /** Revenue plan, default dashboard layouts per role */
  canEditPlan: boolean
  canSetRoleLayouts: boolean
  /** Worker dashboard (production queue) instead of the office one */
  isWorker: boolean
}

export const DEFAULT_CAPABILITIES: Record<Role, Capabilities> = {
  admin: {
    canSeeFinance: true,
    canSeePrices: true,
    canCreateOrder: true,
    canEditOrder: true,
    canUseConstructor: true,
    canEditPlan: true,
    canSetRoleLayouts: true,
    isWorker: false,
  },
  manager: {
    canSeeFinance: false,
    canSeePrices: true,
    canCreateOrder: true,
    canEditOrder: true,
    canUseConstructor: false,
    canEditPlan: false,
    canSetRoleLayouts: false,
    isWorker: false,
  },
  prepress: {
    canSeeFinance: false,
    canSeePrices: false,
    canCreateOrder: false,
    canEditOrder: false,
    canUseConstructor: false,
    canEditPlan: false,
    canSetRoleLayouts: false,
    isWorker: true,
  },
  postpress: {
    canSeeFinance: false,
    canSeePrices: false,
    canCreateOrder: false,
    canEditOrder: false,
    canUseConstructor: false,
    canEditPlan: false,
    canSetRoleLayouts: false,
    isWorker: true,
  },
}
export const CAPABILITIES: Record<Role, Capabilities> = { ...DEFAULT_CAPABILITIES }

/** «Права доступу» of a role as the server gives them with the person: key → allowed, only what is changed */
export type Rights = Record<string, boolean>
/** dashboard widgets switched on or off for the role */
export const WIDGET_RIGHTS: Partial<Record<Role, Rights>> = {}

/** what several roles may do together: whatever one of them may */
function together(roles: Role[]): Capabilities {
  const all = roles.map((r) => DEFAULT_CAPABILITIES[r])
  const any = Object.fromEntries(Object.keys(all[0]).map((k) => [k, all.some((c) => c[k as keyof Capabilities])])) as unknown as Capabilities
  return { ...any, isWorker: all.every((c) => c.isWorker) }
}

/**
 * Applies the rights of the signed-in person. They stand under the highest role of the person, the one `useRole` gives;
 * the other roles stay with the defaults: nobody works as them here.
 */
export function applyRights(user: { role: { role: Role }; roles?: Role[]; rights?: Rights } | null) {
  Object.assign(NAV_ACCESS, DEFAULT_ACCESS)
  Object.assign(CAPABILITIES, DEFAULT_CAPABILITIES)
  for (const r of ROLES) delete WIDGET_RIGHTS[r]
  const role = user?.role.role
  if (!role || role === 'admin' || !DEFAULT_ACCESS[role]) return
  const roles = rolesOf(user).filter((r) => DEFAULT_ACCESS[r])
  const rights = user.rights ?? {}
  // «constructor» is also a property of every object, so only own keys count
  NAV_ACCESS[role] = ALL.filter((k) => (Object.hasOwn(rights, k) ? rights[k] : roles.some((r) => DEFAULT_ACCESS[r].includes(k))))
  const caps = together(roles)
  CAPABILITIES[role] = { ...caps, canSeePrices: rights['fin:prices'] ?? caps.canSeePrices }
  WIDGET_RIGHTS[role] = rights
}
