import { navItemForPath } from '@/lib/permissions'

/** Header title for a route (no breadcrumb in the app header). */
export function pageTitle(pathname: string): string {
  if (pathname === '/orders/new') return 'Нове замовлення'
  const order = pathname.match(/^\/orders\/([^/]+)$/)
  if (order) return `Замовлення ${decodeURIComponent(order[1])}`
  if (pathname === '/catalog/constructor/new') return 'Новий виріб'
  if (/^\/catalog\/constructor\/[^/]+$/.test(pathname)) return 'Редактор виробу'
  if (pathname === '/forbidden') return 'Немає доступу'
  return navItemForPath(pathname)?.label ?? 'xprnt'
}
