import type { CountLine, ReceiptLine, StockDoc } from '@/features/stock/types'

import { MAIN_BRANCH } from './nomenclature'

/**
 * Past documents of «Склад» (the numbers are invented). The balances of the nomenclature seed are the result
 * of them; documents of the finished orders are made by stockStore.ts from the orders themselves.
 */
export type SeedDoc = Pick<StockDoc, 'type' | 'number' | 'at' | 'author'> & Partial<StockDoc>

const receiptLine = (n: number, itemId: number, sizeId: string, packs: number, perPack: number, price: number | null): ReceiptLine => ({ id: `l${n}`, itemId, sizeId, packs, perPack, price })

export const SEED_DOCS: SeedDoc[] = [
  {
    type: 'receipt',
    number: 'ПН-124',
    at: '2026-11-25T09:40:00',
    author: 'Ірина Кардаш',
    state: 'draft',
    receipt: { supplierId: 'sp-pmu', invoiceNo: '8841', date: '2026-11-25', updateCost: true, lines: [receiptLine(1, 1842, 's0', 8, 250, 6.3), receiptLine(2, 1844, 's0', 4, 125, 7.7), receiptLine(3, 2210, 'w610', 2, 30, 62)] },
  },
  { type: 'writeoff', number: 'СП-31', at: '2026-11-24T12:05:00', author: 'Олександр Самек', reason: 'Брак', comment: 'Смуги після заміни барабана', lines: [{ branchId: MAIN_BRANCH, itemId: 1844, sizeId: 's0', roll: null, qty: -20, cost: 0 }] },
  { type: 'close', number: 'R-0377', at: '2026-11-14T09:20:00', author: 'Діана Кутова', comment: 'на гільзі 740 мм', lines: [{ branchId: MAIN_BRANCH, itemId: 2210, sizeId: 'w610', roll: 'R-0377', qty: -0.82, cost: 0 }] },
  {
    type: 'receipt',
    number: 'ПН-123',
    at: '2026-11-20T10:40:00',
    author: 'Володимир Власов',
    receipt: { supplierId: 'sp-papirus', invoiceNo: '2207', date: '2026-11-20', updateCost: false, lines: [receiptLine(1, 1836, 's0', 8, 250, 1.87), receiptLine(2, 1837, 's0', 4, 250, 2.2)] },
    lines: [
      { branchId: MAIN_BRANCH, itemId: 1836, sizeId: 's0', roll: null, qty: 2000, cost: 1.87 },
      { branchId: MAIN_BRANCH, itemId: 1837, sizeId: 's0', roll: null, qty: 1000, cost: 2.2 },
    ],
  },
  { type: 'writeoff', number: 'СП-30', at: '2026-11-19T09:55:00', author: 'Володимир Власов', reason: 'Пошкоджено', lines: [{ branchId: MAIN_BRANCH, itemId: 3003, sizeId: 's0', roll: null, qty: -2, cost: 0 }] },
  {
    type: 'receipt',
    number: 'ПН-118',
    at: '2026-11-10T13:12:00',
    author: 'Володимир Власов',
    receipt: { supplierId: 'sp-ritrama', invoiceNo: '514', date: '2026-11-10', updateCost: false, lines: [receiptLine(1, 2210, 'w610', 1, 30, 60.5)] },
    lines: [{ branchId: MAIN_BRANCH, itemId: 2210, sizeId: 'w610', roll: 'R-0431', qty: 30, cost: 36.91 }],
  },
  {
    type: 'count',
    number: 'ПО-6',
    at: '2026-11-02T18:30:00',
    author: 'Володимир Власов',
    lines: [
      { branchId: MAIN_BRANCH, itemId: 1838, sizeId: 's0', roll: null, qty: -150, cost: 0 },
      { branchId: MAIN_BRANCH, itemId: 1804, sizeId: 's0', roll: null, qty: 10, cost: 0 },
    ],
    count: { scope: 'all', showBook: true, lines: [countLine(1, 1838, 1650, 1500, 'Брак не списано'), countLine(2, 1804, 190, 200, 'Помилка накладної')] },
  },
]
function countLine(n: number, itemId: number, book: number, fact: number, reason: CountLine['reason']): CountLine {
  return { id: `c${n}`, itemId, sizeId: 's0', roll: null, text: String(fact), fact, book, inWork: 0, who: 'Володимир Власов', reason }
}

/** the open count: groups and what is already counted — differences from what should lie on the shelf */
export const SEED_COUNT = {
  number: 'ПО-7',
  at: '2026-11-25T10:12:00',
  author: 'Діана Кутова',
  groups: ['g-mondi', 'g-upm'],
  counted: [
    { itemId: 1836, diff: -20 },
    { itemId: 1837, diff: 0 },
    { itemId: 1838, diff: 10 },
    { itemId: 1806, diff: 0 },
  ],
}

export const seedDoc = (d: SeedDoc): StockDoc => ({ id: d.number, branchId: MAIN_BRANCH, state: 'posted', canceled: null, comment: '', reason: null, lines: [], receipt: null, costs: [], count: null, transfer: null, ...d })
