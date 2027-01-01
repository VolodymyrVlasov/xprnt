/**
 * /references/* go with the orders: before that the orders, cash and forms of the prototype keep the sample branches and
 * companies.
 *
 * Endpoints of the sections that already work with the real order-service (VITE_REAL_API): their mocks are taken out.
 */
import type { RequestHandler } from 'msw'

import { REAL_CATALOG, REAL_CHATS, REAL_CLIENTS, REAL_DELIVERY, REAL_HELP, REAL_LAYOUTS, REAL_MONEY, REAL_ORDERS, REAL_PEOPLE, REAL_PRODUCTS } from '@/lib/env'

const PEOPLE = ['/auth/', '/users/me$', '/users/me/(access|password|sessions)', '/employees', '/work-schedules', '/shifts/', '/branches', '/own-companies', '/system/permissions$']
const CATALOG = ['/nomenclature', '/equipment', '/suppliers$', '/settings/fx$', '/exchange-rates', '/dictionaries$', '/files/']
/** the check of a layout (/products/:id/preflight) stays a sample until the step «files» */
const PRODUCTS = ['/product-templates$', '/catalog/categories$', '/products$', '/products/(facets|sources|files|:id)$', '/products/:id/(history|status|duplicate|validate|calculate|calculation/preview)$']

const CLIENTS = /\/api\/v1(\/(contacts|companies|members|clients)$|\/(contacts|companies)\/(:id|:id\/roles|duplicates|merge)$|\/clients\/(count|search|suppliers)$|\/clients\/:kind\/|\/users\/me\/client-tabs$)/

/** documents to the chat come with their step: /documents/:kind/send stays */
const ORDERS = [
  '/orders/?$', '/orders/(count|facets|transitions|participants/search|ready-for-pickup|bulk-status|comments)$', '/orders/:\\w+$',
  '/orders/:\\w+/(status|items|items/:\\w+|accept|comments|repeat|reprint|history|related|message|notify|confirmation|confirmation/copied|money|returnable|payments|payments/check|documents)$',
  '/payments/:id/cancel$', '/users/me/order-tabs$', '/users/me/table-settings/orders$', '/dashboard/attention$', '/print-forms/(documents|issued|reconciliation)$',
  '/references/(organizations|branches|delivery-types|payment-types)$',
  // counted from the orders and their money
  '/analytics/', '/users/me/dashboard$',
  // «Розподіл коштів»
  '/finance/',
  // the queue is made of the orders, and the deadline of an order comes from the queue
  // messages to clients that wait 30 seconds, and documents to print
  '/outbox$',
  '/production/(plan|ready|settings|tasks/:id)$', '/work-ops$',
  // an order reserves its material and writes it off at «Готово»
  '/stock/',
  // old orders of BAF are made new, the search finds them and everything else
  '/baf/', '/search$',
  // a contract decides whether an order may start unpaid and in which super-order it is collected
  '/contracts', '/contract-(files|settings|templates)', '/offer(/|$)', '/contacts/:id/offer-acceptances$', '/super-orders',
]

/** ТТН of Nova Poshta */
const DELIVERY = ['/orders/:\\w+/shipment(/number)?$', '/shipments/', '/delivery-settings(/|$)', '/references/np-(cities|warehouses|streets)$']
/** «Чати» and the bell; the demo message of a client goes too */
const CHATS = ['/chats(/|$)', '/notifications', '/__demo/client-message$']
/** Product Designer, «Лекала», «Префлайт» and «Імпозинг» */
const LAYOUTS = ['/designs/', '/garment-templates', '/modules/:id/run$', '/preflight(/|$)', '/imposition(/|$)']
const HELP = ['/help/']
const MONEY = ['/fiscal/', '/pos/', '/bank/', '/payment-settings', '/orders/:\\w+/(return|pay-link)$', '/print-forms/receipts/']

const answers = (paths: string[]) => {
  const re = new RegExp(`/api/v1(${paths.join('|')})`)
  return (h: RequestHandler) => re.test(String((h.info as { path?: unknown }).path))
}
export const isPeople = answers(PEOPLE)
export const isCatalog = answers(CATALOG)
export const isProducts = answers(PRODUCTS)
export const isClients = (h: RequestHandler) => CLIENTS.test(String((h.info as { path?: unknown }).path))
export const isOrders = answers(ORDERS)
export const isDelivery = answers(DELIVERY)
export const isMoney = answers(MONEY)
export const isChats = answers(CHATS)
export const isLayouts = answers(LAYOUTS)
export const isHelp = answers(HELP)
export const withoutReal = (all: RequestHandler[]) =>
  all.filter((h) => !(REAL_PEOPLE && isPeople(h)) && !(REAL_CLIENTS && isClients(h)) && !(REAL_CATALOG && isCatalog(h)) && !(REAL_PRODUCTS && isProducts(h)) && !(REAL_ORDERS && isOrders(h)) && !(REAL_MONEY && isMoney(h)) && !(REAL_DELIVERY && isDelivery(h)) && !(REAL_CHATS && isChats(h)) && !(REAL_LAYOUTS && isLayouts(h)) && !(REAL_HELP && isHelp(h)))

/** the role in a token of order-service: the mocks answer it as the demo user of the same role */
export function roleOfJwt(auth: string | null): string | null {
  const body = auth?.match(/^Bearer [\w-]+\.([\w-]+)\.[\w-]+$/)?.[1]
  if (!body) return null
  try {
    return (JSON.parse(atob(body.replace(/-/g, '+').replace(/_/g, '/'))) as { role?: string }).role ?? null
  } catch {
    return null
  }
}
