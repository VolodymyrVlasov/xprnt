import { STATE_LABEL } from '@/features/shipments/model'
import type { BafOrder } from '@/features/baf/types'
import type { ItemWork } from '@/features/production/types'
import type { Consumption } from '@/features/stock/types'
import { cents, MERGED_STATE_LABEL } from '@/features/merged/model'
import type { OrderMergedInfo, SuperOrder } from '@/features/merged/types'
import type { OrderMoney, PayWay, Posting, Receipt } from '@/features/money/types'
import { LIFECYCLE, ORDER_STATUS_LABEL, stageIndex } from '@/lib/status'
import type { Order, OrderStatus } from '@/types'
import type { DocItem, OrderEvent, OrderHistory, RelatedDoc, RelatedResponse } from '@/types/orderDoc'
import { stateOf } from '../shipmentStore'
import { isError, seedFailed, seedFinding, seedHash, sheetMachine } from './prepress'

/**
 * Synthetic document data for seeded orders (specs/21-detail, 11-odocs): line items from the order
 * summary (W-2481 exactly as on Order-Detail), the past history, related documents and reports.
 * Deterministic per order number.
 */

/** materials of the seeded items by their names — mock, a calculated item brings its own */
const SEED_MATERIAL = { sheet: 1806, sticker: 1828, lamination: 1853, poster: 2210, banner: 1833 }
function seedConsumption(name: string, qty: number, sheets: number): Consumption[] {
  const n = name.toLowerCase()
  if (n.startsWith('наліп') || n.startsWith('стікер')) return [{ itemId: SEED_MATERIAL.sticker, qty: sheets }]
  if (n.startsWith('банер') || n.startsWith('roll') || n.startsWith('x-')) return [{ itemId: SEED_MATERIAL.banner, qty: Math.min(10, qty) * 2 }]
  if (n.startsWith('постер') || n.includes('плакат')) return [{ itemId: SEED_MATERIAL.poster, qty: Math.min(10, qty) * 0.25 }]
  return [{ itemId: SEED_MATERIAL.sheet, qty: sheets }, ...(/ламінац|софт|soft/.test(n) ? [{ itemId: SEED_MATERIAL.lamination, qty: sheets }] : [])]
}

/** operations of the seeded items by their names — mock, a calculated item brings its own (CalculateResponse.work) */
function seedWork(name: string, qty: number, sheets: number): ItemWork {
  const s = (op: string, n: number) => ({ op, qty: n })
  const color = s('eq:eq-4065/cmyk40', sheets)
  const both = s('eq:eq-4065/cmyk44', sheets * 2)
  const format = s('nom:g-cutformat', Math.ceil(sheets / 25) * 4)
  const n = name.toLowerCase()
  if (n.startsWith('наліп') || n.startsWith('стікер')) return { steps: [color, ...(n.includes('кругл') ? [s('nom:g-stickerlam', sheets)] : []), s('eq:eq-plotter/kiss', Math.max(1, Math.round(sheets * 3)))], dryHours: 0 }
  if (n.startsWith('банер') || n.startsWith('постер') || n.startsWith('roll') || n.startsWith('x-') || n.includes('плакат')) {
    const m2 = Math.min(60, qty) * (n.startsWith('банер') || n.startsWith('roll') ? 3 : 0.5)
    return { steps: [s('eq:eq-tm350/std', m2), s('eq:eq-roller/format', Math.ceil(m2 / 2))], dryHours: 0 }
  }
  if (n.startsWith('буклет')) return { steps: [both, format, s('nom:g-crease', qty)], dryHours: 0 }
  if (n.startsWith('каталог') || n.startsWith('календар настінний') || n.startsWith('календар перекидний')) return { steps: [both, format, s('nom:g-binding', qty)], dryHours: 0 }
  if (n.includes('soft') || n.includes('софт') || n.includes('ламінац')) return { steps: [both, s('nom:g-cold', sheets * 0.28), format], dryHours: 4 }
  return { steps: [n.startsWith('візит') ? both : color, format], dryHours: 0 }
}

export const hash = seedHash
const fmtQty = (n: number) => n.toLocaleString('uk-UA').replace(/ /g, ' ')

