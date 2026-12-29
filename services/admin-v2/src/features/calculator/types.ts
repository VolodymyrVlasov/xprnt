import type { CalcValues, CalculateResponse } from '@/features/constructor/types'

/** POST /products/{id}/preflight: the fast check right after the upload */
export interface PreflightResult {
  ok: boolean
  dpi: number
  colorModel: string
  contour: boolean | null
  pages: number
  sizeMb: number
  dims: string
  warnings: string[]
}
export interface LayoutFile {
  name: string
  size: number
  preflight: PreflightResult | null
  /** the stored file */
  id?: string
  url?: string
}
export interface Discount {
  value: number
  reason: string
}
export interface VdpFile {
  name: string
  records: number
}
/** What is stored in OrderItem.config so «Редагувати» reopens step ② with the same values. */
export interface ItemCalcConfig {
  values: CalcValues
  discount: Discount
  files: LayoutFile[]
  vdpFile: VdpFile | null
  /** the calculation the line was sold with: an order in production shows it instead of today's prices */
  calc?: CalculateResponse
}
