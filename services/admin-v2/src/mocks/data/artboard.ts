/**
 * Hand-written rows copied from the artboards (docs/admin-design/screens/03-dashboard, 04-analytics).
 * The prototype reproduces them exactly for the default period; other periods are generated.
 */
import type { AttentionItem, ChannelStat, FinanceTotals, ReadyOrder } from '@/types'

export const SELLER_COMPANIES = [
  { id: 'c0a8f0e2-0001-4000-8000-000000000001', name: 'ТОВ «Ікспрінт»', edrpou_code: '44123456' },
  { id: 'c0a8f0e2-0001-4000-8000-000000000002', name: 'ФОП Литвин О. В.', edrpou_code: '3012345678' },
  { id: 'c0a8f0e2-0001-4000-8000-000000000003', name: 'ФОП Гнатюк Т. М.', edrpou_code: '3198765432' },
]

/** Finance widget, period «Тиждень» = 23–25.11.2026, compared with 16–18.11 */
export const FINANCE_WEEK = {
  from: '2026-11-23',
  to: '2026-11-25',
  by_company: [
    { revenue: 112_300, orders: 35, avg_check: 3209, quote_requests: 15 },
    { revenue: 41_870, orders: 14, avg_check: 2991, quote_requests: 6 },
    { revenue: 14_250, orders: 5, avg_check: 2850, quote_requests: 2 },
  ] satisfies FinanceTotals[],
  total: { revenue: 168_420, orders: 54, avg_check: 3119, quote_requests: 23 } satisfies FinanceTotals,
  prev: { revenue: 153_388, orders: 48, avg_check: 3082, quote_requests: 27 } satisfies FinanceTotals,
}

/** Revenue by day 01–25.11.2026 (bar tooltips of «Дохід по днях»). 25.11 adjusted by +10 ₴ so the sum equals the headline 1 284 560 ₴. */
export const REVENUE_NOV_2026 = [
  43_650, 56_120, 49_890, 37_410, 28_060, 53_000, 59_240, 81_060, 46_770, 53_000, 40_530, 31_180, 56_120,
  62_360, 68_590, 59_240, 49_890, 37_410, 34_300, 53_000, 65_480, 71_710, 56_120, 46_770, 43_660,
]

export const REVENUE_PLAN_AMOUNT = 1_500_000

/** Top-5 categories for the default period */
export const TOP_CATEGORIES = [
  { name: 'Наліпки', revenue: 312_400, qty: 118 },
  { name: 'Буклети', revenue: 176_200, qty: 33 },
  { name: 'Візитки', revenue: 148_900, qty: 96 },
  { name: 'Листівки', revenue: 121_700, qty: 64 },
  { name: 'Постери', revenue: 98_300, qty: 41 },
  { name: 'Банери', revenue: 74_600, qty: 22 },
  { name: 'Календарі', revenue: 52_100, qty: 18 },
]

export const CATEGORY_PRODUCTS: Record<string, string[]> = {
  Наліпки: ['Наліпки круглі Ø 50 мм', 'Наліпки на аркушах А4', 'Наліпки прямокутні 40 × 60 мм', 'Наліпки з вирубкою', 'Наліпки прозорі'],
  Буклети: ['Буклет А4 → А5, 2 фальци', 'Буклет А4 → євро', 'Каталог А5 на скобі, 16 с.', 'Буклет А3 → А4', 'Меню А4, ламінація'],
  Візитки: ['Візитки 90 × 50 мм, 4+4', 'Візитки з ламінацією soft-touch', 'Візитки 4+0', 'Візитки на дизайнерському папері', 'Візитки з тисненням'],
  Листівки: ['Листівки А6', 'Листівки А5', 'Листівки євро', 'Флаєри 100 × 210 мм', 'Листівки А4'],
  Постери: ['Постер А2', 'Постер А1', 'Постер А3', 'Постер 50 × 70 см', 'Постер на фотопапері'],
  Банери: ['Банер 3 × 1 м', 'Банер 2 × 1 м', 'Roll-up 85 × 200 см', 'Банер сітка', 'X-банер'],
  Календарі: ['Календар настінний перекидний', 'Календар квартальний', 'Календар-будиночок', 'Кишеньковий календар', 'Календар-плакат А2'],
}

