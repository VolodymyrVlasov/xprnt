/** «Довідник» of the code (Cnst-Formula-Ref) and the completion list — both built from the product. */
import { PARAM_VARS, TECH_VARS } from '../../model/params'
import type { Extra, Product } from '../../types'
import type { CodeHint } from './CodeEditor'

export interface RefEntry {
  /** shown in mono */
  code: string
  text: string
  /** inserted at the cursor */
  insert: string
}
export interface RefSection {
  title: string
  entries: RefEntry[]
}

export const METHODS: { sig: string; name: string; text: string }[] = [
  { sig: 'itemsPerSheet(width, height, material, gap, margin)', name: 'itemsPerSheet', text: 'виробів на аркуші, краща з двох орієнтацій' },
  { sig: 'gridPerSheet(width, height, material, bleed, margin)', name: 'gridPerSheet', text: 'сітка зі спільними лініями різу: columns, rows, width, height' },
  { sig: 'clicksPerSheet(print, material)', name: 'clicksPerSheet', text: 'кліків на аркуш' },
  { sig: 'contourLength(width, height, diameter, radius)', name: 'contourLength', text: 'довжина контуру одного виробу, м' },
  { sig: 'rollLength(material, width, height, amount)', name: 'rollLength', text: 'метри рулону з відходами' },
  { sig: 'rollLengthMixed(material, places, amount)', name: 'rollLengthMixed', text: 'метри рулону для різних розмірів' },
  { sig: 'getPrice(item, amount)', name: 'getPrice', text: 'ціна за одиницю на порозі, для порівнянь' },
]

const MATH = ['ceil', 'floor', 'round', 'max', 'min', 'abs']

/** what a variable is (formulas.md, «Змінні») */
export const VAR_INFO: Record<string, string> = {
  width: 'ширина, мм',
  height: 'висота, мм',
  diameter: 'діаметр, мм',
  radius: 'радіус кутів, мм; 0 — без заокруглення',
  quantity: 'кількість (тираж одного макета)',
  sets: 'комплекти (у багатосторінковому — тираж)',
  material: 'вибраний матеріал: id, width, height, thickness',
  print: 'вибраний друк: sides, isRoll, minUnits',
  cut: 'вибрана порізка: type (kiss / die / pack)',
  coatingFront: 'плівка на лиці',
  coatingBack: 'плівка на звороті',
  post: 'вибрані позиції постобробки: count, per',
  custom: 'вибрані позиції кастомізації: count, per',
  cover: 'обкладинка: pages, material, print, coatingFront, coatingBack',
  block: 'блок: pages, material, print',
  inserts: 'вставки: pages, material, print',
  binding: 'скріплення: type (staple / glue / spring)',
  shirts: 'рядки таблиці розмірів: quantity',
  places: 'положення друку: width, height',
  cup: 'вибрана чашка',
  stretch: 'з натяжкою (true / false)',
  wrap: 'підворот полотна, мм',
  frame: 'вибраний підрамник',
  fixing: 'вибране кріплення',
  bleed: 'виліт, мм',
  gap: 'відступ між виробами, мм',
  makeready: 'приладка, аркуші',
  margin: 'поля аркуша вибраної машини, мм',
}

const group = (names: string[], text: string): RefEntry => ({ code: names.join(', '), text, insert: names[0] })

export function refSections(product: Pick<Product, 'params'>, extras: Extra[]): RefSection[] {
  const vars = product.params.flatMap((p) => PARAM_VARS[p.type].map((v) => ({ v, t: p.type })))
  const has = (v: string) => vars.some((x) => x.v === v)
  const params: RefEntry[] = []
  const size = ['width', 'height', 'diameter', 'radius'].filter(has)
  if (size.length) params.push(group(size, 'розмір, мм'))
  const qty = ['quantity', 'sets'].filter(has)
  if (qty.length) params.push(group(qty, 'кількість; комплекти'))
  const sel = ['material', 'print', 'cut'].filter(has)
  if (sel.length) params.push(group(sel, 'вибрані матеріал, друк, порізка'))
  if (has('coatingFront')) params.push(group(['coatingFront', 'coatingBack'], 'плівка на лиці й звороті'))
  const work = ['post', 'custom'].filter(has)
  if (work.length) params.push({ code: work.map((w) => `${w}[]`).join(', '), text: 'вибрані позиції: count, per', insert: work[0] })
  for (const v of ['cover', 'block', 'inserts', 'binding', 'shirts', 'places', 'cup', 'stretch', 'wrap', 'frame', 'fixing'].filter(has)) params.push({ code: ['inserts', 'shirts', 'places'].includes(v) ? `${v}[]` : v, text: VAR_INFO[v], insert: v })
  const sections: RefSection[] = [
    { title: 'Методи', entries: [...METHODS.map((m) => ({ code: m.sig, text: m.text, insert: `${m.name}()` })), { code: 'Math.ceil(x)', text: 'округлення вгору; також floor, round, max, min', insert: 'Math.ceil()' }] },
    {
      title: 'Результат',
      entries: [
        { code: 'result.material, result.print, …', text: 'кількість позиції; імʼя поля = імʼя параметра', insert: 'result.' },
        { code: 'result.perSheet, result.sheets, …', text: 'довідкові поля без ціни', insert: 'result.' },
      ],
    },
    { title: 'Параметри виробу', entries: params },
  ]
  if (extras.length) sections.push({ title: 'Додаткова номенклатура', entries: extras.filter((e) => e.name).map((e) => ({ code: e.name, text: 'позиція номенклатури; те саме поле в result', insert: e.name })) })
  sections.push(
    { title: 'Тех. вимоги', entries: [group(['bleed', 'gap'], 'виліт, відступ між виробами, мм'), { code: 'makeready', text: 'приладка, аркуші', insert: 'makeready' }] },
    {
      title: 'Обладнання',
      entries: [
        { code: 'margin', text: 'поля аркуша вибраної машини, мм', insert: 'margin' },
        { code: 'print.isRoll, print.minUnits', text: 'рулонний друк; мінімальна кількість', insert: 'print.' },
      ],
    },
  )
  return sections
}

/** variables, methods and extras for the completion list */
export function codeHints(product: Pick<Product, 'params'>, extras: Extra[]): CodeHint[] {
  const vars = [...new Set([...product.params.flatMap((p) => PARAM_VARS[p.type]), ...TECH_VARS])]
  return [
    ...vars.map((v): CodeHint => ({ label: v, type: 'variable', detail: 'змінна', info: VAR_INFO[v] })),
    ...METHODS.map((m): CodeHint => ({ label: m.name, type: 'function', detail: m.sig.slice(m.name.length), info: m.text, apply: `${m.name}(` })),
    ...MATH.map((f): CodeHint => ({ label: `Math.${f}`, type: 'function', detail: '(x)', apply: `Math.${f}(` })),
    { label: 'Math.PI', type: 'constant' },
    { label: 'result', type: 'variable', detail: 'обʼєкт результату' },
    ...extras.filter((e) => e.name).map((e): CodeHint => ({ label: e.name, type: 'variable', detail: 'номенклатура', info: 'додаткова номенклатура' })),
  ]
}

/** names highlighted as inputs in the code */
export const inputNames = (product: Pick<Product, 'params'>, extras: Extra[]) => [...new Set([...product.params.flatMap((p) => PARAM_VARS[p.type]), ...TECH_VARS, ...extras.map((e) => e.name).filter(Boolean)])]
