import { GUIDES } from './guides'
import { SCENARIOS } from './scenarios'

/** Help topic of a route (GET /help/{route} on the backend; here — the extracted boards). */
export function helpKeyFor(pathname: string): string {
  if (pathname.startsWith('/login')) return 'Login'
  if (pathname === '/orders/new') return 'Order-New'
  if (/^\/orders\/[^/]+\/history$/.test(pathname)) return 'History'
  if (/^\/(production\/)?preflight/.test(pathname)) return 'Preflight'
  if (/^\/(production\/)?imposition/.test(pathname)) return 'Imposition'
  if (/^\/orders\/[^/]+\/documents$/.test(pathname)) return 'Related'
  if (/^\/orders\/[^/]+$/.test(pathname)) return 'Order-Detail'
  if (pathname.startsWith('/super-orders')) return 'Merged'
  if (pathname.startsWith('/orders')) return 'Orders'
  if (pathname.startsWith('/cash')) return 'Cash'
  if (pathname.startsWith('/bank')) return 'Bank'
  if (pathname.startsWith('/dashboard')) return 'Dashboard'
  if (pathname.startsWith('/analytics/finance/')) return 'Distribution'
  if (pathname.startsWith('/analytics') ) return 'Analytics'
  if (pathname.startsWith('/production/schedule')) return 'Schedule'
  if (pathname.startsWith('/system/companies')) return 'Companies'
  if (pathname.startsWith('/system/branches')) return 'Branches'
  if (pathname.startsWith('/system/employees')) return 'Employees'
  if (pathname.startsWith('/chats') || pathname === '/system/settings/chats') return 'Chat'
  if (pathname.startsWith('/clients/contracts') || pathname.startsWith('/system/settings/contracts')) return 'Contracts'
  if (pathname.startsWith('/system/modules')) {
    const id = `Mod-${pathname.split('/')[3] ?? ''}`
    return id in GUIDES ? id : 'Modules'
  }
  if (pathname.startsWith('/system/settings')) return 'Settings'
  if (pathname.startsWith('/profile')) return 'Profile'
  if (pathname.startsWith('/help')) return 'About'
  if (pathname.startsWith('/clients')) return 'Clients'
  if (pathname.startsWith('/catalog/products')) return 'Products'
  if (pathname.startsWith('/catalog/constructor')) return 'Constructor'
  if (pathname.startsWith('/catalog/nomenclature')) return 'Nomenclature'
  if (pathname.startsWith('/workshop/equipment')) return 'Equipment'
  if (pathname.startsWith('/stock')) return 'Stock'
  if (pathname.startsWith('/admin/purge')) return 'Purge'
  return 'Layout'
}

/** the topic in the section «Довідка»; the program itself stands first there */
export const helpPath = (key: string) => (key === 'About' ? '/help' : `/help/${key}`)

/** topic of a process of the shop, /help/p-<id> */
export const processKey = (id: string) => `p-${id}`

/** Topics of the section in the order of the menu. */
export const HELP_GROUPS: Array<{ label: string; keys: string[] }> = [
  { label: 'Сценарії', keys: Object.keys(SCENARIOS) },
  { label: 'Початок', keys: ['Login', 'Layout'] },
  { label: 'Робота', keys: ['Dashboard', 'Chat', 'Orders', 'Order-New', 'Calc', 'Order-Detail', 'History', 'Related', 'Print', 'Merged', 'Cash', 'Bank'] },
  { label: 'Аналітика', keys: ['Analytics', 'Distribution'] },
  { label: 'Каталоги', keys: ['Products', 'Constructor', 'Nomenclature', 'Clients', 'Contracts'] },
  { label: 'Цех', keys: ['Preflight', 'Imposition', 'Schedule', 'Equipment', 'Stock'] },
  { label: 'Модулі', keys: Object.keys(GUIDES) },
  { label: 'Система', keys: ['Profile', 'Companies', 'Branches', 'Employees', 'Modules', 'Settings', 'Purge'] },
]
