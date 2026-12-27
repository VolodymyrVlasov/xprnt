/** Help topic of a route (GET /help/{route} on the backend; here — the extracted boards). */
export function helpKeyFor(pathname: string): string {
  if (pathname.startsWith('/login')) return 'Login'
  if (pathname === '/orders/new') return 'Order-New'
  if (/^\/orders\/[^/]+\/history$/.test(pathname) || /^\/(preflight|imposition)\//.test(pathname)) return 'History'
  if (/^\/orders\/[^/]+\/documents$/.test(pathname)) return 'Related'
  if (/^\/orders\/[^/]+$/.test(pathname)) return 'Order-Detail'
  if (pathname.startsWith('/orders')) return 'Orders'
  if (pathname.startsWith('/dashboard')) return 'Dashboard'
  if (pathname.startsWith('/analytics') || pathname.startsWith('/production/schedule')) return 'Analytics'
  if (pathname.startsWith('/notifications')) return 'Notif'
  if (pathname.startsWith('/clients')) return 'Clients'
  if (pathname.startsWith('/catalog/products')) return 'Products'
  if (pathname.startsWith('/catalog/constructor')) return 'Constructor'
  if (pathname.startsWith('/catalog/nomenclature')) return 'Nomenclature'
  if (pathname.startsWith('/workshop/equipment')) return 'Equipment'
  if (pathname.startsWith('/admin/purge')) return 'Purge'
  return 'Layout'
}