const W2481: Array<Omit<DocItem, 'id' | 'layoutOk' | 'preflightOk' | 'imposeOk'>> = [
  {
    name: 'Наліпка кругла, плівка біла глянцева',
    params: 'Ø 50 мм · 4+0 · ламінація матова · плотерна порізка',
    qty: 1000,
    unit: 'шт',
    price: 2140,
    discount: 0,
    minutes: 70,
    materials: [
      { name: 'Плівка самоклеюча біла глянцева · Raflatac', qty: '3,42 м²' },
      { name: 'Друк 4+0 · цифровий', qty: '42 арк. SRA3' },
      { name: 'Ламінація матова 30 мкм', qty: '3,42 м²' },
      { name: 'Плотерна порізка по контуру', qty: '1 000 шт' },
    ],
    files: {
      layout: 'stickers_round_50mm.pdf',
      imposition: 'W-2481_1 - ПлБГ 4+0 - Ø50 мм (1000 шт) - 42 арк.pdf',
      cutting: 'W-2481_1 - ПлБГ - Ø50 мм - контур.plt',
      map: 'W-2481_1 - карта порізки.pdf',
    },
  },
  {
    name: 'Візитки, крейдований 350 г/м²',
    params: '90 × 50 мм · 4+4 · софт-тач · гільйотина',
    qty: 500,
    unit: 'шт',
    price: 1150,
    discount: 0,
    minutes: 35,
    materials: [
      { name: 'Папір крейдований 350 г/м² · SRA3', qty: '21 арк.' },
      { name: 'Друк 4+4 · цифровий', qty: '21 арк. SRA3' },
      { name: 'Ламінація софт-тач', qty: '21 арк.' },
      { name: 'Різання на гільйотині', qty: '1 операція' },
    ],
    files: { layout: 'vizytky_ivanenko.pdf', imposition: 'W-2481_2 - Віз 4+4 - 90×50 (500 шт) - 21 арк.pdf' },
  },
  {
    name: 'Листівки А6, крейдований 300 г/м²',
    params: '105 × 148 мм · 4+0 · УФ-лак вибірковий',
    qty: 300,
    unit: 'шт',
    price: 1570,
    discount: 0,
    minutes: 40,
    materials: [
      { name: 'Папір крейдований 300 г/м² · SRA3', qty: '38 арк.' },
      { name: 'Друк 4+0 · цифровий', qty: '38 арк. SRA3' },
      { name: 'УФ-лак вибірковий', qty: '38 арк.' },
      { name: 'Різання на гільйотині', qty: '1 операція' },
    ],
    files: { layout: 'postcards_a6_v3.pdf', imposition: 'W-2481_3 - Лис 4+0 - А6 (300 шт) - 38 арк.pdf' },
  },
]

/** Line items of a seeded order: from «Листівки А6 · 2 000 шт; Наліпки …» (prices split the total). */
export function generateItems(o: Order): DocItem[] {
  const st = stageIndex(o.status)
  // an error found in the file stops the line before printing; later it has been accepted by a person
  const flags = (i: number, work?: ItemWork) => {
    const layoutOk = st >= 1 || i === 0
    const stopped = st < stageIndex('printing') && isError(seedFinding(o.number, i + 1, Boolean(o.preflight_warning)))
    const failed = o.status === 'execution' && Boolean(work && sheetMachine({ work } as DocItem)) && seedFailed(o.number, i + 1)
    return { layoutOk, preflightOk: layoutOk && !stopped, imposeOk: st >= stageIndex('execution') && !stopped && !failed }
  }
  if (o.number === 'W-2481') return W2481.map((x, i) => ({ ...x, work: seedWork(`${x.name} ${x.params}`, x.qty, [42, 21, 38][i]), consumption: seedConsumption(`${x.name} ${x.params}`, x.qty, [42, 21, 38][i]), id: `${o.id}-i${i + 1}`, ...flags(i) }))
  const pieces = o.summary
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean)
  const total = Number(o.total_price)
  const weights = pieces.map((_, i) => 1 + ((hash(o.number + i) % 5) / 4))
  const wsum = weights.reduce((a, b) => a + b, 0)
  let left = total
  return pieces.map((piece, i) => {
    const [name, qtyText = '100 шт'] = piece.split(' · ')
    const m = qtyText.match(/([\d\s]+)\s*(\S+)/)
    const qty = m ? Number(m[1].replace(/\s/g, '')) : 100
    const unit = m?.[2] ?? 'шт'
    const price = i === pieces.length - 1 ? Math.round(left * 100) / 100 : Math.round((total * weights[i]) / wsum / 10) * 10
    left -= price
    const sheets = Math.max(1, Math.ceil(qty / 24))
    const n = i + 1
    const work = seedWork(name, qty, sheets)
    const f = flags(i, work)
    return {
      id: `${o.id}-i${n}`,
      name,
      params: name.startsWith('Наліп') ? 'Ø 50 мм · 4+0 · плотерна порізка' : name.startsWith('Банер') || name.startsWith('Постер') ? 'широкоформатний друк · 4+0' : '4+0 · цифровий друк · гільйотина',
      qty,
      unit,
      price,
      discount: 0,
      minutes: 20 + (hash(o.number + n) % 60),
      work,
      consumption: seedConsumption(name, qty, sheets),
      materials: [
        { name: name.startsWith('Наліп') ? 'Плівка самоклеюча біла глянцева · Raflatac' : 'Папір крейдований 300 г/м² · SRA3', qty: `${fmtQty(sheets)} арк.` },
        { name: 'Друк 4+0 · цифровий', qty: `${fmtQty(sheets)} арк. SRA3` },
        { name: name.startsWith('Наліп') ? 'Плотерна порізка по контуру' : 'Різання на гільйотині', qty: name.startsWith('Наліп') ? `${fmtQty(qty)} шт` : '1 операція' },
      ],
      files: {
        layout: f.layoutOk ? `${o.number.toLowerCase()}_${n}.pdf` : null,
        imposition: f.imposeOk ? `${o.number}_${n} - ${name.split(' ')[0]} 4+0 (${fmtQty(qty)} ${unit}) - ${sheets} арк.pdf` : null,
        ...(name.startsWith('Наліп') ? { cutting: f.imposeOk ? `${o.number}_${n} - контур.plt` : null, map: f.imposeOk ? `${o.number}_${n} - карта порізки.pdf` : null } : {}),
      },
      ...f,
    }
  })
}

