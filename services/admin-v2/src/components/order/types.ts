/**
 * Order line item shared by the new-order form, the future order document and the calculator
 * (prompt 3 produces OrderItem values from the product constructor).
 */
import type { ItemWork } from '@/features/production/types'
import type { Consumption } from '@/features/stock/types'

export interface OrderItemMaterial {
  name: string
  /** «3,42 м²», «42 арк. SRA3», «1 000 шт» */
  qty: string
}

export interface OrderItemFiles {
  /** customer layout file name, null = not uploaded */
  layout: string | null
  layoutUrl?: string
  imposition: string | null
  /** goods from Product Designer: what the design prints on */
  design?: string | null
  /** originals by sides; `name` gets the number of the order when it is saved: «O-0943_1_Перед_logo.pdf» */
  layouts?: { label: string; original: string; name: string; id?: string }[]
  /** the file for printing, made by the backend from the originals and the design */
  print?: { label: string; name: string | null }
  /** only when the product needs it (plotter / die cutting); undefined = not applicable */
  cutting?: string | null
  map?: string | null
}

export interface OrderItem {
  id: string
  /** «Наліпка кругла, плівка біла глянцева» */
  name: string
  /** short params line: «Ø 50 мм · 4+0 · ламінація матова · плотерна порізка» */
  params: string
  qty: number
  /** «шт», «арк.» */
  unit: string
  /** line total, UAH (price snapshot at calculation time) */
  price: number
  /** manual discount of the line, UAH (set in the calculator) */
  discount: number
  /** state line: only ✓ / ✗ (logic/08) */
  layoutOk: boolean
  preflightOk: boolean
  imposeOk: boolean
  /** printed on sheets, so there is a layout to make; the sample orders do not say it */
  onSheets?: boolean
  materials: OrderItemMaterial[]
  /** the same materials by the ids of the nomenclature: the reserve and the write-off of the stock */
  consumption?: Consumption[]
  files: OrderItemFiles
  /** normative production time, minutes (deadline mega-menu «Орієнтовний час виготовлення») */
  minutes: number
  /** the operations of the plan of the workshop (features/production) */
  work?: ItemWork | null
  /** product / calculator reference for «Редагувати» (prompt 3) */
  productId?: string
  /** raw calculator parameters to reopen the calculator with (prompt 3) */
  config?: Record<string, unknown>
}
