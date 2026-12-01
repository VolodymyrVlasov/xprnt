import { BookOpen, Copy, Hash, Layers, type LucideIcon, Palette, Printer, Ruler, Scissors, Settings2, Sparkles } from 'lucide-react'

import { COAT_NONE, coatingOptions, cutOptions, materialOptions, postOptions, techsInMaterials } from '@/lib/catalog'
import { formatInt, plural } from '@/lib/format'
import type { CatalogProduct, Nomenclature, ParamType, ProductParam } from '@/types/catalog'

export const PARAM_ICON: Record<ParamType, LucideIcon> = {
  size: Ruler,
  material: Layers,
  print: Printer,
  chroma: Palette,
  coating: Sparkles,
  cut: Scissors,
  post: Settings2,
  qty: Hash,
  sets: Copy,
  pages: BookOpen,
}

export interface Chip {
  label: string
  on?: boolean
  dflt?: boolean
  mute?: boolean
  /** plain text (not a chip) */
  text?: boolean
}

let seq = 0
const nid = () => `prm-new-${Date.now().toString(36)}-${(++seq).toString(36)}`

/** «+ Додати параметр»: a parameter of the given type without values. */
export function blankParam(type: ParamType): ProductParam {
  switch (type) {
    case 'size':
      return { id: nid(), type, shape: 'rect', input: 'diameter', min: null, max: null, step: 1, frequent: [], defaultIdx: 0 }
    case 'material':
      return { id: nid(), type, groups: [], conditions: [], inStockOnly: true, showStock: true, defaultId: null }
    case 'print':
      return { id: nid(), type, disabled: [] }
    case 'chroma':
      return { id: nid(), type, disabled: [] }
    case 'coating':
      return { id: nid(), type, allowed: [], defaultId: COAT_NONE }
    case 'cut':
      return { id: nid(), type, allowed: [], defaultId: null, stampId: null }
    case 'post':
      return { id: nid(), type, allowed: [], defaults: [] }
    case 'qty':
      return { id: nid(), type, presets: [100, 500, 1000], defaultQty: 500, min: 50, step: 50 }
    case 'sets':
      return { id: nid(), type, min: 1, max: 50 }
    case 'pages':
      return { id: nid(), type, presets: [8, 12, 16, 20, 24, 32], defaultPages: 12 }
  }
}

/** Second line of a parameter row: field type / source (Cnst-Params). */
export function paramMode(p: ProductParam): string {
  switch (p.type) {
    case 'size':
      return p.shape === 'contour' ? 'За контуром макета' : p.shape === 'circle' ? `Поле вводу · ${p.input === 'radius' ? 'радіус' : 'Ø діаметр'}` : 'Поле вводу · ширина × висота'
    case 'material':
      return `${p.groups.length} ${plural(p.groups.length, ['група', 'групи', 'груп'])} номенклатури${p.inStockOnly ? ' · лише в наявності' : ''}`
    case 'print':
      return 'З полів матеріалів · за замовч. з номенклатури'
    case 'chroma':
      return 'Залежить від технології'
    case 'coating':
      return 'Спадне меню · з полів матеріалу'
    case 'cut':
      return 'Спадне меню · одна'
    case 'post':
      return 'Кілька на виріб'
    case 'qty':
      return 'Число + пороги'
    case 'sets':
      return `Число ${p.min}–${p.max}`
    case 'pages':
      return 'Сегменти · кратно 4'
  }
}

/** Chosen values as chips («за замовч.», unavailable — muted). */
export function paramChips(p: ProductParam, product: CatalogProduct, nom: Nomenclature): Chip[] {
  switch (p.type) {
    case 'size': {
      const circle = p.shape === 'circle'
      const modes: Chip[] = [
        { label: 'Ø діаметр', on: circle && p.input === 'diameter' },
        { label: 'радіус', on: circle && p.input === 'radius' },
        { label: 'ширина × висота', on: p.shape === 'rect' },
        { label: 'за контуром', on: p.shape === 'contour' },
      ]
      const freq: Chip[] = p.frequent.map((f, i) => ({ label: circle ? `Ø ${f[0]}` : `${f[0]} × ${f[1]}`, dflt: i === p.defaultIdx }))
      return [
        ...modes,
        ...(freq.length ? [{ label: 'часті:', text: true }, ...freq] : [{ label: 'часті розміри не задано', text: true }]),
        { label: p.min !== null && p.max !== null ? `межі ${p.min}–${p.max} мм` : 'межі не задано', text: true },
      ]
    }
    case 'material': {
      const mats = materialOptions(product, nom)
      return [
        ...p.groups.map((g) => ({ label: g, on: true })),
        { label: p.groups.length ? `→ ${mats.length} ${plural(mats.length, ['позиція', 'позиції', 'позицій'])} · ${mats.filter((m) => m.material.stock > 0).length} у наявності` : 'групи не вибрано', text: true },
      ]
    }
    case 'print': {
      const techs = techsInMaterials(product, nom)
      if (!techs.length) return [{ label: 'спершу виберіть матеріали', text: true }]
      const best = [...techs].sort((a, b) => b.defaultIn - a.defaultIn)[0]
      return techs.map((t) => ({ label: t.tech.name, mute: p.disabled.includes(t.tech.id), dflt: t === best && t.defaultIn > 0 && !p.disabled.includes(t.tech.id) }))
    }
    case 'chroma': {
      const print = product.params.find((x) => x.type === 'print')
      const techs = techsInMaterials(product, nom).filter((t) => !(print?.type === 'print' && print.disabled.includes(t.tech.id)))
      const all = [...new Set(techs.flatMap((t) => t.chromas))]
      if (!all.length) return [{ label: 'залежить від технологій матеріалів', text: true }]
      const isOff = (c: string) => techs.every((t) => !t.chromas.includes(c) || p.disabled.includes(`${t.tech.id}:${c}`))
      return all.map((c, i) => ({ label: c, mute: isOff(c), dflt: i === 0 && !isOff(c) }))
    }
    case 'coating':
      return coatingOptions(product, nom, null).map((c) => ({ label: c.name, dflt: c.id === p.defaultId }))
    case 'cut': {
      const cuts = cutOptions(product, nom)
      return cuts.length ? cuts.map((c) => ({ label: c.name, dflt: c.id === p.defaultId })) : [{ label: 'жодного варіанта не дозволено', text: true }]
    }
    case 'post': {
      const ok = postOptions(product, nom)
      const incompatible = nom.posts.filter((o) => o.templates && !o.templates.includes(product.templateId)).slice(0, 2)
      return [...ok.map((o) => ({ label: o.name, dflt: p.defaults.includes(o.id) })), ...incompatible.map((o) => ({ label: o.name, mute: true }))]
    }
    case 'qty':
      return [...p.presets.map((q) => ({ label: formatInt(q), dflt: q === p.defaultQty })), { label: `мін ${formatInt(p.min)} · крок ${formatInt(p.step)}`, text: true }]
    case 'sets':
      return [{ label: 'різні макети в одному тиражі · своя приладка на комплект', text: true }]
    case 'pages':
      return p.presets.map((n) => ({ label: `${n} с.`, dflt: n === p.defaultPages }))
  }
}
