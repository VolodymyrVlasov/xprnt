/**
 * Product constructor (docs/admin-design/specs/16-cnst.md, «API» lines). Mock contract — camelCase,
 * ours until the catalog backend publishes its schema. A template is only a starting point: changing
 * a template never changes existing products.
 */
import type { CalcIssue, ResultRow } from '@/lib/calculation'
import type { TemplateKey } from '@/lib/calculation/templates'
import type { Carrier, Finishing, RollParams, Unit } from '@/features/nomenclature/types'
import type { EquipmentStatus, LengthUnits, Margins } from '@/features/equipment/types'

export type { TemplateKey }

export type ProductStatus = 'draft' | 'enabled' | 'disabled'

/** each type at most once per product; array order = field order in the calculator */
export type ParamType =
  | 'size'
  | 'material'
  | 'print'
  | 'cut'
  | 'coating'
  | 'post'
  | 'custom'
  | 'quantity'
  | 'sets'
  | 'cover'
  | 'block'
  | 'insert'
  | 'binding'
  | 'shirt'
  | 'places'
  | 'stretch'
  | 'fixing'
  | 'cup'

export interface Range {
  min: number
  max: number
  step: number
}

// ---------------------------------------------------------------- size
export type SizeKey = 'width' | 'height' | 'diameter' | 'radius'
export interface SizeField extends Range {
  enabled: boolean
}
export interface SizePreset {
  name: string
  width: number
  height: number
  diameter: number
  radius: number
}
export interface SizeParam {
  type: 'size'
  fields: Record<SizeKey, SizeField>
  presets: SizePreset[]
  /** index in presets */
  defaultPreset: number | null
  allowCustom: boolean
}

// ---------------------------------------------------------------- nomenclature groups
/** A nomenclature group; exclusions are stored, so new items of the group appear enabled. */
export interface GroupRef {
  groupId: string
  excludedItemIds: number[]
}

export interface MaterialConfig {
  /** array order = order in the calculator list */
  groups: GroupRef[]
  defaultItemId: number | null
  onlyInStock: boolean
  showStock: boolean
}
export interface MaterialParam extends MaterialConfig {
  type: 'material'
}

/** Print / cut: options derived from the finishing of the selected materials; key = option name. */
export interface OptionsConfig {
  disabledOptionKeys: string[]
  order: string[]
  defaultOptionKey: string | null
  required: boolean
}
export interface PrintParam extends OptionsConfig {
  type: 'print'
}
export interface CutParam extends OptionsConfig {
  type: 'cut'
}

/** Coating: items of the coating groups bound to the selected materials. */
export interface CoatingConfig {
  disabledItemIds: number[]
  /** chip order (invented: the boards show ⋮⋮, the spec API has no field for it) */
  order: number[]
  allowDifferentSides: boolean
  defaultItemId: number | null
}
export interface CoatingParam extends CoatingConfig {
  type: 'coating'
}

export type Per = 'item' | 'sheet' | 'order'
export interface WorkGroup extends GroupRef {
  defaultItemId: number | null
  per: Per
  askCount: boolean
  maxCount: number
  defaultCount: number
  /** customisation: CSV / XLSX data file on the «Макети» step */
  dataFile: boolean
}
export interface PostParam {
  type: 'post'
  groups: WorkGroup[]
}
export interface CustomParam {
  type: 'custom'
  groups: WorkGroup[]
}

export interface MultiRun {
  enabled: boolean
  presets: number[]
}
export interface QuantityParam extends Range {
  type: 'quantity'
  default: number
  multiRun: MultiRun
}
/** «Комплекти»; in the booklet it is «Тираж» with the full quantity panel */
export interface SetsParam extends Range {
  type: 'sets'
  default: number
  multiRun: MultiRun
}

export type PartKey = 'cover' | 'block' | 'insert'
export interface PartParam {
  type: PartKey
  optional: boolean
  pages: Range & { default: number }
  material: MaterialConfig
  print: OptionsConfig
  /** null — no coating in this part */
  coating: CoatingConfig | null
}

export type BindingType = 'staple' | 'glue' | 'spring'
export interface BindingItem {
  itemId: number
  enabled: boolean
  type: BindingType
  minPages: number
  maxPages: number
  multiple: number
}
export interface BindingParam {
  type: 'binding'
  items: BindingItem[]
  defaultItemId: number | null
}

