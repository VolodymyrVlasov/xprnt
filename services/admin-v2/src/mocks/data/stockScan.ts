import type { ScanFile, ScanKind, ScanLine, ScanTotals } from '@/features/stock/types'

/** what the model answers: the text of the document and its guesses. No model is connected, the documents are INVENTED. */
export interface Reading extends ScanTotals {
  kind: ScanKind
  number: string
  supplierName: string
  lines: ScanLine[]
  /** row → item of the nomenclature; sure = false asks the person to check */
  guesses: Record<string, { itemId: number; sizeId: string; sure: boolean }>
}
type Row = [text: string, unit: string, qty: number, price: number, guess?: [itemId: number, sizeId: string, sure: boolean]]

function reading(kind: ScanKind, number: string, supplierName: string, withVat: boolean, rows: Row[]): Reading {
  const lines = rows.map(([text, unit, qty, price], i): ScanLine => ({ id: `${number}-${i + 1}`, text, unit, qty, price, sum: Math.round(qty * price * 100) / 100 }))
  const sum = lines.reduce((s, l) => s + l.sum!, 0)
  const total = Math.round((withVat ? sum : sum * 1.2) * 100) / 100
  const net = Math.round((total / 1.2) * 100) / 100
  const guesses = Object.fromEntries(rows.flatMap(([, , , , g], i) => (g ? [[lines[i].id, { itemId: g[0], sizeId: g[1], sure: g[2] }]] : [])))
  return { kind, number, supplierName, withVat, vatRate: 20, lines, net, vat: Math.round((total - net) * 100) / 100, total, guesses }
}

export const SCAN_SAMPLES: Record<string, { file: string; type: string; reading: Reading }> = {
  waybill: {
    file: 'nakladna-8907.pdf',
    type: 'application/pdf',
    reading: reading('waybill', '8907', 'ПМУ', false, [
      ['Папір Color Copy 200 г/м2 SRA3, пач. 250 арк', 'пач', 8, 1281.25, [1842, 's0', true]],
      ['Папір Color Copy 280 г/м2 SRA3, пач. 125 арк', 'пач', 4, 895, [1844, 's0', true]],
      ['Папір мат. для плотера 180 г, 0,610×30 м', 'рул', 2, 945.5, [2210, 'w610', false]],
      ['Стакан сублім. білий 310 мл АА', 'шт', 36, 45],
    ]),
  },
  invoice: {
    file: 'rakhunok-512.pdf',
    type: 'application/pdf',
    reading: reading('invoice', '512', 'Папірус Україна', true, [
      ['Папір офс. Color Copy 90 г SRA3 (500 арк)', 'пач', 4, 950, [1836, 's0', true]],
      ['Папір офс. Color Copy 100 г SRA3 (500 арк)', 'пач', 3, 1125, [1837, 's0', true]],
    ]),
  },
  photo: {
    file: 'foto-2291.jpg',
    type: 'image/jpeg',
    reading: reading('waybill', '2291', 'Папірус Україна', true, [
      ['Папір офс. Color Copy 90 г SRA3 (500 арк)', 'пач', 4, 950, [1836, 's0', true]],
      ['Папір офс. Color Copy 100 г SRA3 (500 арк)', 'пач', 2, 1125, [1837, 's0', true]],
    ]),
  },
}

const TITLE: Record<ScanKind, string> = { waybill: 'Видаткова накладна', invoice: 'Рахунок на оплату' }
export function sampleFile(key: string, date: string): ScanFile {
  const { file, type, reading: r } = SCAN_SAMPLES[key]
  return { id: crypto.randomUUID(), name: file, type, url: null, paper: { title: `${TITLE[r.kind]} № ${r.number} від ${date.split('-').reverse().join('.')}`, supplierName: r.supplierName, lines: r.lines, withVat: r.withVat, vatRate: r.vatRate, net: r.net, vat: r.vat, total: r.total } }
}
