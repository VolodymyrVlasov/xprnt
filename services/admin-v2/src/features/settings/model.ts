import type { DictionaryKey, DictionaryRow, DiscountSettings, FormKey, MessageChannel, MessageEvent, MessageMode, MessageSettings, MessageTemplate, MessageVar, Paper, Printer, PrintSettings, RateRule, Rates } from './types'

// ---------------------------------------------------------------- printing
export const PAPER_LABEL: Record<Paper, string> = { a4: 'A4', label60x40: 'Наліпка 60 × 40 мм', label80x80: 'Наліпка 80 × 80 мм', label100x100: 'Наліпка 100 × 100 мм', roll58: 'Стрічка 58 мм' }
export const PAPER_SHORT: Record<Paper, string> = { a4: 'A4', label60x40: '60 × 40', label80x80: '80 × 80', label100x100: '100 × 100', roll58: '58 мм' }
export const PAPERS = Object.keys(PAPER_LABEL) as Paper[]
/** forms in the order of the page; several papers — any of them is enough; no `auto` — the form asks something every time */
export const FORMS: Record<FormKey, { label: string; papers: Paper[]; auto: boolean }> = {
  invoice: { label: 'Рахунок-фактура', papers: ['a4'], auto: true },
  waybill: { label: 'Видаткова накладна', papers: ['a4'], auto: true },
  ttn: { label: 'Товарно-транспортна накладна', papers: ['a4'], auto: false },
  reconciliation: { label: 'Акт звірки', papers: ['a4'], auto: true },
  label: { label: 'Маркування замовлення', papers: ['label60x40', 'label80x80'], auto: true },
  marking100: { label: 'Маркування Нової Пошти', papers: ['label100x100'], auto: true },
  receipt: { label: 'Фіскальний чек', papers: ['roll58'], auto: true },
}
export const FORM_KEYS = Object.keys(FORMS) as FormKey[]
export const MAX_COPIES = 9
export const suits = (p: Printer, form: FormKey) => p.papers.some((x) => FORMS[form].papers.includes(x))
export const formsOf = (s: Pick<PrintSettings, 'forms'>, printerId: string) => FORM_KEYS.filter((k) => s.forms[k].printerId === printerId)

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()
export function printerError(p: Printer, others: Printer[]): string | null {
  if (!p.name.trim()) return 'Вкажіть назву принтера'
  if (others.some((x) => x.id !== p.id && same(x.name, p.name))) return 'Принтер з такою назвою вже є'
  return p.papers.length ? null : 'Виберіть папір'
}
export function printError(s: PrintSettings): string | null {
  for (const p of s.printers) {
    const e = printerError(p, s.printers)
    if (e) return e
  }
  for (const k of FORM_KEYS) {
    const f = s.forms[k]
    const p = s.printers.find((x) => x.id === f.printerId)
    if (f.printerId && !p) return `${FORMS[k].label}: принтера немає`
    if (p && !suits(p, k)) return `${FORMS[k].label}: принтер «${p.name}» не друкує на такому папері`
    if (!(Number.isInteger(f.copies) && f.copies >= 1 && f.copies <= MAX_COPIES)) return `${FORMS[k].label}: копій від 1 до ${MAX_COPIES}`
    if (f.auto && !(FORMS[k].auto && s.agent && p)) return `${FORMS[k].label}: друк без вікна недоступний`
  }
  return null
}

// ---------------------------------------------------------------- messages
const NO_PERSON: MessageMode[] = ['auto', 'off']
/** «accepted» goes only from the window «Надіслати клієнту»; «paid» often happens with nobody at the order */
export const EVENTS: Record<MessageEvent, { label: string; modes: MessageMode[] }> = {
  accepted: { label: 'Підтвердження й оплата', modes: ['manual', 'off'] },
  paid: { label: 'Оплату отримано', modes: NO_PERSON },
  readyPickup: { label: 'Готове, самовивіз', modes: ['auto', 'manual', 'off'] },
  readyDelivery: { label: 'Готове, доставка', modes: ['auto', 'manual', 'off'] },
  shipped: { label: 'Відправлено', modes: ['auto', 'manual', 'off'] },
  canceled: { label: 'Скасовано', modes: ['auto', 'manual', 'off'] },
}
export const EVENT_KEYS = Object.keys(EVENTS) as MessageEvent[]
export const MODE_LABEL: Record<MessageMode, string> = { auto: 'Автоматично', manual: 'Вручну', off: 'Не надсилати' }
export const MESSAGE_CHANNEL: Record<MessageChannel, string> = { telegram: 'Telegram', whatsapp: 'WhatsApp', viber: 'Viber', instagram: 'Instagram', email: 'E-mail', sms: 'SMS' }
export const VAR_LABEL: Record<MessageVar, string> = { client: 'Імʼя', order: 'Номер', sum: 'Сума', ready: 'Готовність', ttn: 'ТТН', address: 'Адреса', hours: 'Години', map: 'Мапа', items: 'Склад', delivery: 'Доставка', pay: 'Оплата' }
export const varsOf = (e: MessageEvent) => (Object.keys(VAR_LABEL) as MessageVar[]).filter((v) => (v === 'ttn' ? e === 'shipped' : !['items', 'delivery', 'pay'].includes(v) || e === 'accepted'))
export const SAMPLE: Record<MessageVar, string> = { client: 'Ірина', order: 'W-2481', sum: '4 120,00 ₴', ready: '28.11.2026 18:00', ttn: '20 4508 1234 5678', address: 'Київ, вул. Ярославська, 20/14 (вивіска PAPERFOX)', hours: 'пн–пт 10:00–19:00', map: 'https://maps.example/podil', items: '1/1 НАЛІПКИ КРУГЛІ\n· Ø 50 мм\n· 4+0\n· Кількість: 1 000 шт\n· Вартість: 4 120,00 ₴', delivery: 'Самовивіз, Київ, вул. Ярославська, 20/14 (вивіска PAPERFOX)', pay: 'Оплата карткою будь-якого банку за посиланням: https://pay.example/W-2481' }

