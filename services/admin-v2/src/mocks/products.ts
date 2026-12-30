/**
 * Product constructor mock backend: the sources snapshot (nomenclature + equipment), usage of machine
 * options by products and their clean-up when an option is deleted. Products live in db.cnstProducts.
 */
import { amortPerUnit, optionPrices } from '@/features/equipment/pricing'
import { costUah, tierPrices } from '@/features/nomenclature/pricing'
import type { ModeUsage } from '@/features/nomenclature/types'
import { STATUS_LABEL } from '@/features/constructor/labels'
import { getParam, PART_KEYS } from '@/features/constructor/model/params'
import { availableOptions, enabledItems, indexSources, type SourceIndex, variantItems } from '@/features/constructor/model/sources'
import type { OptionsConfig, Product, ProductChange, ProductEvent, SourceItem, Sources } from '@/features/constructor/types'

import { FX } from './data/nomenclature'
import { TEMPLATE_NAME } from './data/products'
import { db, saveDb } from './db'
import { equipmentState, withStatus } from './equipmentStore'
import { liveRolls, nomState } from './nomenclatureStore'
import { reserveByItem, settle } from './stockStore'

const round2 = (x: number) => Math.round(x * 100) / 100

export function productSources(): Sources {
  settle()
  const reserved = reserveByItem()
  const s = nomState
  const folders = s.nodes.filter((n) => n.kind === 'folder')
  const path = (folderId: string) => {
    const parts: string[] = []
    for (let n = folders.find((f) => f.id === folderId); n; n = n.parentId ? folders.find((f) => f.id === n!.parentId) : undefined) parts.unshift(n.name)
    return parts.join(' / ')
  }
  const groupNode = (id: string) => s.nodes.find((n) => n.id === id)
  const groups = s.groups
    .filter((g) => groupNode(g.id))
    .map((g) => ({ id: g.id, name: g.name, folderId: g.folderId, path: path(g.folderId), unit: g.unit, finishing: g.finishing, roll: g.roll, attributes: g.attributes ?? [], swatches: g.swatches ?? {}, sides: g.sides ?? null, options: g.options }))
  const groupOf = (id: string) => s.groups.find((g) => g.id === id)
  const items: SourceItem[] = s.items
    .filter((i) => groupOf(i.groupId))
    .map((i) => {
      const g = groupOf(i.groupId)!
      const rolls = liveRolls(i.id)
      const stock = i.carrier === 'roll' ? round2(rolls.reduce((a, r) => a + r.restMp, 0)) : i.sizes.reduce((a, x) => a + x.stock, 0)
      return {
        id: i.id,
        name: i.name,
        article: i.article,
        groupId: i.groupId,
        carrier: i.carrier,
        sizes: i.sizes.filter((x) => x.w > 0 && x.h > 0).map((x) => ({ w: x.w, h: x.h })),
        rollWidths: i.rollWidths.map((w) => ({ width: w.width, lengthM: w.lengthM })),
        stock,
        reserve: reserved.get(i.id) ?? 0,
        thickness: i.thickness ?? null,
        attributes: i.attributes ?? {},
        cup: i.cup ?? null,
        finishing: i.finishing,
        roll: i.roll,
        prices: tierPrices(costUah(i.cost, FX), i.tiers ?? g.tiers),
        customerOwned: i.customerOwned ?? false,
      }
    })
  const machines = equipmentState.items.map((raw) => {
    const e = withStatus(equipmentState, raw)
    const amort = amortPerUnit(e.amortCost, e.amortUnits, e.amortCurrency, FX)
    return {
      id: e.id,
      name: e.name,
      shortName: e.shortName,
      carrier: e.carrier,
      minW: e.minW,
      minH: e.minH,
      maxW: e.maxW,
      maxH: e.maxH,
      rollMinW: e.rollMinW,
      rollMaxW: e.rollMaxW,
      margins: e.margins,
      lengthUnits: e.lengthUnits,
      unit: e.unit,
      status: e.status,
      options: e.options.map((o) => ({ id: o.id, name: o.name, required: o.required, toggleable: o.toggleable, maxLengthMm: o.maxLengthMm, sides: o.sides ?? 1, minUnits: o.minUnits ?? 0, cutType: o.cutType ?? null, prices: optionPrices(o, amort, FX) })),
    }
  })
  return { folders: folders.map((f) => ({ id: f.id, name: f.name, parentId: f.parentId })), groups, items, machines }
}