const CHANNEL_LABEL: Record<string, string> = { site: 'сайт', telegram: 'Telegram-бот', viber: 'Viber', email: 'e-mail', offline: 'офіс', instagram: 'Instagram' }

/** Past events of a seeded order (creation → preflight → stages → imposition → payment → TTN → finish). */
export function synthesizeHistory(o: Order, items: DocItem[], now: Date, paid: { seeded: boolean; receipt: string | null }): OrderEvent[] {
  const created = new Date(o.created_at)
  const end = o.done_at ? new Date(o.done_at) : now
  const st = stageIndex(o.status)
  const stages = LIFECYCLE.slice(1, Math.max(1, st + 1))
  const span = Math.max(30, (Math.min(end.getTime(), now.getTime()) - created.getTime()) / 60_000)
  const at = (k: number, of: number) => new Date(created.getTime() + Math.round((span * k) / (of + 1)) * 60_000).toISOString()
  const fromClient = o.source === 'W'
  const ev: OrderEvent[] = []
  let i = 0
  const id = () => `${o.number}-h${i++}`
  ev.push({ id: id(), at: o.created_at, author: fromClient ? o.contact_name === 'приватна особа' ? o.customer_name : o.contact_name : (o.manager_name ?? 'Менеджер'), role: fromClient ? `Клієнт · ${CHANNEL_LABEL[o.channel] ?? 'сайт'}` : `Менеджер · ${CHANNEL_LABEL[o.channel] ?? 'офіс'}`, group: 'origin', text: fromClient ? `Створив замовлення на ${o.channel === 'site' ? 'сайті' : `каналі ${CHANNEL_LABEL[o.channel] ?? ''}`}` : `Створив замовлення за зверненням · ${CHANNEL_LABEL[o.channel] ?? 'офіс'}`, to: 'pending' })
  if (items.some((x) => x.preflightOk))
    ev.push({ id: id(), at: new Date(created.getTime() + 2 * 60_000).toISOString(), author: 'Префлайт', system: true, group: 'production', text: `Префлайт · виконано під час завантаження макета · ${items.length} ${items.length === 1 ? 'файл' : 'файли'} · ${items.every((x) => x.preflightOk || !x.layoutOk) ? 'без помилок' : 'є помилки'}`, link: `/preflight/${o.number}-1` })
  if (o.manager_name && fromClient) ev.push({ id: id(), at: new Date(created.getTime() + 19 * 60_000).toISOString(), author: o.manager_name, role: 'Менеджер', group: 'status', text: 'Прийняв замовлення, призначив себе відповідальним' })
  let prev: OrderStatus = 'calculation'
  stages.forEach((s, k) => {
    const t = at(k + 1, stages.length + 1)
    const shop = stageIndex(s) >= stageIndex('execution') && stageIndex(s) <= stageIndex('printed')
    const author = shop ? (o.executor_names[0] ?? o.manager_name ?? 'Цех') : (o.manager_name ?? 'Менеджер')
    const role = shop ? (s === 'execution' ? 'Допечатка' : 'Друкар') : 'Менеджер'
    if (s === 'paid' && paid.seeded) {
      ev.push({ id: id(), at: t, author: 'Система', role: o.payment_method === 'bank' ? 'Банк · виписка' : 'Платіжний шлюз', group: 'payment', text: o.payment_method === 'bank' ? 'Надходження на рахунок · платіжне доручення' : 'Оплату карткою підтверджено', from: prev, to: s })
      if (paid.receipt) ev.push({ id: id(), at: t, author: 'Система', role: 'ПРРО', group: 'documents', text: `Створено фіскальний чек ФН ${paid.receipt}` })
      // paid in the prototype: the payment has written its own event
    } else if (s !== 'paid' || o.payment_status !== 'paid' || o.super_order_id) ev.push({ id: id(), at: t, author, role, group: 'status', text: '', from: prev, to: s })
    if (s === 'execution') {
      if (o.executor_names[0]) ev[ev.length - 1].new = `Призначено виконавця: ${o.executor_names[0]}`
      ev.push({ id: id(), at: new Date(new Date(t).getTime() + 15 * 60_000).toISOString(), author: 'Імпозинг', system: true, group: 'production', text: `Імпозинг · виконано · ${items.map((x) => x.materials[0]?.qty ?? '').filter(Boolean)[0] ?? '1 арк.'} SRA3`, link: `/imposition/${o.number}-1` })
    }
    prev = s
  })
  if (o.payment_method === 'bank' && st >= 1) ev.splice(2, 0, { id: id(), at: new Date(created.getTime() + 30 * 60_000).toISOString(), author: o.manager_name ?? 'Менеджер', role: 'Менеджер', group: 'documents', text: `Створено друковану форму «Рахунок-фактура» № СФ-${o.order_number_id}` })
  if (o.delivery.ttn) ev.push({ id: id(), at: at(stages.length + 1, stages.length + 1), author: o.manager_name ?? 'Менеджер', role: 'Менеджер', group: 'delivery', text: `Створено ТТН ${o.delivery.ttn}` })
  if (o.status === 'successful' || o.status === 'shipped') ev.push({ id: id(), at: o.done_at ?? at(stages.length + 1, stages.length + 1), author: o.manager_name ?? 'Менеджер', role: 'Менеджер', group: 'finish', text: o.delivery.type === 'pickup' ? 'Видано клієнту' : 'Відвантажено на доставку', to: o.status })
  return ev
}

