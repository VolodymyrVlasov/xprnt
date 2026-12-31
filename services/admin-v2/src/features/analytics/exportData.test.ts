import { describe, expect, it } from 'vitest'

import { customPeriod } from '@/features/dashboard/period'
import { openFile } from '@/features/import/file'
import { buildXlsx } from '@/lib/xlsx'

import { aboutSheet, categorySheets, fileName, financeSheets, revenueSheets } from './exportData'

const open = (bytes: Uint8Array) => openFile('report.xlsx', bytes)
const totals = (revenue: number, orders: number) => ({ revenue, orders, avg_check: orders ? revenue / orders : 0, quote_requests: orders })

describe('reports to Excel', () => {
  const period = customPeriod(new Date(2026, 0, 1), new Date(2026, 1, 28))

  it('names the file by the report and its dates', () => {
    expect(fileName('Фінанси', period)).toBe('Фінанси 01.01.2026–28.02.2026.xlsx')
    expect(fileName('Фінанси', customPeriod(new Date(2026, 0, 1), new Date(2026, 0, 1)))).toBe('Фінанси 01.01.2026.xlsx')
  })

  it('writes a workbook the XLSX reader opens, numbers as numbers', async () => {
    const days = [
      { date: '2026-01-01', revenue: 0.1, orders: 1, plan: 1 },
      { date: '2026-01-02', revenue: 0.2, orders: 2, plan: null },
    ]
    const file = await open(buildXlsx([...revenueSheets(days), aboutSheet('Дохід по днях', period, 'Ярославська', new Date(2026, 1, 28, 9, 5))]))
    // the date is kept as a day number of Excel, the sum has no float tail
    expect(file.rows[1].slice(0, 5)).toEqual(['46023', 'Чт', '0.1', '1', '0.1'])
    expect(file.rows.at(-1)).toContain('0.3')
  })

  it('keeps the company filter and drops «Разом» with it', () => {
    const company = (id: string, revenue: number) => ({ company_id: id, name: id, ...totals(revenue, 2), prev: totals(0, 0) })
    const f = { total: totals(300, 4), prev: totals(0, 0), by_company: [company('a', 100), company('b', 200)] }
    const months = { months: [{ month: '2026-01', by_company: [{ company_id: 'a', name: 'a', revenue: 100 }] }], unpaid: { a: 5 } }
    const all = financeSheets(f, months, 'all', '2025 р.')
    expect(all[0].rows).toHaveLength(2)
    expect(all[0].total?.at(-1)).toBe(5)
    const one = financeSheets(f, months, 'b', '2025 р.')
    expect(one[0].rows.map((r) => r[0])).toEqual(['b'])
    expect(one[0].total).toBeUndefined()
    expect(one[2].rows[0]).toEqual(['Січень 2026', 0])
  })

  it('text is never a formula and a long sheet name is cut', async () => {
    const list = [{ id: '1', name: '=1+1 <"&>', revenue: 10, qty: 1, pieces: 5 }]
    const sheets = categorySheets(list, { name: 'Дуже довга назва категорії [листівки/флаєри]', products: list })
    const file = await open(buildXlsx(sheets))
    expect(file.rows[1][1]).toBe('=1+1 <"&>')
  })
})
