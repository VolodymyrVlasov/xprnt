/**
 * In-memory state of the «Номенклатура» section. Shared by its handlers and by the constructor mock
 * (GET /products/sources reads materials, works and goods from here). Balances change only through stockStore.ts. Edits live until the page is reloaded.
 */
import type { Finishing, Group, Item, NomNode, Roll } from '@/features/nomenclature/types'

import { seedGroups, seedItems, seedRolls, seedTree } from './data/nomenclature'

export interface NomState {
  nodes: NomNode[]
  groups: Group[]
  items: Item[]
  rolls: Record<number, Roll[]>
}

function seed(): NomState {
  const items = seedItems()
  const groups = seedGroups()
  // a coating binding without variants = all variants of that coating group
  const fill = (fin: Finishing | null) =>
    fin?.coatings.forEach((c) => {
      if (!c.variants.length) c.variants = items.filter((i) => i.groupId === c.groupId).map((i) => i.id)
    })
  groups.forEach((g) => fill(g.finishing))
  items.forEach((i) => fill(i.finishing))
  return { nodes: seedTree(), groups, items, rolls: seedRolls() }
}

export const nomState: NomState = seed()

/** rolls that lie on the shelves: not used up and not on the way between branches */
export const liveRolls = (itemId: number): Roll[] => (nomState.rolls[itemId] ?? []).filter((r) => r.status !== 'closed' && !r.inTransit)
