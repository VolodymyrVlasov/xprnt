/**
 * Product constructor + calculator types (logic/12-constructor.md, logic/11-calculator.md).
 * Mock contract — to be confirmed with backend (catalog lives in order-service, pricing in calculator-service).
 */

export type TemplateId = 'sheet' | 'multipage' | 'sticker' | 'wide' | 'tshirt' | 'mug' | 'canvas'

export type ProductStatus = 'draft' | 'enabled' | 'disabled' | 'archived'

export type ParamType = 'size' | 'material' | 'print' | 'chroma' | 'coating' | 'cut' | 'post' | 'qty' | 'sets' | 'pages'

export interface CatalogTemplate {
  id: TemplateId
  name: string
  /** «листівки, візитки, флаєри» */
  examples: string
  /** default parameter set (order = order in the calculator) */
  params: ParamType[]
  /** parameters that must stay for this template */
  required: ParamType[]
}

export interface CatalogCategory {
  id: string
  name: string
  template: TemplateId
}

// ---------------------------------------------------------------- nomenclature

export interface PrintTech {
  id: string
  name: string
  /** ₴ per m² (area templates) or per side of SRA3 sheet (sheet templates) */
  rate: number
}

export interface Chroma {
  id: string
  name: string
  /** printed sides: 4+4 → 2 */
  sides: 1 | 2
}

export interface MaterialTech {
  tech: string
  chromas: string[]
  /** default technology of this material («за замовч. у номенклатурі») */
  default?: boolean
}

export interface Material {
  id: string
  name: string
  group: string
  unit: 'м²' | 'арк.' | 'шт'
  /** ₴ per unit */
  price: number
  stock: number
  /** «мало» below this */
  low: number
  /** compatibility: print technologies / chromaticity group */
  techs: MaterialTech[]
  /** compatibility: coating group */
  coatings: string[]
  /** thickness, µm (selection conditions) */
  thickness?: number
}

export interface Operation {
  id: string
  name: string
  sub: string
  /** ₴ per m² / per sheet / per piece (see `per`) */
  rate: number
  per: 'm2' | 'sheet' | 'pcs' | 'line' | 'hole'
  /** templates the operation is compatible with (undefined = all) */
  templates?: TemplateId[]
  /** per-operation quantity entered in the calculator */
  qtyParam?: { label: string; min: number; max: number; default: number }
  /** needs a die (Die-cut) */
  needsStamp?: boolean
}

export interface Nomenclature {
  groups: string[]
  materials: Material[]
  techs: PrintTech[]
  chromas: Chroma[]
  coatings: Operation[]
  cuts: Operation[]
  posts: Operation[]
  stamps: Array<{ id: string; name: string }>
}

// ---------------------------------------------------------------- product parameters

export type SizeShape = 'circle' | 'rect' | 'contour'

export interface SizeParam {
  id: string
  type: 'size'
  shape: SizeShape
  input: 'diameter' | 'radius'
  min: number | null
  max: number | null
  step: number
  /** frequent sizes, mm: [d] for circles, [w, h] for rectangles */
  frequent: number[][]
  defaultIdx: number
}

export interface MaterialCondition {
  field: 'thickness'
  op: '>=' | '<='
  value: number
}

export interface MaterialParam {
  id: string
  type: 'material'
  groups: string[]
  conditions: MaterialCondition[]
  inStockOnly: boolean
  showStock: boolean
  defaultId: string | null
}

export interface PrintParam {
  id: string
  type: 'print'
  /** technologies switched off for this product */
  disabled: string[]
}

export interface ChromaParam {
  id: string
  type: 'chroma'
  /** `${tech}:${chroma}` switched off */
  disabled: string[]
}

export interface ChoiceParam {
  id: string
  type: 'coating' | 'cut'
  allowed: string[]
  defaultId: string | null
  /** Die-cut stamp */
  stampId?: string | null
}

export interface PostParam {
  id: string
  type: 'post'
  allowed: string[]
  defaults: string[]
}

export interface QtyParam {
  id: string
  type: 'qty'
  presets: number[]
  defaultQty: number
  min: number
  step: number
}