/** Summary card of «Хронологія змін». */
export function historyFrame(o: Order, events: OrderEvent[], now: Date): Omit<OrderHistory, 'events' | 'number'> {
  const fromClient = o.source === 'W'
  const finish = o.status === 'successful' ? { type: (o.delivery.type === 'pickup' ? 'issue' : 'ship') as 'issue' | 'ship', at: o.done_at, status: o.status } : o.status === 'shipped' ? { type: 'ship' as const, at: events.at(-1)?.at ?? null, status: o.status } : { type: 'running' as const, at: null, status: o.status }
  const endAt = finish.at ? new Date(finish.at) : now
  return {
    origin: { type: fromClient ? 'client' : 'manager', channel: CHANNEL_LABEL[o.channel] ?? o.channel, author: events[0]?.author ?? '', at: o.created_at },
    finish,
    duration_min: Math.max(0, Math.round((endAt.getTime() - new Date(o.created_at).getTime()) / 60_000)),
  }
}

/** Related documents (payments, fiscal checks, TTN, repeats / reprints) — direct links only. */
const W2481_RELATED: RelatedDoc[] = [
  { id: 'r5', type: 'repeat', number: 'W-2512', datetime: '2026-11-25T12:10:00', amount: 4860, state: 'Очікує', source: 'xprnt', url: '/orders/W-2512', note: 'Без змін', children: [] },
  { id: 'r6', type: 'repeat', number: 'W-2515', datetime: '2026-11-25T13:02:00', amount: 6120, state: 'Оплачено', source: 'xprnt', url: '/orders/W-2515', note: 'Зі змінами: наліпки 1 000 → 1 500 шт, без листівок', children: [] },
]

/** the super-order with its invoice payments: the share of this order is the sum */
function mergedNode(o: Order, s: SuperOrder, info: OrderMergedInfo): RelatedDoc {
  return {
    id: s.number,
    type: 'merged',
    number: s.number,
    datetime: s.createdAt,
    amount: info.paidAmount && !info.ownPayment ? info.paidAmount : null,
    state: MERGED_STATE_LABEL[info.state],
    source: s.managerName,
    url: `/super-orders/${s.number}`,
    note: s.invoice ? `Рахунок ${s.invoice.number}` : undefined,
    children: s.covered.includes(o.id) || (info.paidAmount > 0 && !info.ownPayment) ? s.payments.map((p) => ({ id: p.id, type: 'payment', number: p.number, datetime: p.at, amount: p.amount, state: 'Проведено', source: `За ${s.number}`, url: `/super-orders/${s.number}`, children: [] })) : [],
  }
}