export const sourceIndex = (): SourceIndex => indexSources(productSources())

// ---------------------------------------------------------------- where products use machine options

/** the print / cut configs of a product with the materials each one is derived from */
function optionConfigs(p: Product, ix: SourceIndex): { kind: 'print' | 'cut'; cfg: OptionsConfig; items: SourceItem[] }[] {
  const out: { kind: 'print' | 'cut'; cfg: OptionsConfig; items: SourceItem[] }[] = []
  const mat = getParam(p, 'material')
  const shirt = getParam(p, 'shirt')
  const items = mat ? enabledItems(ix, mat.groups) : shirt ? variantItems(ix, shirt) : []
  const print = getParam(p, 'print')
  const cut = getParam(p, 'cut')
  if (print) out.push({ kind: 'print', cfg: print, items })
  if (cut) out.push({ kind: 'cut', cfg: cut, items })
  for (const k of PART_KEYS) {
    const part = getParam(p, k)
    if (part) out.push({ kind: 'print', cfg: part.print, items: enabledItems(ix, part.material.groups) })
  }
  return out
}

/** «Використовується у виробах» of an equipment option: products that offer it for one of their materials */
export function productModeUsage(): ModeUsage[] {
  const ix = sourceIndex()
  const map = new Map<string, ModeUsage>()
  for (const p of db.cnstProducts)
    for (const { kind, cfg, items } of optionConfigs(p, ix))
      for (const item of items)
        for (const o of availableOptions(ix, kind, item, cfg)) {
          const key = `${o.machine.id}\u0000${o.option.id}`
          const u = map.get(key) ?? { equipmentId: o.machine.id, modeId: o.option.id, products: [] }
          if (!u.products.includes(p.name)) u.products.push(p.name)
          map.set(key, u)
        }
  return [...map.values()]
}

// ---------------------------------------------------------------- «Хронологія змін»

/** the oldest first; a product of the seed has only its creation and the switch of the calculator */
export function productHistory(p: Product): ProductEvent[] {
  const all = (db.cnstHistory ??= {})
  return (all[p.id] ??= [
    { id: `${p.id}-1`, at: new Date(new Date(p.updatedAt).getTime() - 40 * 60_000).toISOString(), author: 'Володимир Власов', text: createdText(p), changes: [] },
    ...(p.status === 'draft' ? [] : [{ id: `${p.id}-2`, at: p.updatedAt, author: 'Володимир Власов', text: 'Змінено виріб', changes: [{ label: 'Стан', from: STATUS_LABEL.draft, to: STATUS_LABEL[p.status] }] }]),
  ])
}
export const createdText = (p: Pick<Product, 'templateKey'>) => `Створено за шаблоном «${p.templateKey ? TEMPLATE_NAME[p.templateKey] : '—'}»`

/** call before the product is changed: the history of a seeded one starts from what it was */
export function logProduct(p: Product, author: string, text: string, changes: ProductChange[] = []) {
  productHistory(p).push({ id: crypto.randomUUID(), at: new Date().toISOString(), author, text, changes })
}

/** After an option is deleted: option names no machine offers any more leave the products (and their rules). */
export function productsRemoveOption() {
  const names = new Set(equipmentState.items.flatMap((e) => e.options.map((o) => o.name)))
  const clean = (cfg: OptionsConfig) => {
    cfg.disabledOptionKeys = cfg.disabledOptionKeys.filter((k) => names.has(k))
    cfg.order = cfg.order.filter((k) => names.has(k))
    if (cfg.defaultOptionKey && !names.has(cfg.defaultOptionKey)) cfg.defaultOptionKey = null
  }
  for (const p of db.cnstProducts) {
    const was = JSON.stringify([p.params, p.tech.rules])
    for (const prm of p.params) {
      if (prm.type === 'print' || prm.type === 'cut') clean(prm)
      if (prm.type === 'cover' || prm.type === 'block' || prm.type === 'insert') clean(prm.print)
    }
    p.tech.rules = p.tech.rules.filter((r) => !/^(print|cut):/.test(r.optionKey) || names.has(r.optionKey.slice(r.optionKey.indexOf(':') + 1)))
    if (JSON.stringify([p.params, p.tech.rules]) !== was) logProduct(p, 'Система', 'Прибрано опції, видалені з обладнання')
  }
  saveDb()
}