export const CHANNELS_WEEK: ChannelStat[] = [
  { channel: 'site', orders: 168, revenue: 498_300 },
  { channel: 'telegram', orders: 132, revenue: 401_200 },
  { channel: 'viber', orders: 71, revenue: 216_540 },
  { channel: 'email', orders: 41, revenue: 168_520 },
]

export const ATTENTION: AttentionItem[] = [
  { order_id: 'o-w2471', order_number: 'W-2471', customer_name: 'ТОВ «Сінергія Мед»', status: 'paid', reason_kind: 'overdue', severity: 'error', reason: 'Прострочено на 3 дн.' },
  { order_id: 'o-w2477', order_number: 'W-2477', customer_name: 'ТОВ «Агро-Схід»', status: 'postprint', reason_kind: 'overdue', severity: 'error', reason: 'Прострочено на 1 дн.' },
  { order_id: 'o-w2480', order_number: 'W-2480', customer_name: 'Studio Brava', status: 'execution', reason_kind: 'preflight', severity: 'warning', reason: 'Макет: 150 dpi' },
  { order_id: 'o-w2479', order_number: 'W-2479', customer_name: 'Іван Петренко', status: 'pending', reason_kind: 'unpaid', severity: 'warning', reason: 'Не оплачено 1 дн.' },
  { order_id: 'o-o0929', order_number: 'O-0929', customer_name: 'ТОВ «Будмаркет Захід»', status: 'pending', reason_kind: 'unpaid', severity: 'warning', reason: 'Рахунок не оплачено 6 дн.' },
]

export const READY_ORDERS: ReadyOrder[] = [
  { order_id: 'o-o0936', order_number: 'O-0936', customer_name: 'ГО «Відкрите місто»', summary: 'Листівки А6 · 2 000 шт' },
  { order_id: 'o-w2476', order_number: 'W-2476', customer_name: 'Кондитерська «Мед і Мак»', summary: 'Наліпки на аркушах · 120 арк.' },
  { order_id: 'o-o0941', order_number: 'O-0941', customer_name: 'ФОП Мельничук Р. С.', summary: 'Візитки 90 × 50 мм · 500 шт' },
  { order_id: 'o-w2474', order_number: 'W-2474', customer_name: 'ТОВ «Сінергія Мед»', summary: 'Буклет А4 → А5 · 300 шт' },
]

/** Production schedule 25.11.2026 (Widget-Schedule, day) */
export const SCHEDULE_DAY_JOBS = [
  { order_number: 'W-2481', operation: 'Друк наліпок Ø 50 мм · 1 000 шт', start: '10:00', duration: 90 },
  { order_number: 'O-0938', operation: 'Візитки 90 × 50 мм · 200 шт', start: '11:30', duration: 40 },
  { order_number: 'W-2486', operation: 'Листівки А6 · 500 шт', start: '12:10', duration: 50 },
  { order_number: 'W-2484', operation: 'Постер А2 · 10 шт', start: '13:40', duration: 50 },
  { order_number: 'W-2483', operation: 'Вирубка наліпок 40 × 60 мм', start: '14:30', duration: 90 },
  { order_number: 'O-0937', operation: 'Візитки 90 × 50 мм · 500 шт', start: '16:40', duration: 40 },
]

/** Busy % per hour (10…18) for the week 23–27.11 (Dashboard-Prepress, week view) */
export const SCHEDULE_WEEK_LOAD: Record<string, number[]> = {
  '2026-11-23': [100, 100, 80, 33, 0, 60, 100, 100, 30],
  '2026-11-24': [100, 80, 100, 33, 0, 100, 70, 50, 0],
  '2026-11-26': [50, 70, 30, 33, 0, 20, 0, 0, 0],
  '2026-11-27': [30, 30, 0, 0, 0, 0, 0, 0, 0],
}

export const NAV_COUNTERS = {
  admin: { notifications: 4, orders: 18, preflight: 3 },
  manager: { notifications: 2, orders: 9, preflight: 0 },
  prepress: { notifications: 3, orders: 0, preflight: 3 },
  postpress: { notifications: 1, orders: 0, preflight: 0 },
}
