/**
 * In-memory state of the «Обладнання» section — the ONE source of truth for machines:
 * the equipment journal / card and GET /equipment of nomenclature are both derived from it.
 * Uploaded pictures, photos and files live only as object URLs in `files` (never in localStorage).
 *
 * The functions below take the state as an argument so they can be unit-tested without MSW.
 */
import type { Equipment as NomEquipment, Finishing, ModeUsage } from '@/features/nomenclature/types'
import type { Equipment, EquipmentEvent, EquipmentEventType, EquipmentFolder, EquipmentStatus } from '@/features/equipment/types'

import { EQUIPMENT_FOLDERS, seedEquipment, seedEquipmentEvents } from './data/equipment'

export interface StoredFile {
  id: string
  name: string
  size: number
  type: string
  url: string
}

export interface EquipmentState {
  items: Omit<Equipment, 'status'>[]
  folders: EquipmentFolder[]
  /** oldest first */
  events: EquipmentEvent[]
  files: Map<string, StoredFile>
}

export function createEquipmentState(): EquipmentState {
  return {
    items: seedEquipment(),
    folders: EQUIPMENT_FOLDERS.map((f) => ({ ...f })),
    events: seedEquipmentEvents(),
    files: new Map(),
  }
}

/** names sort Latin before Cyrillic, as on Equip-List (Canon … Xerox, then Біговщик …) */
export const byName = new Intl.Collator('en', { sensitivity: 'base', numeric: true }).compare

// ---------------------------------------------------------------- status = type of the latest event

export function deriveStatus(events: EquipmentEvent[], equipmentId: string): EquipmentStatus {
  let last: EquipmentEvent | undefined
  for (const e of events) if (e.equipmentId === equipmentId && e.type !== 'moved' && (!last || e.at >= last.at)) last = e
  return last?.type === 'breakdown' ? 'repair' : 'working'
}

export function withStatus(state: EquipmentState, item: Omit<Equipment, 'status'>): Equipment {
  return { ...item, status: deriveStatus(state.events, item.id) }
}

export type AddEventResult = { ok: true; event: EquipmentEvent; status: EquipmentStatus } | { ok: false; status: 404 | 409 | 422; detail: string }

/** A breakdown of a machine in repair and a restore of a working one are rejected (409). */
export function addEvent(state: EquipmentState, input: Omit<EquipmentEvent, 'id'>): AddEventResult {
  const item = state.items.find((i) => i.id === input.equipmentId)
  if (!item) return { ok: false, status: 404, detail: 'Обладнання не знайдено' }
  if (!input.comment?.trim()) return { ok: false, status: 422, detail: input.type === 'breakdown' ? 'Опишіть, що сталось' : 'Опишіть, що відремонтовано' }
  if (input.comment.length > 1000) return { ok: false, status: 422, detail: 'Не більше 1000 символів' }
  if (input.repairCost !== undefined && !(input.repairCost >= 0)) return { ok: false, status: 422, detail: 'Вартість ремонту не може бути відʼємною' }
  const current = deriveStatus(state.events, item.id)
  const conflict: Record<EquipmentEventType, EquipmentStatus | null> = { breakdown: 'repair', restored: 'working', moved: null }
  if (current === conflict[input.type])
    return { ok: false, status: 409, detail: input.type === 'breakdown' ? 'Обладнання вже в ремонті' : 'Обладнання вже працює' }
  const event: EquipmentEvent = { ...input, id: `ev-${crypto.randomUUID()}` }
  state.events.push(event)
  return { ok: true, event, status: deriveStatus(state.events, item.id) }
}

// ---------------------------------------------------------------- folders

/** ids of the folder and every folder nested in it */
export function folderAndDescendants(folders: EquipmentFolder[], id: string): Set<string> {
  const out = new Set([id])
  let grew = true
  while (grew) {
    grew = false
    for (const f of folders)
      if (f.parentId && out.has(f.parentId) && !out.has(f.id)) {
        out.add(f.id)
        grew = true
      }
  }
  return out
}

/** Its machines stay without a folder; its subfolders move to its parent. */
export function deleteFolder(state: EquipmentState, id: string): boolean {
  const folder = state.folders.find((f) => f.id === id)
  if (!folder) return false
  for (const f of state.folders) if (f.parentId === id) f.parentId = folder.parentId
  for (const i of state.items) if (i.folderId === id) i.folderId = null
  state.folders = state.folders.filter((f) => f.id !== id)
  return true
}

// ---------------------------------------------------------------- nomenclature view

/** GET /equipment for nomenclature: the same machines, options → modes. */
export function nomenclatureEquipment(state: EquipmentState, branchName: (id: string) => string = () => ''): NomEquipment[] {
  // the same model in two branches: the name of the branch tells them apart
  const twin = (i: EquipmentState['items'][number]) => state.items.some((x) => x.id !== i.id && x.name === i.name && x.branchId !== i.branchId)
  return [...state.items]
    .sort((a, b) => byName(a.name, b.name))
    .map((i) => ({
      id: i.id,
      name: twin(i) ? `${i.name} · ${branchName(i.branchId)}` : i.name,
      short: i.shortName,
      modes: i.options.map((o) => ({ id: o.id, name: o.name, required: o.required, toggleable: o.toggleable })),
    }))
}

/** Removes an option id from a finishing (group or item); returns true when something changed. */
export function removeOptionFromFinishing(fin: Finishing | null, equipmentId: string, optionId: string): boolean {
  if (!fin) return false
  let changed = false
  for (const b of [...fin.print, ...fin.cut])
    if (b.equipmentId === equipmentId && b.modes.includes(optionId)) {
      b.modes = b.modes.filter((m) => m !== optionId)
      changed = true
    }
  return changed
}

interface Bound {
  finishing: Finishing | null
}

/** Where nomenclature binds an option of a machine (groups, item exceptions) and constructor products that offer it. */
export function optionUsage<G extends Bound & { id: string; name: string }, I extends Bound & { id: number; name: string }>(
  groups: G[],
  items: I[],
  modeUsage: ModeUsage[],
  equipmentId: string,
  optionId: string,
) {
  const uses = (f: Finishing | null) => Boolean(f && [...f.print, ...f.cut].some((b) => b.equipmentId === equipmentId && b.modes.includes(optionId)))
  return {
    groups: groups.filter((g) => uses(g.finishing)).map((g) => ({ id: g.id, name: g.name })),
    items: items.filter((i) => uses(i.finishing)).map((i) => ({ id: i.id, name: i.name })),
    products: modeUsage.filter((u) => u.equipmentId === equipmentId && u.modeId === optionId).flatMap((u) => u.products),
  }
}

/** A deleted option disappears from every group and item binding (mutates). Products follow (mocks/products.ts). */
export function removeOptionEverywhere(groups: Bound[], items: Bound[], equipmentId: string, optionId: string) {
  for (const g of groups) removeOptionFromFinishing(g.finishing, equipmentId, optionId)
  for (const i of items) removeOptionFromFinishing(i.finishing, equipmentId, optionId)
}

export const equipmentState: EquipmentState = createEquipmentState()
