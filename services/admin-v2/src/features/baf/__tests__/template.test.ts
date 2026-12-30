import { describe, expect, it } from 'vitest'

import { guessMapping } from '@/features/import/columns'
import type { Group, Unit } from '@/features/nomenclature/types'

import { FIELDS, guessKind, lacking } from '../fields'
import { bodyOf, checkAll, draftsOf } from '../model'
import type { BafIndex } from '../types'

/** the template a person fills in: docs/admin-design/specs/39-baf-import.md */
const HEADERS = ['Код', 'Найменування', 'Коротка назва', 'Артикул', 'Група', 'Одиниця', 'Собівартість', 'Залишок', 'Постачальник', 'Ширина мм', 'Висота мм', 'Довжина рулону м', 'Опис']
const ROWS = [
  ['', 'Папір мат 130 г SRA3', 'Мат 130', '', ' папір  крейдований ', 'арк', '2,10', '500', 'Постачальник 1', '320', '450', '', 'Для листівок'],
  ['', 'Плівка біла глянець', '', '', 'Плівки', 'м.п.', '62,00', '50', 'Постачальник 2', '1370', '', '50', ''],
  ['', 'Чашка біла', '', 'CUP330', 'Нема такої', 'шт', '58', '36', '', '', '', '', ''],
]
const group = (id: string, name: string, unit: Unit) => ({ id, name, unit }) as Group
const index: BafIndex = { contacts: [], companies: [], items: [], groups: [group('g1', 'Папір крейдований', 'sheet'), group('g2', 'Плівки', 'mp')], suppliers: [], orders: [] }

describe('the template of the nomenclature', () => {
  const mapping = guessMapping(HEADERS, FIELDS.items)
  const drafts = draftsOf([{ kind: 'items', rows: ROWS, mapping }], index, 'all')

  it('is recognised by its columns, the code may be empty', () => {
    expect(mapping).not.toContain(null)
    expect(guessKind(HEADERS)).toBe('items')
    expect(lacking('items', mapping)).toEqual([])
  })

  it('takes the group by its name and the sizes from their columns', () => {
    const checked = checkAll(drafts, index, new Map())
    expect(checked.items.map((r) => [r.state, r.reason])).toEqual([
      ['new', undefined],
      ['new', undefined],
      ['error', 'Виберіть групу: «Нема такої» не знайдено'],
    ])
    const [sheet, roll] = bodyOf(checked).items
    expect(sheet).toMatchObject({ bafCode: '', groupId: 'g1', shortName: 'Мат 130', description: 'Для листівок', carrier: 'sheet', w: 320, h: 450, cost: 2.1, stock: 500 })
    expect(roll).toMatchObject({ groupId: 'g2', carrier: 'roll', rollWidth: 1370, rollLengthM: 50, cost: 62, stock: 50 })
  })
})
