import { describe, expect, it } from 'vitest'

import { addAttribute, colorValues, removeAttribute, setColors, toggleColors } from '../attributes'

const items = [{ attributes: { Колір: 'Синя' } }, { attributes: { Колір: 'Біла' } }, { attributes: { Колір: 'Синя' } }, {}]

describe('characteristics of a group', () => {
  it('names do not repeat', () => {
    const v = addAttribute({ attributes: [], swatches: {} }, ' Колір ')!
    expect(v.attributes).toEqual(['Колір'])
    expect(addAttribute(v, 'колір')).toBeNull()
    expect(addAttribute(v, ' ')).toBeNull()
  })
  it('colours: every value starts white, a colour without an item stays', () => {
    let v = toggleColors({ attributes: ['Колір'], swatches: {} }, items, 'Колір', true)
    expect(v.swatches).toEqual({ Колір: { Синя: ['#ffffff'], Біла: ['#ffffff'] } })
    v = setColors(v, 'Колір', 'Хамелеон', ['#000000', '#ffffff'])
    expect(colorValues(v, items, 'Колір')).toEqual(['Синя', 'Біла', 'Хамелеон'])
    expect(setColors(v, 'Колір', 'Синя', []).swatches['Колір']).not.toHaveProperty('Синя')
    expect(toggleColors(v, items, 'Колір', false).swatches).toEqual({})
    expect(removeAttribute(v, 'Колір')).toEqual({ attributes: [], swatches: {} })
  })
})
