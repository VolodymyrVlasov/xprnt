import { LIFECYCLE, ORDER_STATUS_LABEL, stageIndex } from '@/lib/status'
import type { Order, OrderStatus } from '@/types'
import type { DocItem, ImpositionReport, OrderEvent, OrderHistory, PreflightReport, RelatedDoc, RelatedResponse } from '@/types/orderDoc'

/**
 * Synthetic document data for seeded orders (specs/21-detail, 11-odocs): line items from the order
 * summary (W-2481 exactly as on Order-Detail), the past history, related documents and reports.
 * Deterministic per order number.
 */

const hash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7) >>> 0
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
  const flags = (i: number) => ({ layoutOk: st >= 1 || i === 0, preflightOk: st >= 1 || i === 0, imposeOk: st >= stageIndex('execution') })
  if (o.number === 'W-2481') return W2481.map((x, i) => ({ ...x, id: `${o.id}-i${i + 1}`, ...flags(i) }))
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
    const f = flags(i)
    return {
      id: `${o.id}-i${n}`,
      name,
      params: name.startsWith('Наліп') ? 'Ø 50 мм · 4+0 · плотерна порізка' : name.startsWith('Банер') || name.startsWith('Постер') ? 'широкоформатний друк · 4+0' : '4+0 · цифровий друк · гільйотина',
      qty,
      unit,
      price,
      discount: 0,
      minutes: 20 + (hash(o.number + n) % 60),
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
export function synthesizeHistory(o: Order, items: DocItem[], now: Date): OrderEvent[] {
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
  ev.push({ id: id(), at: o.created_at, author: fromClient ? `Клієнт · ${CHANNEL_LABEL[o.channel] ?? 'сайт'}` : (o.manager_name ?? 'Менеджер'), group: 'origin', text: fromClient ? `Замовлення створено клієнтом · ${CHANNEL_LABEL[o.channel] ?? 'сайт'}` : `Замовлення створено менеджером · ${CHANNEL_LABEL[o.channel] ?? 'офіс'}` })
  if (items.some((x) => x.preflightOk))
    ev.push({ id: id(), at: new Date(created.getTime() + 2 * 60_000).toISOString(), author: 'Префлайт', group: 'production', text: 'Префлайт виконано · без помилок', link: `/preflight/${o.number}-1` })
  if (o.manager_name && fromClient) ev.push({ id: id(), at: new Date(created.getTime() + 14 * 60_000).toISOString(), author: o.manager_name, group: 'status', text: `Призначено відповідального · ${o.manager_name}` })
  let prev: OrderStatus = 'calculation'
  stages.forEach((s, k) => {
    const t = at(k + 1, stages.length + 1)
    const author = stageIndex(s) >= stageIndex('execution') && stageIndex(s) <= stageIndex('printed') ? (o.executor_names[0] ?? o.manager_name ?? 'Цех') : (o.manager_name ?? 'Менеджер')
    if (s === 'paid' && o.payment_status === 'paid')
      ev.push({ id: id(), at: t, author: o.payment_method === 'bank' ? 'Банк · виписка' : 'LiqPay', group: 'payment', text: o.payment_method === 'bank' ? 'Надходження на рахунок · платіжне доручення' : 'Оплату підтверджено шлюзом' })
    ev.push({ id: id(), at: t, author, group: 'status', text: 'Стан змінено', from: prev, to: s })
    if (s === 'execution') {
      if (o.executor_names[0]) ev.push({ id: id(), at: t, author: o.manager_name ?? 'Менеджер', group: 'status', text: `Призначено виконавця · ${o.executor_names[0]}` })
      ev.push({ id: id(), at: t, author: 'Імпозинг', group: 'production', text: 'Імпозинг виконано', link: `/imposition/${o.number}-1` })
    }
    prev = s
  })
  if (o.payment_method === 'bank' && st >= 1) ev.splice(2, 0, { id: id(), at: new Date(created.getTime() + 30 * 60_000).toISOString(), author: o.manager_name ?? 'Менеджер', group: 'documents', text: `Створено друковану форму «Рахунок-фактура» № РФ-${o.order_number_id}` })
  if (o.delivery.ttn) ev.push({ id: id(), at: at(stages.length + 1, stages.length + 1), author: o.manager_name ?? 'Менеджер', group: 'delivery', text: `Створено ТТН ${o.delivery.ttn}` })
  if (o.status === 'successful') ev.push({ id: id(), at: o.done_at ?? at(stages.length + 1, stages.length + 1), author: o.manager_name ?? 'Менеджер', group: 'finish', text: o.delivery.type === 'pickup' ? 'Видано клієнту' : 'Відвантажено на доставку' })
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
export function relatedOf(o: Order, derived: Order[]): RelatedResponse {
  const total = Number(o.total_price)
  const tree: RelatedDoc[] = []
  const created = new Date(o.created_at).getTime()
  const t = (min: number) => new Date(created + min * 60_000).toISOString()
  if (o.payment_status === 'paid' || o.payment_status === 'refunded') {
    const pay: RelatedDoc = {
      id: `${o.id}-pay`,
      type: 'payment',
      number: o.payment_method === 'bank' ? `ПД-${4000 + o.order_number_id}` : `LQ-${o.order_number_id}${hash(o.number) % 900}`,
      datetime: t(95),
      amount: total,
      state: 'Проведено',
      source: o.payment_method === 'bank' ? 'Банк · ПриватБанк' : o.payment_method === 'cash' ? 'Каса · Поділ' : 'LiqPay',
      url: '/bank',
      children: [],
    }
    if (o.payment_status === 'refunded') pay.children.push({ id: `${o.id}-ref`, type: 'refund', number: `ПВ-${o.order_number_id}`, datetime: t(3000), amount: -total, state: 'Проведено', source: pay.source, url: '/bank', children: [] })
    tree.push(pay)
    if (o.payment_method !== 'bank') {
      const fis: RelatedDoc = { id: `${o.id}-fis`, type: 'fiscal', number: `ФН ${3000000000 + (hash(o.number) % 999999)}`, datetime: t(96), amount: total, state: 'Фіскалізовано', source: 'ПРРО · Checkbox', url: '/cash', children: [] }
      if (o.payment_status === 'refunded') fis.children.push({ id: `${o.id}-fisr`, type: 'fiscal_return', number: `ФН ${3000100000 + (hash(o.number) % 99999)}`, datetime: t(3001), amount: -total, state: 'Фіскалізовано', source: 'ПРРО · Checkbox', url: '/cash', children: [] })
      tree.push(fis)
    }
  }
  if (o.delivery.ttn) tree.push({ id: `${o.id}-ttn`, type: 'ttn', number: o.delivery.ttn, datetime: t(4000), amount: null, state: o.status === 'successful' ? 'Отримано' : 'У дорозі', source: 'Нова Пошта', url: '/orders', children: [] })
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
  const received = tree.filter((x) => x.type === 'payment' && !x.canceled).reduce((s, x) => s + (x.amount ?? 0), 0)
  const refunded = -tree.flatMap((x) => x.children).filter((x) => x.type === 'refund').reduce((s, x) => s + (x.amount ?? 0), 0)
  const fiscalized = tree.filter((x) => x.type === 'fiscal').reduce((s, x) => s + (x.amount ?? 0), 0) + tree.flatMap((x) => x.children).filter((x) => x.type === 'fiscal_return').reduce((s, x) => s + (x.amount ?? 0), 0)
  return { number: o.number, summary: { received, refunded, balance: received - refunded, fiscalized }, tree }
}

export function preflightReport(o: Order, item: DocItem, n: number): PreflightReport {
  const warn = hash(o.number + n) % 5 === 0
  return {
    id: `${o.number}-${n}`,
    order: o.number,
    item: item.name,
    file: item.files.layout ?? `${o.number.toLowerCase()}_${n}.pdf`,
    profile: 'xprnt · цифровий друк SRA3',
    started_by: 'автоматично після завантаження',
    started_at: new Date(new Date(o.created_at).getTime() + 2 * 60_000).toISOString(),
    duration_ms: 2400 + (hash(o.number) % 3000),
    result: warn ? 'warn' : 'ok',
    checks: [
      { name: 'Формат сторінки', expected: item.params.split(' · ')[0], actual: item.params.split(' · ')[0], status: 'ok' },
      { name: 'Вилети', expected: '2 мм', actual: '2 мм', status: 'ok' },
      { name: 'Роздільність зображень', expected: '≥ 300 dpi', actual: warn ? '240 dpi (1 зображення)' : '300 dpi', status: warn ? 'warn' : 'ok' },
      { name: 'Колірна модель', expected: 'CMYK', actual: 'CMYK', status: 'ok' },
      { name: 'Сумарне покриття (TAC)', expected: '≤ 300 %', actual: '286 %', status: 'ok' },
      { name: 'Шрифти', expected: 'у кривих або вбудовані', actual: 'вбудовані', status: 'ok' },
      { name: 'Кількість сторінок', expected: '1', actual: '1', status: 'ok' },
      ...(item.files.cutting !== undefined ? [{ name: 'Контур порізки', expected: 'шар CutContour', actual: 'є', status: 'ok' as const }] : []),
    ],
    log: ['[00.000] Відкрито файл', '[00.214] Профіль: xprnt · цифровий друк SRA3', '[01.020] Перевірка зображень: 4', warn ? '[01.380] ! 1 зображення 240 dpi' : '[01.380] Зображення ок', '[02.112] Шрифти вбудовані', '[02.400] Готово'],
  }
}

export function impositionReport(o: Order, item: DocItem, n: number): ImpositionReport {
  const m = item.params.match(/(\d+)\s*×\s*(\d+)/)
  const d = item.params.match(/Ø\s*(\d+)/)
  const w = m ? Number(m[1]) : d ? Number(d[1]) : 105
  const h = m ? Number(m[2]) : d ? Number(d[1]) : 148
  const printable = { w: 450 - 10, h: 320 - 16 }
  const bleed = 2
  const gap = d ? 3 : 0
  const cols = Math.floor(printable.w / (w + 2 * bleed + gap))
  const rows = Math.floor(printable.h / (h + 2 * bleed + gap))
  const per = Math.max(1, cols * rows)
  const sheets = Math.ceil(item.qty / per)
  const overs = Math.max(2, Math.round(sheets * 0.04))
  return {
    id: `${o.number}-${n}`,
    order: o.number,
    item: item.name,
    qty: item.qty,
    sheet: { w: 450, h: 320, name: 'SRA3' },
    printable,
    item_size: { w, h },
    bleed,
    gap,
    layout: { cols, rows, rotated: false },
    per_sheet: per,
    sheets: sheets + overs,
    overs,
    utilization: Math.round(((per * w * h) / (450 * 320)) * 100),
    machine: 'Konica Minolta AccurioPress C4080',
    duplex: item.params.includes('4+4'),
    log: [`Виріб ${w}×${h} мм, вилети ${bleed} мм`, `Розкладка ${cols} × ${rows} = ${per} шт на аркуш`, `Тираж ${item.qty} → ${sheets} арк. + запас ${overs}`, 'Мітки різу й приводки додано', 'PDF спуску збережено'],
  }
}
