/** where «Закрити» leads: a document to its journal, a journal and everything else to the dashboard */
const DOCUMENTS: [RegExp, string | ((m: RegExpMatchArray) => string)][] = [
  [/^\/orders\/([^/]+)\/(history|documents)$/, (m) => `/orders/${m[1]}`],
  [/^\/orders\/(new|[^/]+|baf\/[^/]+)$/, '/orders'],
  [/^\/preflight\/[^/]+$/, '/production/preflight'],
  [/^\/imposition\/[^/]+$/, '/production/imposition'],
  [/^\/catalog\/constructor\/garments\/[^/]+$/, '/catalog/constructor/garments'],
  [/^\/catalog\/constructor\/(?!garments$)[^/]+$/, '/catalog/constructor'],
  [/^\/catalog\/nomenclature\/[^/]+$/, '/catalog/nomenclature'],
  [/^\/catalog\/products\/[^/]+(\/price)?$/, '/catalog/products'],
  [/^\/cash\/(?!(receipts|shifts)$)[^/]+$/, '/cash/receipts'],
  [/^\/bank\/(?!accounts$)[^/]+$/, '/bank'],
  [/^\/system\/(companies|branches|employees|modules)\/[^/]+$/, (m) => `/system/${m[1]}`],
  [/^\/system\/settings\/contracts\/.+$/, '/system/settings/contracts'],
  [/^\/workshop\/equipment\/[^/]+$/, '/workshop/equipment'],
  [/^\/analytics\/finance\/distribution\/[^/]+$/, '/analytics/finance/distribution'],
  [/^\/stock\/(receipts|transfers|counts)\/[^/]+$/, '/stock'],
  [/^\/super-orders\/[^/]+$/, '/super-orders'],
  [/^\/clients\/contracts\/([^/]+)\/text$/, (m) => `/clients/contracts/${m[1]}`],
  [/^\/clients\/contracts\/[^/]+$/, '/clients/contracts'],
  [/^\/clients\/(new|(contacts|companies)\/[^/]+)$/, '/clients'],
]

/** null — there is nowhere to close to */
export function closeTarget(pathname: string): string | null {
  if (pathname === '/dashboard' || pathname === '/forbidden') return null
  for (const [re, to] of DOCUMENTS) {
    const m = pathname.match(re)
    if (m) return typeof to === 'string' ? to : to(m)
  }
  return '/dashboard'
}
