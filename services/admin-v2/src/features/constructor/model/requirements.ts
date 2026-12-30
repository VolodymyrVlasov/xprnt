/** «Вимоги до макета» of the calculator: the rules of «Тех. вимоги» written out for the chosen values. Plain TS. */
import { formatInt } from '@/lib/format'

import type { CalcValues, FileFormat, Product, TechRule } from '../types'
import { bindingOf } from './change'
import { getParam } from './params'
import { limitText, placeName, printLimit } from './places'
import type { SourceIndex } from './sources'

export interface RequirementLine {
  /** bold start of the line, with its colon when it has one */
  title: string
  text: string
}

const FORMAT: Record<FileFormat, string> = { pdf: 'PDF', tiff: 'TIFF', jpg: 'JPG', png: 'PNG' }
/** sticker packs have no inner contour of their own */
export const cutTypeOf = (p: Pick<Product, 'params'>, v: CalcValues, ix: SourceIndex): string => {
  if (!getParam(p, 'cut') || !v.cutKey) return ''
  for (const m of ix.machines.values()) for (const o of m.options) if (o.name === v.cutKey && o.cutType) return o.cutType
  return ''
}

/** a rule of «Тех. вимоги» that the chosen values switch on */
export function techValue(p: Pick<Product, 'tech'>, v: CalcValues, requirement: TechRule['requirement']): string | undefined {
  return activeRules(p, v).find((x) => x.requirement === requirement)?.value
}

const mm = (w: number, h: number) => `${formatInt(w)} × ${formatInt(h)} мм`
export const sizeText = (s: { width: number; height: number; diameter: number }, grow = 0) => (s.diameter ? `Ø ${formatInt(s.diameter + grow)} мм` : mm(s.width + grow, s.height + grow))

function activeRules(p: Pick<Product, 'tech'>, v: CalcValues): TechRule[] {
  const parts = [v.parts?.cover, v.parts?.block, ...(v.inserts ?? [])]
  const keys = new Set([
    `print:${v.printKey}`,
    `cut:${v.cutKey}`,
    `coating:${v.coatingFrontId}`,
    `coating:${v.coatingBackId}`,
    ...parts.flatMap((x) => (x ? [`print:${x.printKey}`, `coating:${x.coatingFrontId}`, `coating:${x.coatingBackId}`] : [])),
    ...(v.post ?? []).map((x) => `post:${x.itemId}`),
    ...(v.custom ?? []).map((x) => `custom:${x.itemId}`),
  ])
  return p.tech.rules.filter((r) => keys.has(r.optionKey))
}