/** which text goes with a stage of the order */
export function eventOf(status: string, delivery: string): MessageEvent | null {
  if (status === 'paid' || status === 'shipped' || status === 'canceled') return status
  return status === 'done' ? (delivery === 'pickup' ? 'readyPickup' : 'readyDelivery') : null
}

/** puts the values in; what has no value stays as it is and is returned in `missing` */
export function fillMessage(text: string, values: Partial<Record<MessageVar, string>>): { text: string; missing: string[] } {
  const missing: string[] = []
  const out = text.replace(/\{([^{}]*)\}/g, (all, k: string) => {
    const v = Object.hasOwn(values, k) ? values[k as MessageVar] : undefined
    if (v) return v
    missing.push(k)
    return all
  })
  return { text: out, missing }
}
export function templateError(t: MessageTemplate): string | null {
  if (!EVENTS[t.event].modes.includes(t.mode)) return `${EVENTS[t.event].label}: такого надсилання немає`
  if (!t.text.trim()) return 'Текст порожній'
  const known = varsOf(t.event)
  const { text, missing } = fillMessage(t.text, Object.fromEntries(known.map((v) => [v, v])))
  if (missing.length) return `Невідома змінна {${missing[0]}}`
  return /[{}]/.test(text) ? 'Зайва дужка { або }' : null
}
export function messagesError(s: MessageSettings): string | null {
  for (const t of s.templates) {
    const e = templateError(t)
    if (e) return `${EVENTS[t.event].label}: ${e}`
  }
  return s.from < s.till ? null : 'Кінець має бути пізніше за початок'
}

// ---------------------------------------------------------------- discounts
const cents = (n: number) => Math.round(n * 100) / 100
/** the largest manual discount of a manager, ₴ */
export const maxDiscount = (sum: number, pct: number) => cents((sum * pct) / 100)
/** `order` — the part of the discount given to the whole order; the lines have their own */
export function discountError(lines: Array<{ price: number; discount?: number }>, order: number, limits: DiscountSettings): string | null {
  const over = (value: number, sum: number, pct: number) => value - maxDiscount(sum, pct) > 0.01
  if (lines.some((l) => over(l.discount ?? 0, l.price, limits.managerItemPct))) return `Знижка на позицію — до ${limits.managerItemPct} %`
  const sum = lines.reduce((s, l) => s + l.price, 0)
  const given = lines.reduce((s, l) => s + (l.discount ?? 0), 0) + order
  return over(given, sum, limits.managerOrderPct) ? `Знижка на замовлення — до ${limits.managerOrderPct} %` : null
}

// ---------------------------------------------------------------- rates
/** the rate of the National Bank with the reserve, always up to a kopiyka */
export const withReserve = (nbu: number, pct: number) => Math.ceil(nbu * (100 + pct) - 1e-6) / 100
export const nextRates = (r: RateRule, own: Rates, nbu: Rates | undefined): Rates => (r.mode === 'daily' && nbu ? { EUR: withReserve(nbu.EUR, r.reservePct), USD: withReserve(nbu.USD, r.reservePct) } : own)

// ---------------------------------------------------------------- dictionaries
export const DICTIONARY_LABEL: Record<DictionaryKey, string> = {
  suppliers: 'Постачальники',
  cancelReasons: 'Причини скасування',
  backReasons: 'Причини повернення на попередній стан',
  reprintReasons: 'Причини передруку',
  refundReasons: 'Причини повернення грошей',
}
export const DICTIONARY_KEYS = Object.keys(DICTIONARY_LABEL) as DictionaryKey[]
export const twin = (rows: DictionaryRow[], r: DictionaryRow) => rows.some((x) => x.id !== r.id && same(x.name, r.name))
export function dictionaryError(key: DictionaryKey, rows: DictionaryRow[]): string | null {
  if (rows.some((r) => !r.name.trim())) return `${DICTIONARY_LABEL[key]}: порожня назва`
  const double = rows.find((r) => twin(rows, r))
  if (double) return `${DICTIONARY_LABEL[key]}: «${double.name}» повторюється`
  return rows.length || key === 'suppliers' ? null : `${DICTIONARY_LABEL[key]}: потрібен хоча б один рядок`
}
