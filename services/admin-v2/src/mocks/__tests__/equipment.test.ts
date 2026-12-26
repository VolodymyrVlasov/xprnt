import { describe, expect, it } from 'vitest'

import { seedGroups, seedItems } from '../data/nomenclature'
import { addEvent, createEquipmentState, deleteFolder, deriveStatus, nomenclatureEquipment, optionUsage, removeOptionEverywhere, removeOptionFromFinishing } from '../equipmentStore'

const ev = (equipmentId: string, type: 'breakdown' | 'restored', at: string) => ({ equipmentId, type, comment: 'x', photos: [], at, author: 'Тест' })

describe('status is derived from events', () => {
  it('no events → working; the latest event decides', () => {
    const st = createEquipmentState()
    expect(deriveStatus(st.events, 'eq-tm350')).toBe('working')
    expect(deriveStatus(st.events, 'eq-c8000w')).toBe('repair')
    // C4065: breakdown, then restored
    expect(deriveStatus(st.events, 'eq-4065')).toBe('working')
  })

  it('breakdown → repair, restore → working', () => {
    const st = createEquipmentState()
    const a = addEvent(st, ev('eq-tm350', 'breakdown', '2026-12-22T10:00:00'))
    expect(a.ok && a.status).toBe('repair')
    const b = addEvent(st, ev('eq-tm350', 'restored', '2026-12-22T12:00:00'))
    expect(b.ok && b.status).toBe('working')
  })

  it('409: breakdown of a machine in repair, restore of a working one', () => {
    const st = createEquipmentState()
    expect(addEvent(st, ev('eq-c8000w', 'breakdown', '2026-12-22T10:00:00'))).toMatchObject({ ok: false, status: 409 })
    expect(addEvent(st, ev('eq-4065', 'restored', '2026-12-22T10:00:00'))).toMatchObject({ ok: false, status: 409 })
  })

  it('422: an empty comment', () => {
    const st = createEquipmentState()
    expect(addEvent(st, { ...ev('eq-tm350', 'breakdown', '2026-12-22T10:00:00'), comment: '  ' })).toMatchObject({ ok: false, status: 422 })
  })
})

describe('folders', () => {
  it('deleting a folder leaves its machines without a folder and lifts its subfolders to the parent', () => {
    const st = createEquipmentState()
    st.folders.push({ id: 'ef-sub', parentId: 'ef-print', name: 'Цифра', order: 0 }, { id: 'ef-subsub', parentId: 'ef-sub', name: 'SRA3', order: 0 })
    deleteFolder(st, 'ef-sub')
    expect(st.folders.find((f) => f.id === 'ef-subsub')?.parentId).toBe('ef-print')
    deleteFolder(st, 'ef-print')
    expect(st.folders.find((f) => f.id === 'ef-subsub')?.parentId).toBeNull()
    expect(st.items.find((i) => i.id === 'eq-4065')?.folderId).toBeNull()
    expect(st.items.find((i) => i.id === 'eq-6560')?.folderId).toBe('ef-cut')
  })
})

describe('GET /equipment for nomenclature', () => {
  it('is derived from the same machines: options → modes, no kind', () => {
    const st = createEquipmentState()
    const list = nomenclatureEquipment(st)
    expect(list).toHaveLength(st.items.length)
    const c4065 = list.find((e) => e.id === 'eq-4065')!
    expect(c4065).toEqual({
      id: 'eq-4065',
      name: 'Konica Minolta C4065',
      short: 'KM C4065',
      modes: ['CMYK 4+0', 'CMYK 4+4', 'K 1+0', 'K 1+1'].map((name, i) => ({ id: ['cmyk40', 'cmyk44', 'k10', 'k11'][i], name, required: false, toggleable: true })),
    })
    expect(list.find((e) => e.id === 'eq-tm350')?.modes).toEqual([{ id: 'std', name: 'Пігментний 4+0', required: true, toggleable: false }])
    // an edit of the machine shows up in the derived list
    st.items.find((i) => i.id === 'eq-4065')!.options[0].name = 'CMYK 4+0 · SRA3'
    expect(nomenclatureEquipment(st).find((e) => e.id === 'eq-4065')?.modes[0].name).toBe('CMYK 4+0 · SRA3')
  })
})

describe('deleting an option cleans nomenclature bindings', () => {
  it('removes the id from one finishing', () => {
    const fin = { print: [{ equipmentId: 'eq-4065', modes: ['cmyk40', 'k10'] }], cut: [], coatings: [] }
    expect(removeOptionFromFinishing(fin, 'eq-4065', 'k10')).toBe(true)
    expect(fin.print[0].modes).toEqual(['cmyk40'])
    expect(removeOptionFromFinishing(fin, 'eq-6560', 'k10')).toBe(false)
  })

  it('removes it from every group and item binding', () => {
    const groups = seedGroups()
    const items = seedItems()
    const usage = [{ equipmentId: 'eq-4065', modeId: 'cmyk40', products: ['Листівки'] }]
    const use = (opt: string) => optionUsage(groups, items, opt === 'cmyk40' ? usage : [], 'eq-4065', opt)
    expect(use('k10').groups.length + use('k10').items.length).toBeGreaterThan(0)
    expect(use('cmyk40').products).toEqual(['Листівки'])
    removeOptionEverywhere(groups, items, 'eq-4065', 'k10')
    removeOptionEverywhere(groups, items, 'eq-4065', 'cmyk40')
    usage.length = 0
    expect(use('k10')).toEqual({ groups: [], items: [], products: [] })
    expect(use('cmyk40')).toEqual({ groups: [], items: [], products: [] })
    // other options of the machine stay
    expect(use('cmyk44').groups.length).toBeGreaterThan(0)
  })
})
