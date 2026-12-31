import { describe, expect, it } from 'vitest'

import { draftsOf, unitFor, withNewGroup } from '../model'

const nom = { groups: [{ id: 'g1', name: 'Крейдований', unit: 'sheet' as const }], items: [] }
const rows = [
  ['1', 'Плівка біла 1,37', 'м.п.', 'Плівки'],
  ['2', 'Плівка прозора 1,05', 'м.п.', 'плівки '],
  ['3', 'Чашка біла', 'шт', 'Чашки'],
  ['4', 'Папір крейдований SRA3', 'арк', 'Крейдований'],
]
const items = () => draftsOf([{ kind: 'items', rows, mapping: ['code', 'name', 'unit', 'group'] }], nom, 'all').items

describe('a group made during the check', () => {
  it('takes the chosen row and the others of the same group of the file', () => {
    const next = withNewGroup(items(), ['n:1'], 'Плівки', 'new')
    expect(next.map((d) => d.groupId)).toEqual(['new', 'new', null, 'g1'])
  })
  it('without a group in the file only the chosen rows go there', () => {
    expect(withNewGroup(items(), ['n:3'], '', 'new').map((d) => d.groupId)).toEqual([null, null, 'new', 'g1'])
  })
  it('suggests the unit', () => {
    expect(items().map(unitFor)).toEqual(['mp', 'mp', 'pcs', 'sheet'])
  })
})
