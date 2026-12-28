import { compareForm, isGreeting, topicOf } from '@/features/chats/ai'
import type { AiOrder, AiRequisites, AiTopic, AiView, ChatFlag, FormDiff } from '@/features/chats/aiTypes'
import type { OrderForm } from '@/features/chats/types'
import { dayTime } from '@/features/chats/view'
import { makeItem } from '@/features/calculator/orderItem'
import { defaultValues } from '@/features/constructor/model/inputs'
import { respond } from '@/features/constructor/model/plan'
import type { CalcValues } from '@/features/constructor/types'
import { now } from '@/lib/clock'
import { formatInt, formatMoney } from '@/lib/format'
import { ORDER_STATUS_LABEL } from '@/lib/status'
import type { Order } from '@/types'

import { openHours, replyOf, waitingOf } from './chatModel'
import { chatStore } from './chatStore'
import { CHAT_AI, type ChatAiSeed } from './data/chatAi'
import type { StoredChat } from './data/chats'
import { db, workshop } from './db'
import { orderItemsOf } from './handlers/orderDoc'
import { workMinutes, workOf } from './production'
import { sourceIndex } from './products'

/**
 * Stands in for the AI module of the server. The seeded conversations have ready examples (data/chatAi.ts);
 * the typical questions are really answered from the orders and the branch, prices come from the calculator.
 */
const settings = () => chatStore.get().settings.ai
const seedOf = (c: StoredChat): ChatAiSeed => CHAT_AI[c.id] ?? {}
const orderOf = (c: StoredChat) => db.orders.find((o) => o.number === c.orderNumber)
const readyText = (o: Order) => (o.finish_at ? dayTime(o.finish_at).replace(', ', ' о ') : '')

/** The answer to a typical question, only from the data of the system; null when they are not there. */
function answer(topic: AiTopic, c: StoredChat): string | null {
  const o = orderOf(c)
  const b = workshop()
  const open = openHours(now())
  if (topic === 'hours') return `Вітаємо! ${open ? `Сьогодні працюємо до ${b.hours.end}` : `Працюємо ${b.hours.start}–${b.hours.end}`}, адреса: ${b.address}.${o?.status === 'done' ? ` Замовлення ${o.number} готове, можна забирати.` : ''}`
  if (topic === 'layout') return `Вітаємо! Приймаємо PDF у CMYK, 300 dpi, вильоти по 2 мм, шрифти в кривих.`
  if (!o) return null
  if (topic === 'ttn') return o.delivery.ttn ? `Вітаємо! ТТН замовлення ${o.number}: ${o.delivery.ttn}.` : null
  if (o.status === 'done') return `Вітаємо! Замовлення ${o.number} готове.`
  // a deadline that has passed is for a person to explain
  if (!o.finish_at || new Date(o.finish_at) <= now()) return null
  return `Вітаємо! Замовлення ${o.number}: «${ORDER_STATUS_LABEL[o.status]}», за планом буде готове ${readyText(o)}.`
}

/** What the client waits for, when all of it is typical. */
function typical(c: StoredChat): { topic: AiTopic; text: string } | null {
  const asked = waitingOf(c).filter((m) => !isGreeting(m.text))
  const topics = new Set(asked.map((m) => topicOf(m.text)))
  const [topic] = topics
  if (topics.size !== 1 || !topic || asked.some((m) => m.file)) return null
  const text = answer(topic, c)
  return text ? { topic, text } : null
}

export function flagOf(c: StoredChat): ChatFlag | null {
  const { flag } = seedOf(c)
  return settings().features.flags && flag && waitingOf(c).some((m) => m.id === flag.of) ? flag.flag : null
}

/** when the AI answers by itself; null — a person has to */
function sendAt(c: StoredChat): Date | null {
  const { auto } = settings()
  const t = typical(c)
  const last = waitingOf(c).at(-1)
  if (!auto.on || !t || !auto.topics[t.topic] || !last || c.aiHeld === last.id || flagOf(c) || replyOf(c, last.channel).mode !== 'free') return null
  const at = new Date(last.at)
  return openHours(at) ? new Date(at.getTime() + auto.minutes * 60_000) : at
}

function log(c: StoredChat, kind: 'auto' | 'forced', text: string, author: string | null) {
  const client = db.contacts.find((x) => x.id === c.contactId)?.name ?? c.identities[0]?.address ?? ''
  chatStore.get().aiLog.unshift({ id: crypto.randomUUID(), at: now().toISOString(), chatId: c.id, client, kind, text, author })
}
export const logForced = (c: StoredChat, author: string, diffs: FormDiff[]) => log(c, 'forced', `Форма ${c.orderNumber}: ${diffs.map((d) => `${d.label.toLowerCase()} ${d.said} / ${d.form}`).join('; ')}`, author)

