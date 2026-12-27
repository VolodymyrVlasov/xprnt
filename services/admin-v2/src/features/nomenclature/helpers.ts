import { plural } from '@/lib/format'

import type { Finishing, NomNode } from './types'

/** All folders as «Матеріали / Папір», in tree order. */
export function folderOptions(nodes: NomNode[]): { id: string; path: string; level: number }[] {
  const out: { id: string; path: string; level: number }[] = []
  const walk = (parent: string | null, prefix: string, level: number) => {
    nodes
      .filter((n) => n.parentId === parent && n.kind === 'folder')
      .sort((a, b) => a.order - b.order)
      .forEach((n) => {
        const path = prefix ? `${prefix} / ${n.name}` : n.name
        out.push({ id: n.id, path, level })
        walk(n.id, path, level + 1)
      })
  }
  walk(null, '', 0)
  return out
}

/**
 * Groups that can be bound as coatings: the groups of the root folder «Покриття» (and its subfolders).
 * This only picks the list for the dialog — what a material can be coated with is still the data on the group / item.
 */
export function coatingGroupsOf(nodes: NomNode[]): NomNode[] {
  const root = nodes.find((n) => n.kind === 'folder' && n.parentId === null && n.name === 'Покриття')
  if (!root) return nodes.filter((n) => n.kind === 'group')
  const inside = (n: NomNode): boolean => {
    for (let p = n.parentId; p; p = nodes.find((x) => x.id === p)?.parentId ?? null) if (p === root.id) return true
    return false
  }
  return nodes.filter((n) => n.kind === 'group' && inside(n)).sort((a, b) => a.order - b.order)
}

/** «4065 · 6560 · Плотер · 2 групи покриттів» */
export function equipmentSummary(f: Finishing, short: (id: string) => string): string {
  const parts = [...f.print, ...f.cut].map((b) => short(b.equipmentId))
  const c = f.coatings.length
  if (c) parts.push(`${c} ${plural(c, ['група покриттів', 'групи покриттів', 'груп покриттів'])}`)
  return parts.join(' · ') || '—'
}

/** Open accordion sections of the group panel — the same in view and edit and for the whole session. */
let openSections: string[] = ['params', 'price', 'equip', 'garments']
export const getOpenSections = () => openSections
export function setOpenSections(next: string[]) {
  openSections = next
}

/** Select trigger of the section: long values end with an ellipsis instead of being clipped. */
export const SELECT_TRIGGER = 'w-full min-w-0 *:data-[slot=select-value]:block *:data-[slot=select-value]:min-w-0 *:data-[slot=select-value]:truncate'
