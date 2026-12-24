/**
 * In-memory state of the «Номенклатура» section. Shared by its handlers and by the constructor mock
 * (GET /products/sources reads materials, works and goods from here). Edits live until the page is reloaded.
 */
import type { Finishing, Group, Item, Movement, NomNode, Roll } from '@/features/nomenclature/types'

import { seedGroups, seedItems, seedMovements, seedRolls, seedTree } from './data/nomenclature'

export interface NomState {
  nodes: NomNode[]
  groups: Group[]
  items: Item[]
  rolls: Record<number, Roll[]>
  movements: Record<number, Movement[]>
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
  return { nodes: seedTree(), groups, items, rolls: seedRolls(), movements: seedMovements() }
}

export const nomState: NomState = seed()