export type Placement = 'choice' | 'rows' | 'columns'
export interface VariantAttribute {
  key: string
  placement: Placement
  disabledValues: string[]
  default: string | null
}
/** «Футболка» / «Чашка»: items picked by the attributes of their group */
export interface VariantsParam {
  type: 'shirt' | 'cup'
  groups: GroupRef[]
  attributes: VariantAttribute[]
  /** cup: the item ✓ */
  defaultItemId: number | null
  /** cup: label of the group field when there are several groups («Обʼєм») */
  groupFieldName: string
}

export type PlaceKey = 'front' | 'back' | 'sleeveLeft' | 'sleeveRight'
export interface PlaceItem {
  key: PlaceKey
  enabled: boolean
  maxWidth: number
  maxHeight: number
}
export interface PlacePreset {
  name: string
  width: number
  height: number
}
export interface PlacesParam {
  type: 'places'
  items: PlaceItem[]
  presets: PlacePreset[]
  defaultKeys: PlaceKey[]
  defaultPreset: number | null
  allowCustom: boolean
}

export interface ToggleItem {
  itemId: number
  enabled: boolean
}
/** spec: frameItemIds[]; here frames carry enabled + a default, like fixing (Cnst-P-Stretch shows switches and ✓) */
export interface StretchParam {
  type: 'stretch'
  default: boolean
  wrapMm: number
  frames: ToggleItem[]
  defaultFrameId: number | null
}
export interface FixingParam {
  type: 'fixing'
  items: ToggleItem[]
  defaultItemId: number | null
}

export type Param =
  | SizeParam
  | MaterialParam
  | PrintParam
  | CutParam
  | CoatingParam
  | PostParam
  | CustomParam
  | QuantityParam
  | SetsParam
  | PartParam
  | BindingParam
  | VariantsParam
  | PlacesParam
  | StretchParam
  | FixingParam

/** The param kind for a type; works for kinds that cover several types (parts, variants). */
export type ParamOf<T extends ParamType> = Param extends infer P ? (P extends { type: infer K } ? (T extends K ? P : never) : never) : never

// ---------------------------------------------------------------- test values (as in the calculator)
export interface PartValues {
  enabled: boolean
  pages: number
  materialId: number | null
  printKey: string | null
  coatingFrontId: number | null
  coatingBackId: number | null
}
export interface WorkValue {
  itemId: number | null
  count: number
}
export interface CalcValues {
  size?: { preset: number | null; width: number; height: number; diameter: number; radius: number }
  materialId?: number | null
  printKey?: string | null
  cutKey?: string | null
  coatingFrontId?: number | null
  coatingBackId?: number | null
  /** group id → selected item */
  post?: Record<string, WorkValue>
  custom?: Record<string, WorkValue>
  quantity?: number
  sets?: number
  parts?: Partial<Record<PartKey, PartValues>>
  bindingId?: number | null
  /** «choice» attribute → value; size table: item id → quantity */
  shirt?: { choice: Record<string, string>; cells: Record<string, number> }
  cup?: { groupId: string | null; itemId: number | null }
  places?: { key: PlaceKey; width: number; height: number }[]
  stretch?: boolean
  frameId?: number | null
  fixingId?: number | null
}

// ---------------------------------------------------------------- calculation
export interface Extra {
  /** variable name: Latin, unique, not reserved; the same name is a field of `result` */
  name: string
  itemId: number | null
}
export interface Example {
  id: string
  label: string
  values: CalcValues
  /** expected price, entered by hand */
  expected: number | null
  /** unit prices (field → ₴) used when the expected price was entered */
  prices: Record<string, number>
}
export interface Calculation {
  code: string
  isDefault: boolean
  extras: Extra[]
  examples: Example[]
}

// ---------------------------------------------------------------- tech
export type Fonts = 'outlinedOrEmbedded' | 'outlined' | 'embedded'
export type Orientation = 'any' | 'portrait' | 'landscape'
export type ColorModel = 'cmyk' | 'rgbToCmyk' | 'spot'
export type FileFormat = 'pdf' | 'tiff' | 'jpg' | 'png'
export type Requirement = 'safe' | 'tolerance' | 'dpi' | 'tac' | 'fonts' | 'orientation' | 'colorModel' | 'formats' | 'cutLayer' | 'whiteLayer'
export interface TechRule {
  id: string
  /** «print:CMYK 4+4», «cut:Kiss-cut», «coating:1950», «post:2101», «custom:2120» */
  optionKey: string
  requirement: Requirement
  value: string
  level: 'error' | 'warning'
}
export interface Tech {
  bleedMm: number
  gapMm: number
  makeready: number
  rotate: boolean
  safeMm: number
  sizeToleranceMm: number
  minDpi: number
  tacMax: number
  fonts: Fonts
  orientation: Orientation
  colorModels: ColorModel[]
  formats: FileFormat[]
  rules: TechRule[]
}

