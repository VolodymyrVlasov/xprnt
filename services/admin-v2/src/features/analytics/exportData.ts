// What goes into the Excel file of each report: the same numbers the page shows, as numbers.

import { format } from 'date-fns'
import { uk } from 'date-fns/locale'

import type { ChannelWeeks, FinanceMonths } from '@/features/dashboard/api'
import { parseYmd, type Period } from '@/features/dashboard/period'
import { planPct } from '@/features/dashboard/plan'
import type { Cell, Column, Sheet } from '@/lib/xlsx'
import type { ChannelStat, FinanceResponse, FinanceTotals, RevenuePoint, SalesChannel, TopCategory } from '@/types'

const day = (ymd: string) => format(parseYmd(ymd), 'dd.MM.yyyy')
const capital = (s: string) => s.replace(/^./, (x) => x.toUpperCase())
const ratio = (part: number, whole: number) => (whole > 0 ? part / whole : null)
/** as the server counted it, without the tail of float addition */
const uah = (v: number) => Math.round(v * 100) / 100

const money = (title: string): Column => ({ title, kind: 'money', width: 18 })
const int = (title: string, width = 16): Column => ({ title, kind: 'int', width })
const percent = (title: string): Column => ({ title, kind: 'percent', width: 14 })
const text = (title: string, width = 30): Column => ({ title, kind: 'text', width })

export function fileName(report: string, p: Period): string {
  return `${report} ${day(p.from)}${p.from === p.to ? '' : `–${day(p.to)}`}.xlsx`
}

/** the last sheet of every file: what was counted and when the file was made */
export function aboutSheet(report: string, p: Period, branch: string, made: Date, extra: [string, string][] = []): Sheet {
  return {
    name: 'Про звіт',
    columns: [text('Поле', 22), text('Значення', 48)],
    rows: [['Звіт', report], ['Період', `${day(p.from)} – ${day(p.to)}`], ['Філія', branch], ...extra, ['Файл створено', format(made, 'dd.MM.yyyy HH:mm')]],
  }
}

const totals = (t: FinanceTotals): [number, number, number, number] => [uah(t.revenue), t.orders, uah(t.avg_check), t.quote_requests]

export function financeSheets(f: FinanceResponse, months: FinanceMonths, companyId: string, previous: string): Sheet[] {
  const companies = companyId === 'all' ? f.by_company : f.by_company.filter((c) => c.company_id === companyId)
  const unpaid = (id: string) => months.unpaid[id] ?? 0
  const row = (name: string, t: FinanceTotals, debt: number): Cell[] => {
    const [revenue, orders, check, quotes] = totals(t)
    return [name, revenue, ratio(t.revenue, f.total.revenue), orders, orders ? check : null, quotes, ratio(orders, orders + quotes), uah(debt)]
  }
  const compared = (name: string, t: FinanceTotals, was: FinanceTotals): Cell[] => [name, ...totals(t), ...totals(was)]
  const inMonth = (m: FinanceMonths['months'][number], id: string) => m.by_company.find((c) => c.company_id === id)?.revenue ?? 0
  return [
    {
      name: 'За компаніями',
      columns: [text('Компанія'), money('Виручка, ₴'), percent('Частка'), int('Замовлення'), money('Середній чек, ₴'), int('Запити на розрахунок', 22), percent('Конверсія'), money('Неоплачено, ₴')],
      rows: companies.map((c) => row(c.name, c, unpaid(c.company_id))),
      total: companyId === 'all' ? row('Разом', f.total, f.by_company.reduce((s, c) => s + unpaid(c.company_id), 0)) : undefined,
    },
    {
      name: 'Порівняння',
      columns: [text('Компанія'), money('Виручка, ₴'), int('Замовлення'), money('Середній чек, ₴'), int('Запити', 12), money(`Виручка ${previous}, ₴`), int(`Замовлення ${previous}`, 20), money(`Середній чек ${previous}, ₴`), int(`Запити ${previous}`, 14)],
      rows: companies.map((c) => compared(c.name, c, c.prev)),
      total: companyId === 'all' ? compared('Разом', f.total, f.prev) : undefined,
    },
    {
      name: 'По місяцях',
      columns: [text('Місяць', 18), ...companies.map((c) => money(`${c.name}, ₴`)), ...(companies.length > 1 ? [money('Разом, ₴')] : [])],
      rows: months.months.map((m) => {
        const each = companies.map((c) => inMonth(m, c.company_id))
        return [capital(format(parseYmd(`${m.month}-01`), 'LLLL yyyy', { locale: uk })), ...each.map(uah), ...(companies.length > 1 ? [uah(each.reduce((s, v) => s + v, 0))] : [])]
      }),
    },
  ]
}