export function requirementLines(p: Pick<Product, 'params' | 'templateKey' | 'tech'>, v: CalcValues, ix: SourceIndex): RequirementLine[] {
  const t = p.tech
  const rules = activeRules(p, v)
  const rule = (r: TechRule['requirement']) => rules.find((x) => x.requirement === r)?.value
  const size = v.size
  const cut = cutTypeOf(p, v, ix)
  const book = p.templateKey === 'booklet'
  const sticker = p.templateKey === 'sticker'
  const pack = cut === 'pack'
  const spring = book && bindingOf(p, v)?.type === 'spring'
  const out: RequirementLine[] = []
  const add = (title: string, text: string) => out.push({ title, text })

  const g = p.templateKey
  if (g === 'cup' || g === 'tshirt' || g === 'canvas') return goodsLines(p, v, ix)

  // ---- file
  const formats = (rule('formats')?.split(',') as FileFormat[] | undefined) ?? t.formats
  const files = formats.map((f) => FORMAT[f] ?? f).join(' або ')
  if (book) {
    const pages = v.parts?.block?.pages ?? 0
    const cover = v.parts?.cover ? 4 : 0
    const inserts = v.inserts ?? []
    const base = spring ? `обкладинка й блок — один ${files} посторінково, ${cover} + ${pages} сторінок` : `один ${files} посторінково: обкладинка ${cover} сторінки, далі блок ${pages} сторінок, разом ${cover + pages}`
    const extra = inserts.length === 1 ? `; вставка — окремий ${files}, ${pagesText(inserts[0].pages)}` : inserts.length ? `; вставки — окремі ${files}: ${inserts.map((x) => pagesText(x.pages)).join(', ')}` : ''
    add('Файл:', `${base}${extra}. Розвороти не складати.`)
  } else {
    const sides = /\d\+[1-9]/.exec(v.printKey ?? '')?.[0]
    add('Файл:', `${files}, кожен ${pack ? 'стікерпак' : 'макет'} — окремим файлом${sides ? `; для друку ${sides} — дві сторінки: лице і зворот` : ''}.`)
  }

  // ---- size and bleed
  if (size) {
    if (t.bleedMm > 0) {
      const what = book ? 'готова сторінка' : pack ? 'готовий стікерпак' : sticker ? 'готовий стікер' : 'готовий виріб'
      add(book ? 'Розмір сторінки з вильотами:' : 'Розмір файлу з вильотами:', `${sizeText(size, 2 * t.bleedMm)} (${what} ${sizeText(size)} і по ${t.bleedMm} мм з кожного боку).`)
    } else add('Розмір файлу:', `${sizeText(size)}.`)
    if (size.radius > 0 && getParam(p, 'size')?.fields.radius.enabled) add('Радіус кутів:', `${formatInt(size.radius)} мм, кути в макеті не обрізати.`)
  }
  if (t.bleedMm > 0) add('Вильоти', ' — це продовження фону або зображення за лінію різу, а не біла рамка.')
  if (p.templateKey === 'sheet') add('Поля:', 'без порожніх полів і зайвих обʼєктів довкола макета.')
  if (book) add('Кількість сторінок блоку:', `кратна ${bindingOf(p, v)?.multiple ?? 2}.`)
  const safe = Number(rule('safe') ?? t.safeMm)
  if (size && safe > 0) {
    // the strip of the spring replaces the safe field along the spine
    const inner = size.diameter ? sizeText(size, -2 * safe) : mm(size.width - 2 * safe - (spring ? Math.max(0, t.springZoneMm - safe) : 0), size.height - 2 * safe)
    add('Безпечне поле:', pack ? `${inner}. Контури стікерів — всередині нього, не ближче ${safe} мм до краю.` : `${inner}. Тексти, логотипи й важливі деталі — всередині нього, не ближче ${safe} мм до краю${book || sticker ? '' : ' виробу'}.`)
  }
  if (spring) add('Зона пружини:', `${t.springZoneMm} мм від корінця без тексту й важливих деталей.`)

  // ---- contour
  if (sticker && cut) {
    const layer = rule('cutLayer') || 'CutContour'
    add(
      'Контур порізки:',
      cut === 'die'
        ? `контур наліпки — замкнена векторна лінія на окремому шарі ${layer}. Контур підкладки додаємо самі: паралельно, на 1 мм далі.`
        : `замкнена векторна лінія на окремому шарі ${layer}${pack ? ', свій контур у кожного стікера' : ''}.`,
    )
  }
  const gap = rule('itemGap')
  if (gap) add('Між стікерами:', `щонайменше ${gap} мм.`)
  const white = rule('whiteLayer')
  if (white) add('Білила:', `окремий шар ${white}.`)

  // ---- colour, images, fonts
  const colors = rule('colorModel')?.split(',') ?? t.colorModels
  add('Колір:', `${[colors.includes('cmyk') ? 'CMYK (FOGRA39)' : colors.includes('rgbToCmyk') ? 'RGB, переведемо в CMYK' : '', colors.includes('spot') ? 'Spot' : ''].filter(Boolean).join(', ')}.`)
  const tac = rule('tac')
  if (tac) add('Сумарне покриття:', `до ${tac} %.`)
  add('Зображення:', `від ${rule('dpi') ?? t.minDpi} dpi, вбудовані у файл.`)
  const fonts = rule('fonts') ?? t.fonts
  add('Шрифти й контури', fonts === 'outlined' ? ' переведені у криві.' : fonts === 'embedded' ? ' вбудовані у файл.' : ' переведені у криві або вбудовані у файл.')
  const turn = rule('orientation') ?? t.orientation
  if (turn !== 'any') add('Орієнтація:', turn === 'portrait' ? 'книжкова.' : 'альбомна.')
  if (!sticker) add('Лінія різу:', 'у макеті її не малювати.')
  return out
}

