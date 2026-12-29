import { expect, it } from 'vitest'

import { equipmentState } from '@/mocks/equipmentStore'

import { fromDraft, toDraft } from '../draft'
import type { EquipmentDetail } from '../types'

it('saving an untouched card changes nothing the calculators count with', () => {
  for (const e of equipmentState.items) {
    const saved = fromDraft(toDraft({ ...e, imageUrl: null } as EquipmentDetail))
    for (const [i, o] of e.options.entries())
      expect(saved.options![i]).toMatchObject({ id: o.id, cost: o.cost, multipliers: o.multipliers, rounding: o.rounding, sides: o.sides ?? null, cutType: o.cutType ?? null, minUnits: o.minUnits || null })
  }
})