/** stands in for the timer of the server: sends the answers whose time has come */
export function runAuto() {
  const at = now()
  for (const c of chatStore.get().chats) {
    const due = sendAt(c)
    if (!due || due > at) continue
    sendAuto(c)
  }
}
export function sendAuto(c: StoredChat): boolean {
  const t = typical(c)
  const last = waitingOf(c).at(-1)
  if (!t || !last) return false
  c.messages.push({ id: crypto.randomUUID(), channel: last.channel, direction: 'out', text: t.text, at: now().toISOString(), author: null, auto: true, ai: true, orderNumber: c.orderNumber })
  log(c, 'auto', t.text, null)
  chatStore.save()
  return true
}

function draftOf(c: StoredChat, order: AiOrder | null): AiView['draft'] {
  const last = waitingOf(c).at(-1)
  if (!last) return null
  const at = sendAt(c)
  const { draft } = seedOf(c)
  const o = orderOf(c)
  if (settings().features.draft && draft?.to === last.id) {
    const v: Record<string, string | undefined> = { order: o?.number, state: o && ORDER_STATUS_LABEL[o.status], ready: o && readyText(o), sum: o && formatMoney(o.total_price), qty: order ? formatInt(order.item.qty) : undefined, price: order ? formatMoney(order.item.price) : undefined }
    // a variant without its data is not offered
    const variants = draft.variants.flatMap((x) => ([...x.matchAll(/\{(\w+)\}/g)].every((m) => v[m[1]]) ? [x.replace(/\{(\w+)\}/g, (_, k: string) => v[k]!)] : []))
    return variants.length ? { variants, sendAt: null } : null
  }
  const t = typical(c)
  return t && (at || settings().features.draft) ? { variants: [t.text], sendAt: at?.toISOString() ?? null } : null
}

function orderFrom(c: StoredChat): AiOrder | null {
  const s = seedOf(c).order
  const product = s && db.cnstProducts.find((x) => x.name === s.product && x.status === 'enabled')
  if (!s || !product || c.orderNumber) return null
  const ix = sourceIndex()
  const values: CalcValues = { ...defaultValues(product, ix), quantity: s.quantity, size: { preset: null, width: s.diameter, height: s.diameter, diameter: s.diameter, radius: 0 } }
  const calc = respond(product, values, ix, 'admin', () => 0)
  if (calc.total === null) return null
  const work = workOf(calc.rows)
  const item = makeItem({ product, ix, values, calc: { ...calc, work, minutes: workMinutes(work) }, files: [{ ...s.file, preflight: null }] })
  return {
    item,
    asked: s.quantity,
    known: [
      { label: 'Виріб', value: product.name, messageId: s.quantityOf },
      { label: 'Розмір', value: `Ø ${s.diameter} мм`, messageId: s.quantityOf },
      { label: 'Тираж', value: `${formatInt(s.quantity)} шт`, messageId: s.quantityOf },
      { label: 'Макет', value: s.file.name, messageId: s.fileOf },
    ],
    missing: ['Матеріал', 'Строк', 'Доставка'],
    question: 'Щоб оформити замовлення, підкажіть, будь ласка: на який матеріал клеїтимете наліпки, коли вони потрібні та як зручно отримати, самовивіз чи Нова Пошта?',
  }
}

function requisitesOf(c: StoredChat): Record<string, AiRequisites> {
  const r = seedOf(c).requisites
  const own = new Set(db.members.filter((m) => m.contact_id === c.contactId && !m.until).map((m) => m.company_id))
  const co = r && db.clientCompanies.find((x) => x.code === r.code && own.has(x.id))
  if (!r || !co || !c.messages.some((m) => m.id === r.messageId)) return {}
  const fields: AiRequisites['fields'] = [
    { key: 'name', label: 'Назва', was: co.name, value: r.name },
    { key: 'code', label: 'ЄДРПОУ', was: co.code, value: r.code },
    { key: 'iban', label: 'IBAN', was: co.iban, value: r.iban },
    { key: 'address', label: 'Адреса', was: co.address, value: r.address },
  ]
  return fields.some((f) => f.was !== f.value) ? { [r.messageId]: { companyId: co.id, company: co.name, fields } } : {}
}

export function aiView(c: StoredChat, canReply: boolean): AiView {
  const f = settings().features
  // the price in a draft is the price of the same calculated line
  const order = canReply ? orderFrom(c) : null
  return {
    draft: canReply ? draftOf(c, order) : null,
    summary: f.summary ? (seedOf(c).summary ?? null) : null,
    order: f.order ? order : null,
    requisites: canReply && f.requisites ? requisitesOf(c) : {},
  }
}

/** what the client gets to confirm */
export function formOf(o: Order): OrderForm {
  const d = o.delivery
  return {
    orderNumber: o.number,
    items: orderItemsOf(o.number).map(({ name, params, qty, unit }) => ({ name, params, qty, unit })),
    total: o.total_price,
    finishAt: o.finish_at,
    delivery: d.type === 'np' ? [...new Set(['Нова Пошта', d.city, d.point])].filter(Boolean).join(', ') : d.type === 'pickup' ? `Самовивіз, ${workshop().address}` : `Таксі, ${d.point ?? ''}`,
  }
}
export const checkForm = (c: StoredChat, o: Order): FormDiff[] => (settings().features.check ? compareForm(seedOf(c).facts ?? [], o, orderItemsOf(o.number)) : [])
