import { describe, expect, it } from 'vitest'

import { itemDry, productDry } from '../drying'

describe('drying time', () => {
  it('item inherits the group value when its own is null', () => {
    expect(itemDry({ dryHours: null }, { dryHours: 12 })).toBe(12)
  })

  it('an item value overrides the group, including 0', () => {
    expect(itemDry({ dryHours: 6 }, { dryHours: 12 })).toBe(6)
    expect(itemDry({ dryHours: 0 }, { dryHours: 12 })).toBe(0)
  })

  it('product pause = max of material and all coatings', () => {
    // Oracal 641 (12 h) + cold lamination (4 h)
    expect(productDry(12, [4])).toBe(12)
    // poster paper (2 h) + cold lamination (4 h)
    expect(productDry(2, [4, 0])).toBe(4)
    expect(productDry(0, [])).toBe(0)
  })
})
