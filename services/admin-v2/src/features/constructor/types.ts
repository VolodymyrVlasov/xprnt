/**
 * Product constructor (docs/admin-design/specs/16-cnst.md, «API» lines). Mock contract — camelCase,
 * ours until the catalog backend publishes its schema. A template is only a starting point: changing
 * a template never changes existing products.
 */
import type { ItemWork } from '@/features/production/types'
import type { CalcIssue, ResultRow } from '@/lib/calculation'
import type { TemplateKey } from '@/lib/calculation/templates'
import type { Carrier, CupSpec, Finishing, GroupOption, RollParams, Swatches, Unit } from '@/features/nomenclature/types'
import type { CutType, EquipmentStatus, LengthUnits, Margins } from '@/features/equipment/types'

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
/** an option of the nomenclature group («Місце») the calculator asks for; it never changes the price */
export interface WorkOption {
  optionId: string
  enabled: boolean
  /** allowed parameters, at least one */
  paramIds: string[]
  defaultParamId: string | null
  /** scheme «Точка»: from the edge to the centre of the point, mm */
  edgeMm?: number
}
export interface WorkGroup extends GroupRef {
  defaultItemId: number | null
  per: Per
  askCount: boolean
  maxCount: number
  defaultCount: number
  /** customisation: CSV / XLSX data file on the «Макети» step */
  dataFile: boolean
  /** «Можна додати кілька разів»: each hole is a separate row */
  repeatable: boolean
  options: WorkOption[]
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

/** `wrap` — the print around a cup, `face` — a canvas with its folded edges; the others are sides of a shirt */
export type PlaceKey = 'front' | 'back' | 'sleeveLeft' | 'sleeveRight' | 'wrap' | 'face' | 'sheetFront' | 'sheetBack'
export interface PlaceItem {
  key: PlaceKey
  enabled: boolean
}
/** one print by the machines, mm, either way round; Infinity — a roll has no end */
export interface PrintLimit {
  short: number
  long: number
}
export interface PlacePreset {
  name: string
  width: number
  height: number
}
export interface PlacesParam {
  type: 'places'
  items: PlaceItem[]
  /** the print field is the whole side, but not closer than this to a seam or a fold */
  seamGapMm: number
  /** equipment: the plate of the heat press limits one print together with the printer */
  pressId: string | null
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
  machineId?: string | null
  /** own sheet size; null — the size of the material */
  sheet?: SheetValue | null
}
/** an insert of the booklet: other paper inside the block */
export interface InsertValues extends PartValues {
  /** even page of the block the insert goes after */
  afterPage: number
}
export interface SheetValue {
  widthMm: number
  heightMm: number
}
/** one selected work: a row of «Постобробка» / «Персоналізація» */
export interface WorkValue {
  groupId: string
  itemId: number
  count: number
  options: { optionId: string; paramId: string }[]
}
/** one print, printed and pressed at once. `top` and `dx` are for the workshop, never priced */
export interface PlaceValue {
  key: PlaceKey
  /** 2, 3… — one more print on the same side */
  part?: number
  width: number
  height: number
  /** from the neck (a sleeve: from the top of its drawing) to the top of the box, mm */
  top?: number
  /** the centre of the box from the axis of the product, mm; plus — to the right of the viewer */
  dx?: number
}
/** the check of a file right after the upload; dpi depends on the size of the print and is counted apart */
export interface FilePreflight {
  ok: boolean
  colorModel: string
  pages: number
  warnings: string[]
}
/** an original of the customer inside a design; it is stored as it came */
export interface DesignLayoutFile {
  id: string
  name: string
  size: number
  /** in the size of the print; null — a vector file */
  dpi: number | null
  preflight: FilePreflight | null
}
/** what the order knows about one print */
export interface DesignLayout {
  key: PlaceKey
  part?: number
  files: DesignLayoutFile[]
  /** what was added in the editor and is not in the files: texts, effects */
  extras: string[]
  /** made of several objects: its files are changed only in the editor */
  composed: boolean
}
/** the product under the design: enough to draw it again without the calculator */
export type DesignScene =
  | {
      kind: 'shirt'
      /** colour of the fabric, hex */
      fill: string
      /** nomenclature: its template («лекало») gives the outlines */
      item: { groupId: string; attributes: Record<string, string> } | null
      size: string | null
      /** all sizes of the order: the print must fit each of them */
      sizes: string[]
      keys: PlaceKey[]
      seamGapMm: number
      limit: PrintLimit | null
    }
  | { kind: 'cup'; heightMm: number; diameterMm: number; printWidthMm: number; printHeightMm: number; inside: string; handle: string }
  | { kind: 'canvas'; width: number; height: number; wrapMm: number; safeMm: number }
  | {
      /** a flat product: sheets, stickers, sticker packs */
      kind: 'sheet'
      sticker: boolean
      /** the cut line */
      width: number
      height: number
      /** width = height = the diameter */
      round: boolean
      radius: number
      bleedMm: number
      safeMm: number
      /** of the plotter: kiss, die, pack; '' — none */
      cut: string
      sides: 1 | 2
      /** pack: the least distance between the contours */
      gapMm: number
      cutLayer: string
    }
/** the instruction (sides, objects) is stored by GET/PUT /designs/{id}; here is what the calculator and the order show */
export interface DesignRef {
  id: string
  /** by placeId: low resolution, exactly the frame of the print */
  previews: Record<string, string>
  layouts: DesignLayout[]
  scene?: DesignScene
}
export interface CalcValues {
  size?: { preset: number | null; width: number; height: number; diameter: number; radius: number }
  materialId?: number | null
  printKey?: string | null
  cutKey?: string | null
  coatingFrontId?: number | null
  coatingBackId?: number | null
  sheet?: SheetValue | null
  /** print machine picked by hand when several offer the option; null — by the nomenclature priority */
  machineId?: string | null
  post?: WorkValue[]
  custom?: WorkValue[]
  quantity?: number
  sets?: number
  parts?: Partial<Record<'cover' | 'block', PartValues>>
  inserts?: InsertValues[]
  bindingId?: number | null
  /** «choice» attribute → value; size table: item id → quantity */
  shirt?: { choice: Record<string, string>; cells: Record<string, number> }
  cup?: { groupId: string | null; itemId: number | null }
  places?: PlaceValue[]
  /** the design made in Product Designer */
  design?: DesignRef | null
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
export type Requirement = 'itemGap' | 'safe' | 'tolerance' | 'dpi' | 'tac' | 'fonts' | 'orientation' | 'colorModel' | 'formats' | 'cutLayer' | 'whiteLayer'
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
  /** spring binding: the strip along the spine without text, mm */
  springZoneMm: number
  rules: TechRule[]
}

// ---------------------------------------------------------------- calculator view
/** who sees the calculator: the same component with another set of blocks */
export type Audience = 'admin' | 'site'
export type BlockId =
  | 'binding'
  | 'cover'
  | 'block'
  | 'inserts'
  | 'whole'
  | 'material'
  | 'print'
  | 'sheet'
  | 'cut'
  | 'coating'
  | 'custom'
  | 'post'
  | 'fields'
  | 'goods'
  | 'sizeTable'
  | 'places'
  | 'stretch'
  | 'fixing'
  | 'numbers'
  | 'presets'
  | 'requirements'
  | 'price'
  | 'sheetScheme'
  | 'productScheme'
  | 'breakdown'
  | 'multiRun'
/** neighbours share a row: half + half, wide + narrow; a block without its neighbour takes the whole row */
export type BlockWidth = 'full' | 'half' | 'wide' | 'narrow'
export interface ViewBlock {
  id: BlockId
  visible: boolean
  width?: BlockWidth
  /** sections (Обкладинка, Блок, Вставка, Уся брошура) hold their own blocks */
  blocks?: ViewBlock[]
}
export type ColumnKey = 'left' | 'main' | 'side' | 'footer'
/** array order = order on the screen; a block whose parameter the product does not have is not drawn */
export type AudienceView = Record<ColumnKey, ViewBlock[]>
export type ProductView = Record<Audience, AudienceView>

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
  view: ProductView
  updatedAt: string
  updatedBy: string
}

