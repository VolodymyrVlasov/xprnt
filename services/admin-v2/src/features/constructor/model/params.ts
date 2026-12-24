/** Parameters: names, variables of the calculation code, lookup helpers. Plain TS. */
import type { CoatingConfig, MaterialConfig, OptionsConfig, Param, ParamOf, ParamType, PartKey, Product, SizeKey, SourceItem, TemplateKey } from '../types'
import { enabledItems, variantItems, type SourceIndex } from './sources'

export const PARAM_LABEL: Record<ParamType, string> = {
  size: 'Розмір',
  material: 'Матеріал',
  print: 'Друк',
  cut: 'Порізка',
  coating: 'Покриття',
  post: 'Постобробка',
  custom: 'Кастомізація',
  quantity: 'Кількість',
  sets: 'Комплекти',
  cover: 'Обкладинка',
  block: 'Блок',
  insert: 'Вставка',
  binding: 'Скріплення',
  shirt: 'Футболка',
  places: 'Положення друку',
  stretch: 'Натяжка',
  fixing: 'Кріплення',
  cup: 'Чашка',
}

/** the booklet calls «sets» «Тираж» */
export const paramLabel = (type: ParamType, template: TemplateKey | null) => (type === 'sets' && template === 'booklet' ? 'Тираж' : PARAM_LABEL[type])

/** all parameter types — the «+ Додати параметр» menu offers the ones a product does not have */
export const PARAM_TYPES: ParamType[] = ['size', 'material', 'print', 'cut', 'coating', 'post', 'custom', 'quantity', 'sets', 'cover', 'block', 'insert', 'binding', 'shirt', 'places', 'stretch', 'fixing', 'cup']

/** variables a parameter gives the code */
export const PARAM_VARS: Record<ParamType, string[]> = {
  size: ['width', 'height', 'diameter', 'radius'],
  material: ['material'],
  print: ['print'],
  cut: ['cut'],
  coating: ['coatingFront', 'coatingBack'],
  post: ['post'],
  custom: ['custom'],
  quantity: ['quantity'],
  sets: ['sets'],
  cover: ['cover'],
  block: ['block'],
  insert: ['insert'],
  binding: ['binding'],
  shirt: ['shirts'],
  places: ['places'],
  stretch: ['stretch', 'wrap', 'frame'],
  fixing: ['fixing'],
  cup: ['cup'],
}

/** «Тех. вимоги» and the machine — always defined */
export const TECH_VARS = ['bleed', 'gap', 'makeready', 'margin']

export const SIZE_LABEL: Record<SizeKey, string> = { width: 'Ширина', height: 'Висота', diameter: 'Діаметр', radius: 'Радіус кутів' }

/** every name the code cannot redeclare (besides the methods and Math) */
export const ALL_VARS = [...new Set(Object.values(PARAM_VARS).flat()), ...TECH_VARS]

/** variable → parameter type */
export const VAR_PARAM: Record<string, ParamType> = Object.fromEntries(Object.entries(PARAM_VARS).flatMap(([t, vs]) => vs.map((v) => [v, t as ParamType])))

export const PART_KEYS: PartKey[] = ['cover', 'block', 'insert']
export const isPart = (t: ParamType): t is PartKey => (PART_KEYS as string[]).includes(t)

export function getParam<T extends ParamType>(p: Pick<Product, 'params'>, type: T): ParamOf<T> | undefined {
  return p.params.find((x) => x.type === type) as ParamOf<T> | undefined
}

/**
 * Where print / cut / coating are derived from: the material param, the part's material, or the shirts.
 */
export function derivationItems(p: Pick<Product, 'params'>, ix: SourceIndex, part?: PartKey): SourceItem[] {
  if (part) {
    const pp = getParam(p, part)
    return pp ? enabledItems(ix, pp.material.groups) : []
  }
  const m = getParam(p, 'material')
  if (m) return enabledItems(ix, m.groups)
  const s = getParam(p, 'shirt')
  return s ? variantItems(ix, s) : []
}

/** the print / coating / material configs of the product or of a part */
export function configsOf(p: Pick<Product, 'params'>, part?: PartKey): { material?: MaterialConfig; print?: OptionsConfig; cut?: OptionsConfig; coating?: CoatingConfig | null } {
  if (part) {
    const pp = getParam(p, part)
    return pp ? { material: pp.material, print: pp.print, coating: pp.coating } : {}
  }
  return { material: getParam(p, 'material'), print: getParam(p, 'print'), cut: getParam(p, 'cut'), coating: getParam(p, 'coating') }
}

export function replaceParam(params: Param[], next: Param): Param[] {
  return params.map((x) => (x.type === next.type ? next : x))
}