export function revenueSheets(series: RevenuePoint[]): Sheet[] {
  const sum = (f: (p: RevenuePoint) => number) => series.reduce((s, p) => s + f(p), 0)
  const planned = series.some((p) => p.plan !== null)
  const plan = sum((p) => p.plan ?? 0)
  // the share of the plan counts only the days that have one
  const done = sum((p) => (p.plan === null ? 0 : p.revenue))
  return [
    {
      name: 'По днях',
      columns: [{ title: 'Дата', kind: 'date', width: 14 }, text('День', 8), money('Дохід, ₴'), money('План, ₴'), percent('Виконання'), int('Замовлень', 14)],
      rows: series.map((p) => {
        const pct = planPct(p)
        return [p.date, capital(format(parseYmd(p.date), 'EEEEEE', { locale: uk })), uah(p.revenue), p.plan === null ? null : uah(p.plan), pct === null || !p.plan ? null : pct / 100, p.orders]
      }),
      total: ['Разом', null, uah(sum((p) => p.revenue)), planned ? uah(plan) : null, ratio(done, plan), sum((p) => p.orders)],
    },
  ]
}

export function categorySheets(categories: TopCategory[], chosen: { name: string; products: TopCategory[] } | null): Sheet[] {
  const whole = categories.reduce((s, c) => s + c.revenue, 0)
  const columns = (first: string): Column[] => [int('#', 6), text(first, 40), money('Виручка, ₴'), int('Замовлень', 14), int('Штук', 12), percent('Частка')]
  const rows = (list: TopCategory[], of: number): Cell[][] => list.map((c, i) => [i + 1, c.name, uah(c.revenue), c.qty, c.pieces, ratio(c.revenue, of)])
  return [
    { name: 'Категорії', columns: columns('Категорія'), rows: rows(categories, whole) },
    // the share of a product is of its category
    ...(chosen ? [{ name: `Топ · ${chosen.name}`, columns: columns('Товар'), rows: rows(chosen.products, categories.find((c) => c.name === chosen.name)?.revenue ?? 0) }] : []),
  ]
}

export function channelSheets(keys: SalesChannel[], label: (k: SalesChannel) => string, stats: ChannelStat[], weekly: ChannelWeeks, previous: string): Sheet[] {
  const all = stats.reduce((s, r) => s + r.orders, 0)
  return [
    {
      name: 'Канали',
      columns: [text('Канал', 18), int('Замовлень', 14), percent('Частка замовлень'), money('Виручка, ₴'), money('Середній чек, ₴'), int('Нових клієнтів'), percent('Конверсія звернень'), percent(`До ${previous}`)],
      rows: keys.map((k) => {
        const r = stats.find((x) => x.channel === k)
        const x = weekly.extra[k]
        return [
          label(k),
          r?.orders ?? null,
          r ? ratio(r.orders, all) : null,
          r ? uah(r.revenue) : null,
          r?.orders ? uah(r.revenue / r.orders) : null,
          x?.new_clients ?? null,
          // the site has no messages to count from
          x?.conversion == null || k === 'site' ? null : x.conversion / 100,
          x?.delta == null ? null : x.delta / 100,
        ]
      }),
    },
    {
      name: 'По тижнях',
      columns: [{ title: 'Тиждень з', kind: 'date', width: 14 }, ...keys.map((k) => int(label(k), 12))],
      rows: weekly.weeks.map((w) => [w.week, ...keys.map((k) => w[k] ?? 0)]),
    },
  ]
}
