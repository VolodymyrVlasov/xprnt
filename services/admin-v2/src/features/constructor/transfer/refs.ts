/**
 * Every place where a product points at the nomenclature or the equipment of its installation, in one walk:
 * it is used to collect the references of an exported product and to replace them on import.
 */
import type { CalcValues, GroupRef, MaterialConfig, OptionsConfig, Param, Product, ToggleItem, WorkGroup, WorkValue } from '../types'

/** `soft` — a lost reference changes nothing for the user (an exclusion, an order of chips): it is not asked about */
export interface RefMap {
  group: (id: string, soft?: boolean) => string | null
  item: (id: number, soft?: boolean) => number | null
  machine: (id: string) => string | null
  /** print / cut option, known by its name */
  option: (name: string, soft?: boolean) => string | null
  /** option of a nomenclature group («Місце») and its parameter */
  groupOption: (groupId: string, optionId: string) => string | null
  groupParam: (groupId: string, optionId: string, paramId: string) => string | null
}

export type ProductBody = Pick<Product, 'name' | 'categoryId' | 'templateKey' | 'description' | 'icon' | 'params' | 'calculation' | 'tech' | 'view'>

const some = <T>(list: (T | null)[]) => list.filter((x): x is T => x !== null)

export function mapRefs(p: ProductBody, m: RefMap): ProductBody {
  const item = (id: number | null | undefined, soft?: boolean) => (id == null ? null : m.item(id, soft))
  const items = (ids: number[] = [], soft = true) => some(ids.map((id) => m.item(id, soft)))
  const names = (list: string[] = []) => some(list.map((n) => m.option(n, true)))
  const groupRef = <G extends GroupRef>(g: G): G | null => {
    const groupId = m.group(g.groupId)
    return groupId === null ? null : { ...g, groupId, excludedItemIds: items(g.excludedItemIds) }
  }
  const groups = <G extends GroupRef>(list: G[] = []) => some(list.map(groupRef))
  const material = <T extends MaterialConfig>(c: T): T => ({ ...c, groups: groups(c.groups), defaultItemId: item(c.defaultItemId) })
  const options = <T extends OptionsConfig>(c: T): T => ({ ...c, disabledOptionKeys: names(c.disabledOptionKeys), order: names(c.order), defaultOptionKey: c.defaultOptionKey === null ? null : m.option(c.defaultOptionKey) })
  const coating = <T extends { disabledItemIds: number[]; order: number[]; defaultItemId: number | null }>(c: T): T => ({ ...c, disabledItemIds: items(c.disabledItemIds), order: items(c.order), defaultItemId: item(c.defaultItemId) })
  // a switched off row may go silently, a switched on one is asked about
  const toggles = <T extends ToggleItem>(list: T[] = []) =>
    some(
      list.map((t) => {
        const itemId = m.item(t.itemId, !t.enabled)
        return itemId === null ? null : { ...t, itemId }
      }),
    )
  const work = (w: WorkGroup): WorkGroup | null => {
    const g = groupRef(w)
    if (!g) return null
    return {
      ...g,
      defaultItemId: item(w.defaultItemId),
      options: some(
        (w.options ?? []).map((o) => {
          const optionId = m.groupOption(w.groupId, o.optionId)
          if (optionId === null) return null
          const paramIds = some(o.paramIds.map((id) => m.groupParam(w.groupId, o.optionId, id)))
          const def = o.defaultParamId === null ? null : m.groupParam(w.groupId, o.optionId, o.defaultParamId)
          return { ...o, optionId, paramIds, defaultParamId: def ?? paramIds[0] ?? null }
        }),
      ),
    }
  }

  const param = (x: Param): Param => {
    switch (x.type) {
      case 'material':
        return material(x)
      case 'print':
      case 'cut':
        return options(x)
      case 'coating':
        return coating(x)
      case 'post':
      case 'custom':
        return { ...x, groups: some(x.groups.map(work)) }
      case 'cover':
      case 'block':
      case 'insert':
        return { ...x, material: material(x.material), print: options(x.print), coating: x.coating && coating(x.coating) }
      case 'binding':
        return { ...x, items: toggles(x.items), defaultItemId: item(x.defaultItemId) }
      case 'shirt':
      case 'cup':
        return { ...x, groups: groups(x.groups), defaultItemId: item(x.defaultItemId) }
      case 'places':
        return { ...x, pressId: x.pressId === null ? null : m.machine(x.pressId) }
      case 'stretch':
        return { ...x, frames: toggles(x.frames), defaultFrameId: item(x.defaultFrameId) }
      case 'fixing':
        return { ...x, items: toggles(x.items), defaultItemId: item(x.defaultItemId) }
      default:
        return x
    }
  }

  const works = (list: WorkValue[] | undefined) =>
    list &&
    some(
      list.map((w) => {
        const groupId = m.group(w.groupId)
        const itemId = m.item(w.itemId)
        if (groupId === null || itemId === null) return null
        const opts = w.options.map((o) => {
          const optionId = m.groupOption(w.groupId, o.optionId)
          const paramId = m.groupParam(w.groupId, o.optionId, o.paramId)
          return optionId === null || paramId === null ? null : { optionId, paramId }
        })
        return { ...w, groupId, itemId, options: some(opts) }
      }),
    )
  const opt = (name: string | null | undefined) => (name == null ? name : m.option(name, true))
  const part = <T extends { materialId: number | null; printKey: string | null; coatingFrontId: number | null; coatingBackId: number | null; machineId?: string | null }>(v: T): T => ({
    ...v,
    materialId: item(v.materialId),
    printKey: opt(v.printKey) ?? null,
    coatingFrontId: item(v.coatingFrontId),
    coatingBackId: item(v.coatingBackId),
    ...(v.machineId ? { machineId: m.machine(v.machineId) } : null),
  })
  /** the test values of a control example; only the keys it has */
  const values = (v: CalcValues): CalcValues => {
    const out: CalcValues = { ...v }
    for (const k of ['materialId', 'coatingFrontId', 'coatingBackId', 'bindingId', 'frameId', 'fixingId'] as const) if (out[k] != null) out[k] = item(out[k])
    if (out.printKey) out.printKey = opt(out.printKey)
    if (out.cutKey) out.cutKey = opt(out.cutKey)
    if (out.machineId) out.machineId = m.machine(out.machineId)
    if (out.post) out.post = works(out.post)
    if (out.custom) out.custom = works(out.custom)
    if (out.parts) out.parts = Object.fromEntries(Object.entries(out.parts).map(([k, x]) => [k, part(x)]))
    if (out.inserts) out.inserts = out.inserts.map(part)
    if (out.shirt)
      out.shirt = {
        ...out.shirt,
        cells: Object.fromEntries(
          some(
            Object.entries(out.shirt.cells).map(([id, n]) => {
              const to = m.item(Number(id))
              return to === null ? null : ([String(to), n] as const)
            }),
          ),
        ),
      }
    if (out.cup) out.cup = { groupId: out.cup.groupId === null ? null : m.group(out.cup.groupId), itemId: item(out.cup.itemId) }
    // a design of Product Designer stays where it was made
    delete out.design
    return out
  }

  const rules = some(
    p.tech.rules.map((r) => {
      const at = r.optionKey.indexOf(':')
      const kind = r.optionKey.slice(0, at)
      const key = r.optionKey.slice(at + 1)
      const to = kind === 'print' || kind === 'cut' ? m.option(key) : m.item(Number(key))
      return to === null ? null : { ...r, optionKey: `${kind}:${to}` }
    }),
  )

  return {
    ...p,
    params: p.params.map(param),
    calculation: {
      ...p.calculation,
      extras: p.calculation.extras.map((e) => ({ ...e, itemId: item(e.itemId) })),
      examples: p.calculation.examples.map((e) => ({ ...e, values: values(e.values) })),
    },
    tech: { ...p.tech, rules },
  }
}
