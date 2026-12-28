import type { ShipmentState } from '@/features/shipments/types'
import type { OrderStatus, PaymentStatus } from '@/types'

/** Global search over everything the role may open. Mock contract: GET /search?q&limit */
export interface ClientHit {
  id: string
  kind: 'contacts' | 'companies'
  name: string
  /** contact of a company, phone, code */
  sub: string
  orders: number
  lastOrderAt: string | null
  /** null — the role sees no prices */
  sum: number | null
}
export interface OrderHit {
  id: string
  number: string
  date: string
  client: string
  summary: string
  total: number | null
  /** null — an old order of BAF, `state` is what it had there */
  status: OrderStatus | null
  payment: PaymentStatus | null
  state: string
  deadline: string | null
}
export interface ShipmentHit {
  ttn: string
  order: string
  recipient: string
  place: string
  state: ShipmentState
}
export interface ProductHit {
  id: string
  name: string
}
export interface Hits<T> {
  total: number
  items: T[]
}
export interface SearchResult {
  clients: Hits<ClientHit>
  orders: Hits<OrderHit>
  shipments: Hits<ShipmentHit>
  products: Hits<ProductHit>
}
export type SearchSection = keyof SearchResult

/** results open from this many characters */
export const MIN_CHARS = 4
/** where the search was opened from */
export interface SearchFrom {
  title: string
}
