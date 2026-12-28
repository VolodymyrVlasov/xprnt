/** Import of templates from CSV and XLSX: reading a file, columns, states, points. */
import { deflateRawSync } from 'node:zlib'

import { describe, expect, it, vi } from 'vitest'

import { guessMapping, missingFields } from '@/features/import/columns'
import { dataOf, headersOf, openFile, toCsv } from '@/features/import/file'
import { check, type Draft, draftsOf, fieldsOf, guessKind, guessUnit, pointsSample, sizesSample } from '@/features/garments/import/model'
import { MAIN_MARKS, placeByHand, placedCount, placeFromFile, pointsOf } from '@/features/garments/model/photo'
import type { GarmentTemplate } from '@/features/garments/types'

import { seedGarments } from '../data/garments'

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined })
const { sourceIndex } = await import('../products')

const ix = sourceIndex()
const all = seedGarments(new Date())
const [legacy, men, women] = all
const utf = (s: string) => new TextEncoder().encode(s)

async function run(texts: string[], templates: GarmentTemplate[]) {
  const inputs = await Promise.all(
    texts.map(async (t) => {
      const f = await openFile('a.csv', utf(t))
      const headers = headersOf(f)
      const kind = guessKind(headers)
      const mapping = guessMapping(headers, fieldsOf(kind, ix))
      expect(missingFields(mapping, fieldsOf(kind, ix))).toEqual([])
      return { kind, rows: dataOf(f), mapping, unit: guessUnit(headers, dataOf(f), mapping) }
    }),
  )
  return draftsOf(inputs, templates, ix)
}
const SOLS = `Модель;Стать;Розмір;A;B;C;D;E;F;G
Sol's Legacy;Унісекс;L;71;61;21;17;23;;
Sol's Imperial;Чоловіча;M;70;54;17;16;16;;
Sol's Imperial;Жіноча;S;61;40;16;15;15;38;41
Sol's Imperial;Жіноча;M;64;42;17;16;15;40;43`

describe('file', () => {
  it('reads delimiters, quotes, encodings', async () => {
    expect((await openFile('a.csv', utf('\uFEFFа;б\r\n"1;2";"в ""г"""\r\n;\r\n'))).rows).toEqual([['а', 'б'], ['1;2', 'в "г"']])
    const comma = await openFile('a.csv', utf('Точка,X\n"Манжет, верх","0,2"'))
    expect(comma.csv?.delimiter).toBe(',')
    expect(dataOf(comma)).toEqual([['Манжет, верх', '0,2']])
    const cp = await openFile('a.csv', new Uint8Array([0xd0, 0xee, 0xe7, 0xec, 0xb3, 0xf0, 0x3b, 0x41, 0x0a, 0x4d, 0x3b, 0x37]))
    expect(cp.csv?.encoding).toBe('windows-1251')
    expect(cp.rows[0]).toEqual(['Розмір', 'A'])
    await expect(openFile('a.pdf', utf('x'))).rejects.toThrow('CSV або XLSX')
    await expect(openFile('a.xlsx', utf('not a zip'))).rejects.toThrow('Не вдалося прочитати')
  })
  it('reads every sheet of an XLSX', async () => {
    const sheet = (rows: string) => `<worksheet><sheetData>${rows}</sheetData></worksheet>`
    const f = await openFile(
      'a.xlsx',
      zip({
        'xl/workbook.xml': '<workbook><sheets><sheet name="Мірки &amp; інше" sheetId="1" r:id="rId2"/><sheet name="Друга" sheetId="2" r:id="rId1"/></sheets></workbook>',
        'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Target="worksheets/sheet2.xml" Id="rId1"/><Relationship Id="rId2" Target="worksheets/sheet1.xml"/></Relationships>',
        'xl/sharedStrings.xml': '<sst><si><t>Розмір</t></si><si><r><t xml:space="preserve">Ши</t></r><r><t>рина</t></r></si></sst>',
        'xl/worksheets/sheet1.xml': sheet('<row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>M</t></is></c><c r="B2" s="1"/><c r="C2"><v>53.500000000000007</v></c></row>'),
        'xl/worksheets/sheet2.xml': sheet('<row><c><v>1</v></c></row>'),
      }),
    )
    expect(f.rows).toEqual([['Розмір', '', 'Ширина'], ['M', '', '53.5']])
    expect(f.sheets?.map((s) => s.name)).toEqual(['Мірки & інше', 'Друга'])
  })
})