const WAY_SOURCE: Record<PayWay, string> = { cash: 'Готівка', card: 'Термінал', liqpay: 'LiqPay', monopay: 'Monopay', bank: 'Банк' }
const postedBy = (p: Posting) => (p.manual ? `Вручну · ${p.author}` : undefined)

/** payments and receipts of the order from «Каса» and «Банк» */
function moneyNodes(m: OrderMoney): RelatedDoc[] {
  const receipt = (r: Receipt): RelatedDoc => ({
    id: r.id,
    type: r.kind === 'return' ? 'fiscal_return' : 'fiscal',
    number: r.number ? `ФН ${r.number}` : 'без номера',
    datetime: r.at,
    amount: r.kind === 'return' ? -r.amount : r.amount,
    state: r.state === 'done' ? 'Фіскалізовано' : 'Не фіскалізовано',
    canceled: r.state === 'error' || undefined,
    source: `ПРРО · ${m.companyName}`,
    url: `/cash/${r.id}`,
    note: r.error?.text ?? postedBy(r.posting),
    children: m.receipts.filter((x) => x.sourceId === r.id).map(receipt),
  })
  return [
    ...m.payments.map((p): RelatedDoc => {
      const url = p.operationId ? `/bank/${encodeURIComponent(p.operationId)}` : `/orders/${m.number}`
      return {
        id: p.id,
        type: 'payment',
        number: p.number,
        datetime: p.at,
        amount: p.amount,
        state: p.canceled ? 'Скасовано' : 'Проведено',
        canceled: p.canceled ? true : undefined,
        source: WAY_SOURCE[p.method],
        url,
        note: p.canceled ? `${p.canceled.reason} · ${p.canceled.author}` : postedBy(p.posting),
        children: p.refunds.map((r) => ({ id: r.id, type: 'refund', number: r.number, datetime: r.posting.at, amount: -r.amount, state: 'Проведено', source: WAY_SOURCE[p.method], url, note: r.posting.reason, children: [] })),
      }
    }),
    ...m.receipts.filter((r) => !r.sourceId).map(receipt),
  ]
}

export function relatedOf(o: Order, derived: Order[], money: OrderMoney, merged?: SuperOrder, info?: OrderMergedInfo | null, ttnAt?: string, baf?: BafOrder): RelatedResponse {
  const tree: RelatedDoc[] = []
  if (baf) tree.push({ id: baf.id, type: 'baf', number: baf.number, datetime: new Date(baf.date).toISOString(), amount: baf.total, state: baf.state || '—', source: 'BAF', url: `/orders/baf/${baf.id}`, children: (o.baf?.refunds ?? []).map((r) => ({ id: r.id, type: 'refund', number: r.number, datetime: r.posting.at, amount: -r.amount, state: 'Проведено', source: money.baf ? WAY_SOURCE[money.baf.method] : 'BAF', url: `/orders/${o.number}`, note: r.posting.reason, children: [] })) })
  const created = new Date(o.created_at).getTime()
  const t = (min: number) => new Date(created + min * 60_000).toISOString()
  if (merged && info) tree.push(mergedNode(o, merged, info))
  tree.push(...moneyNodes(money))
  if (o.delivery.ttn) tree.push({ id: `${o.id}-ttn`, type: 'ttn', number: o.delivery.ttn, datetime: ttnAt ?? t(6), amount: null, state: STATE_LABEL[stateOf(o.status)], source: 'Нова Пошта', url: `/orders/${o.number}`, children: [] })
  if (o.number === 'W-2481') tree.push(...W2481_RELATED)
  for (const d of derived)
    tree.push({
      id: d.id,
      type: d.reprint_of ? 'reprint' : 'repeat',
      number: d.number,
      datetime: d.created_at,
      amount: Number(d.total_price),
      state: ORDER_STATUS_LABEL[d.status],
      source: d.manager_name ?? '—',
      url: `/orders/${d.number}`,
      note: d.reprint_of ? `Передрук (брак) · ${d.reprint_of.reason}` : 'без змін',
      children: [],
    })
  const { received, refunded, fiscalized } = money
  return { number: o.number, summary: { received, refunded, balance: cents(received - refunded), fiscalized, carried: money.baf ? cents(money.baf.paid - money.baf.refunded) : 0 }, tree }
}