export interface SetsParam {
  id: string
  type: 'sets'
  min: number
  max: number
}

export interface PagesParam {
  id: string
  type: 'pages'
  presets: number[]
  defaultPages: number
}

export type ProductParam = SizeParam | MaterialParam | PrintParam | ChromaParam | ChoiceParam | PostParam | QtyParam | SetsParam | PagesParam

export interface ProductCustomization {
  vdp: { on: boolean; formats: Array<'csv' | 'xlsx'>; qtyFromRecords: boolean }
  manualImpose: { on: boolean }
  numbering: { on: boolean }
  multiLayouts: { on: boolean }
}

export interface ProductTech {
  bleed: number | null
  safe: number | null
  dpi: number | null
  colorModel: 'cmyk' | 'rgb'
  formats: Array<'PDF' | 'TIFF' | 'JPG' | 'PNG'>
  pagesPerFile: 'one-per-set' | 'all-in-one'
  cutLayer: string
  whiteLayer: string
  tac: number | null
  fontsOutlined: boolean
  gap: number
  makeready: number
  waste: number
  minSum: number
  rounding: 0.01 | 0.1 | 1
}

export interface CatalogProduct {
  id: string
  name: string
  templateId: TemplateId
  categoryId: string
  status: ProductStatus
  /** «Калькулятор» switch (true only together with status «enabled») */
  calculator: boolean
  params: ProductParam[]
  custom: ProductCustomization
  tech: ProductTech
  updatedAt: string
  updatedBy: string
}

export interface ProductListItem extends Pick<CatalogProduct, 'id' | 'name' | 'templateId' | 'categoryId' | 'status' | 'calculator' | 'updatedAt' | 'updatedBy'> {
  paramsCount: number
  /** calculator showcase: «від … ₴/шт» */
  fromPrice: number | null
  fromUnit: string
}

export interface ValidationIssue {
  /** parameter to open (null → a tab) */
  paramId: string | null
  tab: 'params' | 'custom' | 'tech'
  text: string
}

export interface ValidationResult {
  errors: ValidationIssue[]
  warnings: ValidationIssue[]
}

// ---------------------------------------------------------------- calculator

/** Calculator configuration of one item (sent to POST /calculator/calculate). */
export interface CalcConfig {
  size: { diameter: number | null; radius: number | null; width: number | null; height: number | null }
  materialProductId: string | null
  printTechnologyId: string | null
  chromaticityId: string | null
  coatingProductId: string | null
  cutTypeId: string | null
  postOperations: Array<{ id: string; qty: number }>
  quantity: number
  sets: number
  pages: number | null
  vdp: boolean
  manualImposeQty: number
  /** manual line discount, ₴ (manager / admin, with a reason) */
  discount: number
  discountReason: string
}

export interface CalcRequest extends CalcConfig {
  productId: string
  /** unsaved product from the constructor editor (live preview) */
  product?: CatalogProduct
}

export interface BreakdownLine {
  label: string
  /** «3,42 м²», «42 арк. А3» */
  sub: string
  amount: number
  /** material / operation id (products snapshot) */
  refId?: string
}

/**
 * calculator-service CartItemDraft (PROJECT_MAP_calculator-service.md) + `products` snapshot extension.
 */
export interface CartItemDraft {
  categoryId: string
  cartItemType: 'configured'
  name: string
  shortName: string
  amount: number
  totalPrice: string
  pricedAt: string
  /** extension: components snapshot (prices at calculation time) */
  products: Array<{ productId: string; name: string; amount: number; unit: string; totalPrice: string }>
}

export interface CalcResponse {
  cartItemDraft: CartItemDraft
  // extensions used by the UI
  subtotal: number
  autoDiscount: number
  discount: number
  totalPrice: number
  unitPrice: number
  breakdown: BreakdownLine[]
  minutes: number
  /** size incl. bleed, mm — for the layout requirements */
  bleedSize: string
  /** «105 × 148 мм · 4+4 · УФ-лак · гільйотина» */
  params: string
  /** materials & operations for the order item tree */
  materials: Array<{ name: string; qty: string }>
}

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
