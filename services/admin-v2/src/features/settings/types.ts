// «Налаштування»: printing, messages, discounts, rates, dictionaries (docs/admin-design/specs/37-settings.md).

export type Paper = 'a4' | 'label60x40' | 'label80x80' | 'label100x100' | 'roll58'
export interface Printer {
  id: string
  name: string
  papers: Paper[]
}
export type FormKey = 'invoice' | 'waybill' | 'ttn' | 'reconciliation' | 'label' | 'marking100' | 'receipt'
export interface FormPrint {
  printerId: string | null
  copies: number
  /** print without the dialog; needs the print agent on the computer */
  auto: boolean
}
/** printers and forms of one branch: GET, PUT /print-settings?branchId= */
export interface PrintSettings {
  branchId: string
  /** the print agent is connected: a browser itself cannot choose a printer */
  agent: boolean
  printers: Printer[]
  forms: Record<FormKey, FormPrint>
}

export type MessageEvent = 'accepted' | 'paid' | 'readyPickup' | 'readyDelivery' | 'shipped' | 'canceled'
export type MessageMode = 'auto' | 'manual' | 'off'
export type MessageVar = 'client' | 'order' | 'sum' | 'ready' | 'ttn' | 'address' | 'hours' | 'map' | 'items' | 'delivery' | 'pay'
export interface MessageTemplate {
  event: MessageEvent
  mode: MessageMode
  text: string
}
export type SpareChannel = 'email' | 'sms'
export interface MessageSettings {
  templates: MessageTemplate[]
  /** «last» — the channel of the last contact */
  first: 'last' | SpareChannel
  spare: SpareChannel
  from: string
  till: string
}
export type MessageChannel = 'telegram' | 'whatsapp' | 'viber' | 'instagram' | SpareChannel
/** the text of an event for one order and where it can be sent */
export interface OrderMessage {
  mode: MessageMode
  text: string
  channel: MessageChannel | null
  channels: Array<{ channel: MessageChannel; address: string }>
}
/** «Надіслати клієнту»: when the order went to the client */
export interface OrderSend {
  at: string
  author: string
  channel: MessageChannel
  address: string
}
export interface OrderConfirmation extends OrderMessage {
  client: string
  /** the last sending */
  sent: OrderSend | null
  /** the order is not the same as it was then */
  changed: boolean
}

export interface DiscountSettings {
  managerItemPct: number
  managerOrderPct: number
}

export type RateCurrency = 'EUR' | 'USD'
export type Rates = Record<RateCurrency, number>
export interface RateRule {
  mode: 'manual' | 'daily'
  /** added to the rate of the National Bank, % */
  reservePct: number
}
export interface ExchangeRates extends RateRule {
  rates: Rates
  /** null — the National Bank has not answered yet */
  nbu: { date: string; rates: Rates } | null
  history: Array<{ at: string; rates: Rates; author: string }>
}
export interface RatesPreview {
  items: number
  itemsTotal: number
  options: number
  optionsTotal: number
}

export type DictionaryKey = 'suppliers' | 'cancelReasons' | 'backReasons' | 'reprintReasons' | 'refundReasons'
export interface DictionaryRow {
  id: string
  name: string
  /** in how many positions it stands; such a row cannot be deleted */
  used: number
}
export type Dictionaries = Record<DictionaryKey, DictionaryRow[]>
