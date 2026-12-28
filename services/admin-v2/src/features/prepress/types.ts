import type { Tech } from '@/features/constructor/types'
import type { CursorPage } from '@/types'
import type { ImpositionReport, PreflightCheck } from '@/types/orderDoc'

/**
 * «Префлайт» and «Імпозинг» (specs/41-prepress.md, boards Pre-*, Imp-*). Mock contract — to be confirmed with the backend.
 * Both are done by a module of «Налаштування → Модулі»: the screens only show its answer and send parameters.
 */

/** approved — an error a person has accepted, it counts as passed */
export type PreflightState = 'error' | 'warn' | 'ok' | 'approved'
export interface Approval {
  by: string
  at: string
  reason: string
}
/** the order line a check or a layout belongs to */
export interface PrepressItem {
  /** «W-2480-1»: the address of the report */
  id: string
  order: string
  client: string
  item: string
  qty: number
  unit: string
}
export interface PreflightRow extends PrepressItem {
  file: string
  profile: string
  checkedAt: string
  state: PreflightState
  /** checks that did not pass, errors first */
  issues: PreflightCheck[]
  approved: Approval | null
  /** the file may be replaced, checked and approved until printing starts */
  open: boolean
}
export type PreflightTab = 'errors' | 'warnings' | 'all'
export interface PreflightPage extends CursorPage<PreflightRow> {
  counts: { errors: number; warnings: number }
  profiles: Array<{ name: string; count: number }>
}
export interface PreflightProfile {
  /** null — the base profile, for lines that are not in the constructor */
  productId: string | null
  name: string
  tech: Tech
}

/** waiting — the layout has a preflight error nobody has solved */
export type ImpositionState = 'ready' | 'error' | 'waiting'
export type Turn = 'auto' | 'straight' | 'turned'
export interface ImpositionParams {
  sheetId: string
  gapMm: number
  turn: Turn
  /** spare sheets */
  overs: number
}
export interface SheetFormat {
  id: string
  name: string
  w: number
  h: number
}
export type SheetLayout = Pick<ImpositionReport, 'sheet' | 'printable' | 'item_size' | 'bleed' | 'gap' | 'layout' | 'per_sheet' | 'sheets' | 'overs' | 'utilization' | 'round'>
export interface ImpositionRow extends PrepressItem {
  deadline: string | null
  machine: string
  sheet: SheetFormat
  state: ImpositionState
  /** why there is no layout */
  problem: string | null
  layout: SheetLayout | null
  open: boolean
}
export type ImpositionTab = 'queue' | 'attention' | 'all'
export interface ImpositionPage extends CursorPage<ImpositionRow> {
  counts: { queue: number; attention: number }
  machines: string[]
  sheets: SheetFormat[]
}
/** what the window «Параметри розкладки» works with */
export interface ImpositionSetup {
  row: ImpositionRow
  params: ImpositionParams
  /** from the product in the constructor */
  defaults: ImpositionParams
  sheets: SheetFormat[]
  /** sheets the calculator counted for the price */
  calcSheets: number
}
