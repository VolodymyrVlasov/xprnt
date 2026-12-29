/** ТТН of Nova Poshta (docs/admin-design/specs/36-shipments.md). The backend: order-service src/schemas/shipment.py. */

export type PointKind = 'branch' | 'locker' | 'address'
export type Payer = 'recipient' | 'sender'
/** `courier` — handed to a courier of Nova Poshta, nothing changes any more */
export type ShipmentState = 'created' | 'sent' | 'transit' | 'arrived' | 'courier' | 'received' | 'refused'

export interface Seat {
  /** kg */
  weight: number
  /** cm */
  length: number
  width: number
  height: number
}

/** what the form sends */
export interface ShipmentInput {
  recipient: string
  phone: string
  kind: PointKind
  city: string
  /** branch or parcel locker, as in the directory of Nova Poshta */
  point: string
  street: string
  house: string
  flat: string
  seats: Seat[]
  /** ₴ */
  declared: number
  payer: Payer
  description: string
  senderCity: string
  senderPoint: string
  /** yyyy-MM-dd */
  date: string
}

export interface Shipment extends ShipmentInput {
  ttn: string
  /** the own company it was made for */
  senderName: string
  state: ShipmentState
  createdAt: string
  cost: number
  /** yyyy-MM-dd; Nova Poshta does not always tell it */
  eta: string | null
  /** the last words of Nova Poshta about the parcel */
  track?: { text: string; at: string } | null
}

export interface ShipmentView {
  orderNumber: string
  senderName: string
  /** the points parcels usually go from, the default one first */
  senderPoints: string[]
  shipment: Shipment | null
  /** a new ТТН, filled from the order and the settings */
  draft: ShipmentInput
  /** why a ТТН cannot be created */
  blocked: string | null
  /** not paid, and the payer has no contract */
  unpaid: boolean
  /** what may still change; without it the state decides (samples) */
  scope?: 'all' | 'none'
}

export interface Quote {
  cost: number
  eta: string | null
}

export interface ShipmentLabel {
  orderNumber: string
  shipment: Shipment
}

export interface NpConnection {
  /** the key itself never comes back */
  keyEnd: string
  contact: string
  phone: string
  city: string
  point: string
  /** a parcel locker to send from; empty — none */
  locker: string
}

export type NewNpConnection = Omit<NpConnection, 'keyEnd'> & { key: string }

export interface ShipmentDefaults extends Seat {
  /** own company that sends the parcels of all orders */
  senderId: string
  payer: Payer
  description: string
}

export interface DeliverySettings {
  /** own company id → connection */
  connections: Record<string, NpConnection>
  defaults: ShipmentDefaults
}
