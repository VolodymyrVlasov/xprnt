/**
 * A calculator as a file (one product per file). Ids mean nothing in another installation, so the file also keeps the
 * names they stand for: groups with their folders, positions with their articles, machines. Import finds them again,
 * asks about the rest and never creates nomenclature or equipment.
 */
import type { Example, Sources } from '../types'

import { mapRefs, type ProductBody, type RefMap } from './refs'

export const FORMAT = 'xprnt-calculator'
export const VERSION = 1

export interface FileGroup {
  name: string
  path: string
  options: { id: string; name: string; params: { id: string; name: string }[] }[]
}
export interface FileItem {
  name: string
  article: string
  groupId: string
}
export interface CalcFile {
  format: typeof FORMAT
  version: number
  product: ProductBody
  photo: { name: string; type: string; data: string } | null
  refs: { groups: Record<string, FileGroup>; items: Record<string, FileItem>; machines: Record<string, { name: string }> }
}

/** `p` may be a whole product: only what a new one is made of goes to the file */
export function buildFile(p: ProductBody, src: Sources, photo: CalcFile['photo'] = null): CalcFile {
  const { name, categoryId, templateKey, description, icon, params, calculation, tech, view } = p
  const product: ProductBody = { name, categoryId, templateKey, description, icon, params, calculation, tech, view }
  const refs: CalcFile['refs'] = { groups: {}, items: {}, machines: {} }
  const group = (id: string) => {
    const g = src.groups.find((x) => x.id === id)
    if (g) refs.groups[id] = { name: g.name, path: g.path, options: g.options.map((o) => ({ id: o.id, name: o.name, params: o.params.map((x) => ({ id: x.id, name: x.name })) })) }
    return id
  }
  const collect: RefMap = {
    group,
    item: (id) => {
      const i = src.items.find((x) => x.id === id)
      if (i) {
        refs.items[id] = { name: i.name, article: i.article ?? '', groupId: i.groupId }
        group(i.groupId)
      }
      return id
    },
    machine: (id) => {
      const m = src.machines.find((x) => x.id === id)
      if (m) refs.machines[id] = { name: m.name }
      return id
    },
    option: (n) => n,
    groupOption: (_, id) => id,
    groupParam: (_, __, id) => id,
  }
  mapRefs(product, collect)
  return { format: FORMAT, version: VERSION, product, photo, refs }
}

export const fileName = (name: string) => `${name.replace(/[\\/:*?"<>|]+/g, '-').trim() || 'виріб'}.xprnt.json`

export class FileError extends Error {}

export function parseFile(text: string): CalcFile {
  let f: CalcFile
  try {
    f = JSON.parse(text) as CalcFile
  } catch {
    throw new FileError('Це не файл калькулятора')
  }
  if (f?.format !== FORMAT) throw new FileError('Це не файл калькулятора')
  if (f.version > VERSION) throw new FileError('Файл з новішої версії програми')
  try {
    if (!f.product.name || !f.product.templateKey || !f.refs.groups || !f.refs.items || !f.refs.machines) throw new Error()
    // a walk over every reference finds a broken structure here, not in the middle of the import
    mapRefs(f.product, { group: (id) => id, item: (id) => id, machine: (id) => id, option: (n) => n, groupOption: (_, id) => id, groupParam: (_, __, id) => id })
  } catch {
    throw new FileError('Файл пошкоджений')
  }
  return f
}

// ---------------------------------------------------------------- finding the references again
export type RefKind = 'group' | 'item' | 'machine' | 'option'
/** what was not found; one row for all the files that ask for the same thing */
export interface Missing {
  key: string
  kind: RefKind
  label: string
  /** items: the key of their group */
  groupKey?: string
  files: number
}
/** the choice of the user by `Missing.key`: a group or machine id, an item id as text, an option name */
export type Choices = Record<string, string | null>

const norm = (s: string) => s.trim().replace(/\s+/g, ' ').toLocaleLowerCase('uk')
const only = <T>(list: T[]) => (list.length === 1 ? list[0] : undefined)

const groupKey = (g: FileGroup) => `group:${norm(g.path)}/${norm(g.name)}`
const itemKey = (i: FileItem, g: FileGroup | undefined) => `item:${g ? groupKey(g) : ''}:${norm(i.article)}:${norm(i.name)}`

function findGroup(g: FileGroup, src: Sources) {
  const named = src.groups.filter((x) => norm(x.name) === norm(g.name))
  return (named.find((x) => norm(x.path) === norm(g.path)) ?? only(named))?.id ?? null
}

/** by the article first, then by the name; in the group it was in, then anywhere if only one is such */
function findItem(i: FileItem, groupId: string | null, src: Sources) {
  const inGroup = src.items.filter((x) => x.groupId === groupId)
  for (const list of [inGroup, src.items]) {
    const byArticle = i.article ? list.filter((x) => norm(x.article ?? '') === norm(i.article)) : []
    // two positions with one article: the name decides
    const found = only(byArticle) ?? only(byArticle.filter((x) => norm(x.name) === norm(i.name))) ?? only(list.filter((x) => norm(x.name) === norm(i.name)))
    if (found) return found.id
  }
  return null
}