describe('sizes', () => {
  it('the letters of Sol’s give a new template, an update and no change', async () => {
    const drafts = await run([SOLS], [legacy, men])
    const [a, b, c] = check(drafts, [legacy, men], ix)
    expect([a.state, b.state, c.state]).toEqual(['same', 'same', 'new'])
    expect(c.template).toMatchObject({ name: "Sol's Imperial жіноча", attributes: { Модель: 'Imperial', Стать: 'Жіноча' }, fit: 'waist' })
    expect(c.template.sizes[0]).toEqual({ size: 'S', width: 400, length: 610, shoulder: 340, neckWidth: 150, neckDepth: 100, sleeveLength: 160, sleeveWidth: 150, waist: 380, hem: 410 })
    expect([...c.estimated].sort()).toEqual(['M:neckDepth', 'M:shoulder', 'S:neckDepth', 'S:shoulder'])
  })
  it('an update keeps the sizes that are not in the file, the photo and the name', async () => {
    const [a] = check(await run([SOLS.replace(';71;', ';72;')], all), all, ix)
    expect(a.state).toBe('update')
    expect(a.template.sizes.map((s) => s.size)).toEqual(legacy.sizes.map((s) => s.size))
    expect(a.template.sizes[3].length).toBe(720)
    expect(a.template.photos).toEqual(legacy.photos)
    expect(a.template.name).toBe(legacy.name)
  })
  it('names what is wrong and accepts the correction', async () => {
    const drafts = await run([SOLS.replace(';61;40;', ';6,1;40;')], [])
    const c = check(drafts, [], ix)[2]
    expect(c.error).toBe('S, виріб, довжина: від 250 до 1200 мм')
    const fixed: Draft = { ...drafts[2], rows: drafts[2].rows.map((r, i) => (i ? r : { ...r, values: { ...r.values, length: 610, shoulder: 350 } })) }
    const ok = check([fixed], [], ix)[0]
    expect(ok.state).toBe('new')
    expect(ok.estimated.has('S:shoulder')).toBe(false)
  })
  it('a size twice, an unknown model and two rows for one model are errors', async () => {
    const error = async (csv: string) => check(await run([csv], []), [], ix).map((c) => c.error)
    expect(await error(`${SOLS}\nSol's Legacy;Унісекс;L;71;61;21;17;23;;`)).toContain('Розмір L є у файлі двічі')
    expect(await error('Модель;Стать;Розмір;A;B;C;D;E\nНевідома;Унісекс;L;71;61;21;17;23')).toEqual(['Заповніть поле «Модель»'])
    expect((await error('Модель;Стать;Розмір;A;B;C;D;E\nLegacy;Унісекс;L;71;61;21;17;23\nSol Legacy;Унісекс;M;71;61;21;17;23'))[1]).toBe('Та сама модель, що й «Legacy»')
  })
  it('2XL is XXL of the nomenclature; millimetres are recognised', async () => {
    const [d] = await run(['Лекало;Розмір;Ширина;Довжина;Горло ширина;Рукав довжина;Рукав ширина\nSol’s Legacy;2xl;670;760;170;210;240'], all)
    expect(d.rows).toEqual([{ size: 'XXL', values: { width: 670, length: 760, neckWidth: 170, sleeveLength: 210, sleeveWidth: 240 } }])
  })
})

describe('points', () => {
  const front = legacy.photos!.front!
  it('the samples of a template change nothing when imported back', async () => {
    for (const t of [legacy, women]) {
      const [c, ...rest] = check(await run([toCsv(sizesSample(t, ix)), toCsv(pointsSample(t))], all), all, ix)
      expect(rest).toEqual([])
      expect(c.state).toBe('same')
    }
  })
  it('a file moves only the points nobody has put by hand', () => {
    const guess = placeByHand({ ...front, placed: {} }, ['S'])
    const next = placeFromFile(guess, { ...pointsOf(front), S: [1, 1], P: [30, 50] })
    expect(next.marks.S).toEqual(guess.marks.S)
    expect(next.marks.P[0]).toBeCloseTo(8 + 0.3 * (front.pxW - 16), 0)
    expect(placedCount(next)).toBe(MAIN_MARKS.length)
    expect(next.placed).toMatchObject({ S: 'hand', P: 'file' })
    // every point of a photo made before the state existed is put by hand
    expect(placeFromFile(front, { P: [1, 1] })).toBe(front)
  })
  it('wait for the photo of their side', async () => {
    const csv = 'Лекало;Сторона;Точка;X, %;Y, %;Стан\nSol’s Legacy;Спина;Пахва;20,0;48,8;розставлено\nSol’s Legacy;Спина;Манжет, низ;;;не розставлено'
    const [c] = check(await run([csv], all), all, ix)
    expect(c.state).toBe('update')
    expect(c.template.points).toEqual({ back: { P: [20, 48.8] } })
    expect(c.template.sizes).toEqual(legacy.sizes)
  })
  it('a new template needs sizes, a point must be inside the photo', async () => {
    const error = async (row: string) => check(await run([`Лекало;Сторона;Точка;X;Y\n${row}`], all), all, ix)[0].error
    expect(await error('Нове;Перед;Пахва;20;48')).toBe('Немає розмірів для цього лекала')
    expect(await error('Sol’s Legacy;Перед;Пахва;120;48')).toBe('Пахва: X і Y від 0 до 100 %')
    expect(await error('Sol’s Legacy;Перед;Кишеня;20;48')).toBe('Невідома точка «Кишеня»')
  })
})

/** a small zip: one entry is stored, the others are packed */
function zip(files: Record<string, string>): Uint8Array {
  const parts: Buffer[] = []
  const list: Buffer[] = []
  let at = 0
  Object.entries(files).forEach(([path, text], i) => {
    const raw = Buffer.from(text)
    const data = i ? deflateRawSync(raw) : raw
    const name = Buffer.from(path)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(name.length, 26)
    const entry = Buffer.alloc(46)
    entry.writeUInt32LE(0x02014b50, 0)
    entry.writeUInt16LE(i ? 8 : 0, 10)
    entry.writeUInt32LE(data.length, 20)
    entry.writeUInt32LE(raw.length, 24)
    entry.writeUInt16LE(name.length, 28)
    entry.writeUInt32LE(at, 42)
    parts.push(local, name, data)
    list.push(entry, name)
    at += 30 + name.length + data.length
  })
  const directory = Buffer.concat(list)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(Object.keys(files).length, 10)
  end.writeUInt32LE(at, 16)
  return new Uint8Array(Buffer.concat([...parts, directory, end]))
}