// ---------------------------------------------------------------- product
export interface Product {
  id: string
  name: string
  categoryId: string | null
  templateKey: TemplateKey | null
  description: string
  status: ProductStatus
  /** uploaded photo; replaces the icon */
  imageId: string | null
  /** icon from the set (PRODUCT_ICONS); null → the template icon */
  icon: string | null
  params: Param[]
  calculation: Calculation
  tech: Tech
  updatedAt: string
  updatedBy: string
}

/** GET /products/{id}: the product + URL of its photo */
export interface ProductDetail extends Product {
  imageUrl: string | null
}

export interface ProductRow {
  id: string
  name: string
  templateKey: TemplateKey
  categoryId: string | null
  status: ProductStatus
  icon: string | null
  imageUrl: string | null
  paramsCount: number
  updatedAt: string
  updatedBy: string
}

export interface ProductFacets {
  status: Record<ProductStatus, number>
  total: number
}

/** GET /product-templates — defaults a new product starts from */
export interface ProductTemplate {
  key: TemplateKey
  name: string
  params: Param[]
  calculation: Calculation
  tech: Tech
}

export interface Category {
  id: string
  name: string
}

// ---------------------------------------------------------------- validation
export type EditorTab = 'main' | 'params' | 'calc' | 'tech'
export interface Issue {
  text: string
  tab: EditorTab
  paramType?: ParamType
  line?: number
}
export interface ValidationResult {
  errors: Issue[]
  warnings: Issue[]
}

// ---------------------------------------------------------------- preview
export type ExampleStatus = 'ok' | 'prices' | 'mismatch' | 'error'
export interface ExampleResult {
  id: string
  total: number | null
  status: ExampleStatus
  /** current unit prices by field — stored with the expected price */
  prices: Record<string, number>
}
export interface Preview {
  result: Record<string, unknown> | null
  lines: Record<number, unknown>
  rows: ResultRow[]
  total: number
  perItem: number
  errors: CalcIssue[]
  examples: ExampleResult[]
  /** units of priced fields (inline values) */
  units: Record<string, string>
}

// ---------------------------------------------------------------- sources (GET /products/sources)
export interface SourceFolder {
  id: string
  name: string
  parentId: string | null
}
export interface SourceGroup {
  id: string
  name: string
  folderId: string
  path: string
  unit: Unit
  finishing: Finishing
  roll: RollParams | null
  /** characteristics (shirts: Модель, Колір, Стать, Розмір; cups: Колір) */
  attributes: string[]
  /** coating groups: 2 = 1+1 (hot), 1 = 1+0 (cold) */
  sides: number | null
}
export interface SourceItem {
  id: number
  name: string
  groupId: string
  carrier: Carrier
  /** sheet formats, the first is the default */
  sizes: { w: number; h: number }[]
  /** roll widths in priority order */
  rollWidths: { width: number; lengthM: number }[]
  stock: number
  /** reserve of orders «Очікує» and later (mock: 0) */
  reserve: number
  /** paper thickness, mm */
  thickness: number | null
  attributes: Record<string, string>
  /** own finishing (overrides the group's) */
  finishing: Finishing | null
  roll: RollParams | null
  /** 11 tier prices, ₴ */
  prices: number[]
}
export interface SourceOption {
  id: string
  name: string
  required: boolean
  toggleable: boolean
  maxLengthMm: number | null
  /** printed sides of a print option */
  sides: number
  /** minimal quantity (DTF film metres) */
  minUnits: number
  prices: number[]
}
export interface SourceMachine {
  id: string
  name: string
  shortName: string
  carrier: Carrier
  minW: number | null
  minH: number | null
  maxW: number | null
  maxH: number | null
  rollMinW: number | null
  rollMaxW: number | null
  margins: Margins
  lengthUnits: LengthUnits[]
  unit: string
  status: EquipmentStatus
  options: SourceOption[]
}
export interface Sources {
  folders: SourceFolder[]
  groups: SourceGroup[]
  items: SourceItem[]
  machines: SourceMachine[]
}