export interface Resolved {
  product: ProductBody
  missing: Missing[]
  /** references left empty */
  lost: number
}

export function resolve(file: CalcFile, src: Sources, choices: Choices = {}): Resolved {
  const missing = new Map<string, Missing>()
  const lost = new Set<string>()
  /** asked — the file needs it; returns the choice of the user for what was not found */
  const ask = (m: Omit<Missing, 'files'>, soft?: boolean) => {
    const chosen = choices[m.key] ?? null
    if (!soft) {
      missing.set(m.key, { ...m, files: 1 })
      if (chosen === null) lost.add(m.key)
    }
    return chosen
  }
  const options = [...new Set(src.machines.flatMap((m) => m.options.map((o) => o.name)))]

  const group = (id: string, soft?: boolean) => {
    const g = file.refs.groups[id]
    if (!g) return null
    return findGroup(g, src) ?? ask({ key: groupKey(g), kind: 'group', label: g.path ? `${g.path} / ${g.name}` : g.name }, soft)
  }
  const item = (id: number, soft?: boolean) => {
    const i = file.refs.items[id]
    if (!i) return null
    const g = file.refs.groups[i.groupId]
    const found = findItem(i, g ? group(i.groupId, true) : null, src)
    if (found !== null) return found
    const chosen = ask({ key: itemKey(i, g), kind: 'item', label: [i.article, i.name].filter(Boolean).join(' · '), groupKey: g && groupKey(g) }, soft)
    return chosen === null ? null : Number(chosen)
  }
  const machine = (id: string) => {
    const m = file.refs.machines[id]
    if (!m) return null
    return only(src.machines.filter((x) => norm(x.name) === norm(m.name)))?.id ?? ask({ key: `machine:${norm(m.name)}`, kind: 'machine', label: m.name })
  }
  const option = (name: string, soft?: boolean) => options.find((o) => norm(o) === norm(name)) ?? ask({ key: `option:${norm(name)}`, kind: 'option', label: name }, soft)

  /** the group option of the found group with the same id, else with the same name */
  const groupOptionOf = (groupId: string, optionId: string) => {
    const was = file.refs.groups[groupId]?.options.find((o) => o.id === optionId)
    const to = src.groups.find((g) => g.id === group(groupId, true))
    const now = to?.options.find((o) => o.id === optionId && (!was || norm(o.name) === norm(was.name))) ?? (was && to?.options.find((o) => norm(o.name) === norm(was.name)))
    return { was, now }
  }

  const product = mapRefs(file.product, {
    group,
    item,
    machine,
    option,
    groupOption: (g, o) => groupOptionOf(g, o).now?.id ?? null,
    groupParam: (g, o, id) => {
      const { was, now } = groupOptionOf(g, o)
      const name = was?.params.find((x) => x.id === id)?.name
      return (now?.params.find((x) => x.id === id && (!name || norm(x.name) === norm(name))) ?? now?.params.find((x) => name && norm(x.name) === norm(name)))?.id ?? null
    },
  })

  // an expected price of an example holds only for the very same materials
  const examples: Example[] = product.calculation.examples.map((e) => (missing.size ? { ...e, expected: null, prices: {} } : e))
  const order: RefKind[] = ['group', 'item', 'machine', 'option']
  return {
    product: { ...product, calculation: { ...product.calculation, examples } },
    missing: [...missing.values()].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind)),
    lost: lost.size,
  }
}

/** one list for all the chosen files */
export function mergeMissing(all: Missing[][]): Missing[] {
  const out = new Map<string, Missing>()
  for (const m of all.flat()) {
    const was = out.get(m.key)
    out.set(m.key, was ? { ...was, files: was.files + 1 } : m)
  }
  const order: RefKind[] = ['group', 'item', 'machine', 'option']
  return [...out.values()].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind))
}

/** what the select of a row offers; a position — of the group found or chosen for its group, else of all */
export function choicesFor(m: Missing, src: Sources, files: CalcFile[], choices: Choices): { value: string; label: string }[] {
  const groupLabel = (g: Sources['groups'][number]) => (g.path ? `${g.path} / ${g.name}` : g.name)
  if (m.kind === 'group') return src.groups.map((g) => ({ value: g.id, label: groupLabel(g) }))
  if (m.kind === 'machine') return src.machines.map((x) => ({ value: x.id, label: x.name }))
  if (m.kind === 'option') return [...new Set(src.machines.flatMap((x) => x.options.map((o) => o.name)))].map((o) => ({ value: o, label: o }))
  let groupId: string | null = null
  if (m.groupKey) {
    const g = files.flatMap((f) => Object.values(f.refs.groups)).find((x) => groupKey(x) === m.groupKey)
    groupId = (g && findGroup(g, src)) ?? choices[m.groupKey] ?? null
  }
  const list = src.items.filter((i) => !groupId || i.groupId === groupId)
  return list.map((i) => ({ value: String(i.id), label: groupId ? i.name : `${i.name} · ${src.groups.find((g) => g.id === i.groupId)?.name ?? ''}` }))
}
