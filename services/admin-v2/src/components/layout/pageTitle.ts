import { navItemForPath } from '@/lib/permissions'

/** Header title for a route (no breadcrumb in the app header). */
export function pageTitle(pathname: string): string {
  if (pathname === '/search') return 'Результати пошуку'
  if (pathname === '/orders/new') return 'Нове замовлення'
  const order = pathname.match(/^\/orders\/([^/]+)$/)
  if (order) return `Замовлення ${decodeURIComponent(order[1])}`
  const sub = pathname.match(/^\/orders\/([^/]+)\/(history|documents)$/)
  if (sub) return `${sub[2] === 'history' ? 'Хронологія змін' : 'Повʼязані документи'} · ${decodeURIComponent(sub[1])}`
  if (pathname.startsWith('/orders/baf/')) return 'Замовлення BAF'
  if (pathname === '/system/settings/import-baf') return 'Імпорт з BAF'
  const merged = pathname.match(/^\/super-orders\/([^/]+)$/)
  if (merged) return `Зведене ${decodeURIComponent(merged[1])}`
  const report = pathname.match(/^\/(preflight|imposition)\/(.+)-\d+$/)
  if (report) return `${report[1] === 'preflight' ? 'Звіт префлайту' : 'Звіт імпозингу'} · ${decodeURIComponent(report[2])}`
  if (pathname === '/catalog/constructor/new') return 'Новий виріб'
  if (pathname === '/catalog/constructor/garments') return 'Конструктор виробів'
  if (pathname === '/catalog/constructor/garments/import') return 'Імпорт лекал'
  if (/^\/catalog\/constructor\/garments\/[^/]+$/.test(pathname)) return 'Лекало'
  if (/^\/catalog\/constructor\/[^/]+$/.test(pathname)) return 'Редактор виробу'
  if (pathname === '/workshop/equipment/new') return 'Нове обладнання'
  if (pathname === '/system/companies/new') return 'Нова компанія'
  if (pathname === '/system/branches/new') return 'Нова філія'
  if (pathname === '/system/employees/new') return 'Новий працівник'
  if (/^\/cash\/(?!(shifts|receipts)$)[^/]+$/.test(pathname)) return 'Чек'
  if (/^\/bank\/(?!accounts$)[^/]+$/.test(pathname)) return 'Операція'
  if (pathname === '/forbidden') return 'Немає доступу'
  return navItemForPath(pathname)?.label ?? 'xprnt'
}