/** cups, T-shirts and canvases have no trimming: their own short list (Cnst-Desk-Cup, -Shirt, -Canvas) */
function goodsLines(p: Pick<Product, 'params' | 'templateKey' | 'tech'>, v: CalcValues, ix: SourceIndex): RequirementLine[] {
  const t = p.tech
  const out: RequirementLine[] = []
  const add = (title: string, text: string) => out.push({ title, text })
  const files = t.formats.map((f) => FORMAT[f] ?? f).join(' або ')
  if (p.templateKey === 'cup') {
    const cup = v.cup?.itemId != null ? ix.items.get(v.cup.itemId)?.cup : null
    add('Файл:', `${files}, один макет на всю чашку.`)
    if (cup) add('Розмір макета:', `${mm(cup.printWidthMm, cup.printHeightMm)}, без вильотів.`)
    if (t.safeMm > 0) add('Безпечне поле:', `тексти, логотипи й важливі деталі — не ближче ${t.safeMm} мм до краю.`)
    add('Розташування:', 'середина макета — навпроти ручки, краї — біля ручки.')
    add('Колір:', `${[t.colorModels.includes('cmyk') ? 'CMYK' : '', t.colorModels.includes('rgbToCmyk') ? 'sRGB' : ''].filter(Boolean).join(' або ')}. Білого кольору в друці немає.`)
    add('Зображення:', `від ${t.minDpi} dpi, з дуже дрібним текстом — від ${t.minDpi * 1.5} dpi.`)
    return out
  }
  if (p.templateKey === 'tshirt') {
    const places = v.places ?? []
    const names = places.map((x) => placeName(x, places).toLowerCase())
    const max = printLimit(p, v, ix)
    if (places.length > 1) add('Файли:', `${places.length} макети — ${names.slice(0, -1).join(', ')} і ${names.at(-1)}, кожен окремим файлом.`)
    else add('Файл:', places.length ? `один макет — ${names[0]}.` : 'окремий макет на кожне нанесення.')
    if (places.length) add('Розмір макета:', `дорівнює розміру друку: ${[...new Set(places.map((x) => mm(x.width, x.height)))].join(' і ')}, без вильотів.`)
    else if (max) add('Розмір макета:', `дорівнює розміру друку, одне нанесення до ${limitText(max)}, без вильотів.`)
    add('Фон:', `прозорий, якщо малюнок не прямокутний. ${files}.`)
    add('Найдрібніші деталі:', 'лінії від 0,5 мм, текст від 6 pt.')
    add('Колір:', `${t.colorModels.includes('cmyk') ? 'CMYK (FOGRA39)' : 'RGB, переведемо в CMYK'}. Білий під кольором додаємо самі.`)
    add('Зображення:', `від ${t.minDpi} dpi у розмірі друку.`)
    return out
  }
  const wrap = v.stretch ? (getParam(p, 'stretch')?.wrapMm ?? 0) : 0
  add('Файл:', `${files}, один файл на картину.`)
  if (v.size) add('Розмір файлу:', wrap ? `${sizeText(v.size, 2 * wrap)} (лицева сторона ${sizeText(v.size)} і підворот по ${wrap} мм з кожного боку).` : `${sizeText(v.size)}.`)
  if (wrap) add('Підворот:', 'продовження зображення, видно на торцях картини.')
  if (v.size && t.safeMm > 0) add('Безпечне поле:', `${sizeText(v.size, -2 * t.safeMm)}. Обличчя, тексти й важливі деталі — всередині нього.`)
  add('Колір:', `${t.colorModels.includes('cmyk') ? 'CMYK (FOGRA39)' : 'RGB, переведемо в CMYK'}.`)
  add('Зображення:', `від ${t.minDpi} dpi у розмірі файлу.`)
  return out
}

const pagesText = (n: number) => `${n} ${n % 10 >= 2 && n % 10 <= 4 && !(n % 100 >= 12 && n % 100 <= 14) ? 'сторінки' : 'сторінок'}`

/** plain text for the clipboard */
export const requirementsText = (lines: RequirementLine[]) => ['Вимоги до макета', ...lines.map((l) => `• ${l.title}${l.text.startsWith(' ') ? '' : ' '}${l.text}`)].join('\n')
