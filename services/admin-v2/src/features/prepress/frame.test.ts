import { describe, expect, it } from 'vitest'

import { placePage } from './frame'

const frame = { w: 90, h: 50, bleed: 2, safe: 3 }

describe('placePage', () => {
  it('draws the lines around a page with its bleed', () => {
    const p = placePage(frame, { w: 94, h: 54 }, 94 / 54)
    expect(p).toMatchObject({ stage: { w: 94, h: 54 }, trim: { w: 90, h: 50 }, safe: { w: 84, h: 44 } })
  })

  it('shows the bleed a page does not have', () => {
    const p = placePage(frame, { w: 90, h: 50 }, 90 / 50)
    expect(p.stage).toEqual({ w: 94, h: 54 })
    expect(p.page).toEqual({ w: 90, h: 50 })
  })

  it('turns the item the way of the page', () => {
    expect(placePage(frame, { w: 54, h: 94 }, 54 / 94).trim).toEqual({ w: 50, h: 90 })
  })

  it('places a picture inside the item with its bleed', () => {
    const p = placePage(frame, null, 2)
    expect(p.page).toEqual({ w: 94, h: 47 })
    expect(p.stage).toEqual({ w: 94, h: 54 })
  })
})
