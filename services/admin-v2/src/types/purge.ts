import type { OrderStatus } from './index'

/** System → Видалення обʼєктів (specs/22-purge). Mock contract — to be confirmed with the backend. */
export type PurgeType = 'orders' | 'products' | 'nomenclature' | 'clients' | 'employees' | 'documents'

export interface PurgeRow {
  id: string
  /** number or name */
  number: string
  title: string
  created_at: string
  status: OrderStatus | null
  /** «1 коментар, 1 макет», «Фіскальний чек», «Входить у ЗВ-0019» */
  links: string
  /** reason the object cannot be deleted; null = can be deleted */
  blocked: string | null
  /** what goes along with it (comments, layouts with sizes, form drafts) */
  removes: string[]
}

export interface TrashItem {
  id: string
  type: PurgeType
  number: string
  title: string
  deleted_at: string
  by: string
  reason: string
  /** restore source (orders) */
  snapshot: unknown
  purge_at?: string
}

export interface PurgeLogEntry {
  at: string
  by: string
  action: 'trash' | 'restore' | 'destroy'
  type: PurgeType
  number: string
  reason: string
}