/** one line of «Хронологія змін»; only a label — changed, without details */
export interface ProductChange {
  /** «Матеріал · Папір крейдований» */
  label: string
  from?: string
  to?: string
  added?: string[]
  removed?: string[]
  /** lines of the calculation code */
  code?: boolean
}
/** GET /products/{id}/history */
export interface ProductEvent {
  id: string
  at: string
  author: string
  text: string
  changes: ProductChange[]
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
  /** «від … ₴/шт» of the order calculator: only with ?calculator=on */
  fromPrice?: number | null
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
  view: ProductView
}

export interface Category {
  id: string
  name: string
  /** the icon of the category */
  templateKey: TemplateKey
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
  /** colours of the characteristic values */
  swatches: Swatches
  /** coating groups: 2 = 1+1 (hot), 1 = 1+0 (cold) */
  sides: number | null
  /** group options («Місце», «Напрямок»): asked together with the item, never priced */
  options: GroupOption[]
}
export interface SourceItem {
  id: number
  name: string
  /** the supplier article; calculator files find a position by it */
  article?: string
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
  cup: CupSpec | null
  /** own finishing (overrides the group's) */
  finishing: Finishing | null
  roll: RollParams | null
  /** 11 tier prices, ₴ */
  prices: number[]
  /** «Матеріал замовника»: price 0, not offered on the site */
  customerOwned: boolean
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
  /** what the plotter cuts: on the backing, through it, or a sticker pack */
  cutType: CutType | null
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

// ---------------------------------------------------------------- calculation for the calculator (POST /products/{id}/calculate)
export type LayoutShape = 'rect' | 'round' | 'rounded'
/** the layout of one part on the sheet — for the scheme */
export interface SheetPlan {
  /** «Обкладинка», «Блок», «Вставка 1»; null — the product has one part */
  title: string | null
  sheetW: number
  sheetH: number
  cols: number
  rows: number
  /** the item as it lies on the sheet, without bleed */
  itemW: number
  itemH: number
  bleed: number
  gap: number
  shape: LayoutShape
  radius: number
  /** items share the cut line (rectangular kiss-cut) */
  grid: boolean
  /** die-cut: the second contour, mm outside; 0 — none */
  backing: number
  /** stapled booklet: the fold of the spread, across the width or the height as it lies */
  fold: 'v' | 'h' | null
  perSheet: number
  sheets: number
}
/** the layout on a roll (canvas): rows of one or two orientations along it */
export interface RollPlan {
  rollW: number
  wrap: number
  /** `w` across the roll, `h` along it */
  rows: { count: number; perRow: number; w: number; h: number }[]
  items: number
  /** metres taken from the roll, with its margins */
  meters: number
}
export type ValueField = 'width' | 'height' | 'diameter' | 'radius' | 'quantity' | 'sets' | 'pages' | 'sheet' | 'layout' | 'places'
export interface ValueIssue {
  field: ValueField
  /** «cover», «block», «inserts[0]» — the part the field belongs to */
  part?: string
  message: string
}
export interface CalculateResponse {
  /** null while the values do not give a price (`issues`) */
  total: number | null
  perItem: number | null
  /** quantity of one set the customer gets: kiss-cut — whole sheets, up */
  quantity: number | null
  /** production time by the norms, minutes */
  minutes: number
  /** the operations for the plan of the workshop; the mock fills it in, the site does not get it */
  work?: ItemWork | null
  issues: ValueIssue[]
  sheets: SheetPlan[]
  roll: RollPlan | null
  /** for the admin only */
  rows: ResultRow[]
  result: Record<string, unknown> | null
}
