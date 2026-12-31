import { delay, http, HttpResponse } from 'msw'

import type { ItemCalcConfig } from '@/features/calculator/types'
import { defaultValues } from '@/features/constructor/model/inputs'
import type { CalcValues } from '@/features/constructor/types'
import { takes } from '@/features/companies/model'
import { EVENTS, eventOf, MESSAGE_CHANNEL } from '@/features/settings/model'
import type { MessageChannel, MessageEvent } from '@/features/settings/types'
import { rolesOf } from '@/lib/permissions'
import { now } from '@/lib/clock'
import { sendBlock } from '@/features/order-send/model'
import type { OutboxAction } from '@/features/order-send/outbox'
import { EDITABLE_STATUSES, LIFECYCLE, ORDER_STATUS_LABEL, stageIndex, stateOptions } from '@/lib/status'
import type { Order, OrderStatus, PaymentMethod, SalesChannel, User } from '@/types'
import type { ChatFile } from '@/features/chats/types'
import type { DocItem, OrderComment, OrderDoc, OrderEvent } from '@/types/orderDoc'

import { generateItems, historyFrame, relatedOf, synthesizeHistory } from '../data/orderDoc'
import { visibleOrder } from '../branchScope'
import { db, saveDb } from '../db'
import { startBlock } from '../contractStore'
import { autoCollect, find as findMerged, infoFor, onContract, removeOrder } from '../mergedStore'
import { actOutbox, autoDoc, autoMessage, outboxOf, settleOutbox } from '../outbox'
import { nameLayouts } from '../layoutNames'
import { moneyOf, payByStatus } from '../moneyStore'
import { messageFor, putInChat, stateOf } from '../orderMessages'
import { checkForm, logForced } from '../aiModel'
import { viewOf } from '../chatModel'
import { chatStore } from '../chatStore'
import { missingAt, planItemsOf, readyBySchedule } from '../production'
import { syncOrder } from '../prepressStore'
import { sourceIndex } from '../products'
import { materialsToAsk, writeOffCanceled } from '../stockStore'
import { notifyMentions } from './notifications'
import { shortNameOf } from './companies'
import { discountRefusal } from './office'
import { API, error, handle } from './utils'

// Order document (specs/21-detail, 11-odocs, 18–20 mega-menus). Mock contract — to be confirmed with the backend.

const findOrder = (ref: string) => db.orders.find((o) => o.id === ref || o.number === ref)
const nameOf = (u: User) => `${u.name} ${u.lastname ?? ''}`.trim()
export const ROLE_TITLE: Record<string, string> = { admin: 'адміністратор', manager: 'менеджер', prepress: 'допечатка', postpress: 'післядрук' }

/** the stickers of W-2481 were sold by the calculator: the line keeps its values, so step ② shows them (Calc-Edit, Calc-Locked) */
function soldStickers(item: DocItem) {
  const p = db.cnstProducts.find((x) => x.name === 'Наліпки круглі')
  if (!p) return
  const ix = sourceIndex()
  const mat = [...ix.items.values()].find((x) => x.name === 'Мат 30 мкм')?.id ?? null
  const values: CalcValues = { ...defaultValues(p, ix), size: { preset: 0, width: 50, height: 50, diameter: 50, radius: 0 }, quantity: item.qty, coatingFrontId: mat }
  item.productId = p.id
  item.config = {
    values,
    discount: { value: 0, reason: '' },
    files: [{ name: item.files.layout ?? '', size: 1_800_000, preflight: { ok: true, dpi: 300, colorModel: 'CMYK', contour: true, pages: 1, sizeMb: 1.8, dims: '54 × 54 мм', warnings: [] } }],
    vdpFile: null,
  } satisfies ItemCalcConfig as unknown as Record<string, unknown>
}

function itemsOf(o: Order): DocItem[] {
  if (!db.items[o.id]) {
    db.items[o.id] = generateItems(o)
    if (o.number === 'W-2481') soldStickers(db.items[o.id][0])
    saveDb()
  }
  syncOrder(o, db.items[o.id])
  return db.items[o.id]
}

/** customer contact + payer of a seeded order (company → its main contact; person → the contact itself) */
export function clientOf(o: Order) {
  if (o.contact_id !== undefined && o.contact_id !== null) return { contact_id: o.contact_id, payer_company_id: o.payer_company_id ?? null }
  const company = db.clientCompanies.find((c) => c.id === o.customer_id)
  if (company) {
    const m = db.members.find((x) => x.companyId === company.id && x.isMain) ?? db.members.find((x) => x.companyId === company.id)
    return { contact_id: m?.contactId ?? null, payer_company_id: company.id }
  }
  return { contact_id: db.contacts.some((c) => c.id === o.customer_id) ? o.customer_id : null, payer_company_id: null }
}

function seedComments(o: Order) {
  if (o.number !== 'W-2481' || db.comments.some((c) => c.order_id === o.id)) return
  const base = new Date(o.created_at).getTime()
  const t = (h: number) => new Date(base + h * 3_600_000).toISOString()
  db.comments.push(
    { id: `${o.id}-c1`, order_id: o.id, author: 'Володимир Власов', role: 'адміністратор', text: 'Ірина просить матову ламінацію на наліпках — погоджено, ціна та сама.', created_at: t(1) },
    { id: `${o.id}-c2`, order_id: o.id, author: 'Діана Кутова', role: 'постобробник', text: 'Наліпки надруковані, 42 арк. SRA3. Візитки — 4+4, перевірила звороток.', created_at: t(3) },
    { id: `${o.id}-c3`, order_id: o.id, author: 'Ірина Кардаш', role: 'менеджер', text: '@Діана Кутова клієнт забере в п’ятницю до 12:00, НП Київ.', created_at: t(4.5) },
  )
  saveDb()
}

export function buildDoc(o: Order, user?: User): OrderDoc {
  seedComments(o)
  const items = itemsOf(o)
  const client = clientOf(o)
  return {
    ...o,
    items,
    comments: db.comments.filter((c) => c.order_id === o.id).sort((a, b) => a.created_at.localeCompare(b.created_at)) as OrderComment[],
    client,
    reprint_of: o.reprint_of ?? null,
    on_contract: onContract(db, o.customer_id),
    start_block: startBlock(db, o, now()),
    merged: infoFor(db, o, now()),
    view_only: Boolean(user && !visibleOrder(o, user)),
  }
}

/** an order is collected where it is handed over */
export const atBranch = (d: Order['delivery'], branchId: string): Order['delivery'] => (d.type === 'pickup' ? { ...d, point: db.branches.find((b) => b.id === branchId)?.name ?? d.point } : d)

export function log(o: Order, user: User, e: Omit<OrderEvent, 'id' | 'at' | 'author'> & { author?: string }) {
  const role = ROLE_TITLE[user.role.role]
  db.history.push({ id: crypto.randomUUID(), order_id: o.id, at: now().toISOString(), author: e.author ?? nameOf(user), role: role.charAt(0).toUpperCase() + role.slice(1), ...e })
}
/** a production event written by another section (equipment breakdown from an order) into the order history */
export function logProduction(orderRef: string, user: User, text: string): Order | undefined {
  const o = findOrder(orderRef)
  if (o) {
    log(o, user, { group: 'production', text })
    saveDb()
  }
  return o
}
/** documents of an order paid by bank transfer: the invoice once it is an order, the waybill on the day it is ready */
export function docsAfter(o: Order, user: User, from: OrderStatus) {
  if ((from === 'calculation' || from === 'remind') && stageIndex(o.status) > 0) autoDoc(o, user, 'invoice')
  const done = stageIndex('done')
  if (stageIndex(from) < done && stageIndex(o.status) >= done) {
    o.ready_at = now().toISOString()
    autoDoc(o, user, 'waybill')
  }
}
/** the exact time after the payment: the promised one if the workshop still can, else the nearest by the schedule */
function exactReady(o: Order, user: User) {
  const { at } = readyBySchedule(o)
  if (!at) return
  if (o.finish_at !== at) log(o, user, { group: 'status', text: 'Дедлайн за графіком після оплати', old: o.finish_at ?? '—', new: at })
  o.finish_at = at
  o.deadline_has_time = true
}
/** a paid order goes into work by itself, once a manager has accepted it; the client is told, unless one invoice pays for several */
export function afterPaid(o: Order, user: User) {
  if (o.payment_status !== 'paid' || !o.manager_id) return
  if (o.status === 'paid') {
    exactReady(o, user)
    o.status = 'execution'
    o.auto_started = true
    log(o, user, { group: 'status', text: 'Оплачено, взято в роботу автоматично', from: 'paid', to: 'execution' })
  }
  if (!o.super_order_id) autoMessage(o, user, 'paid')
}
/** events of the ТТН in the history of its order */
export const logDelivery = (o: Order, user: User, text: string) => log(o, user, { group: 'delivery', text })
/** events of the super-order in the history of its orders */
export const logMerged = (o: Order, user: User, text: string, group: OrderEvent['group'] = 'documents') => log(o, user, { group, text })

/** how the order came to be */
export const logDocument = (o: Order, user: User, text: string) => log(o, user, { group: 'origin', text })

export const orderItemsOf = (orderRef: string): DocItem[] => {
  const o = findOrder(orderRef)
  return o ? itemsOf(o) : []
}

/** what of the past events is about the money the order was seeded with */
const seededMoney = (o: Order) => ({ seeded: db.money.payments.some((p) => p.id === `${o.id}-p`), receipt: db.money.receipts.find((r) => r.id === `${o.id}-r`)?.number ?? null })

/** a ТТН made in the prototype has written its own event */
const withSeededTtn = (o: Order): Order => (db.shipments[o.id]?.issued ? { ...o, delivery: { ...o.delivery, ttn: null } } : o)

function sysComment(o: Order, user: User, text: string) {
  db.comments.push({ id: crypto.randomUUID(), order_id: o.id, author: nameOf(user), role: ROLE_TITLE[user.role.role], text, created_at: now().toISOString(), system: true })
}

/** orders of payers with a contract go into their open super-order */
export function collect(o: Order, user: User) {
  const s = autoCollect(db, o, now())
  if (s) logMerged(o, user, `Додано у зведене ${s.number} · за договором`)
}

function refusal(o: Order, user: User) {
  if (user.role.role !== 'admin' && user.role.role !== 'manager') return error(403, 'Недостатньо прав')
  if (!visibleOrder(o, user)) return error(403, 'Замовлення іншої філії можна лише переглядати')
  const reason = sendBlock(o)
  return reason ? error(409, `Не можна надіслати: ${reason}`) : null
}
const editable = (o: Order, user: User) => (user.role.role === 'admin' || user.role.role === 'manager') && EDITABLE_STATUSES.includes(o.status)

const branchName = (id: string) => db.branches.find((b) => b.id === id)?.name ?? '—'
/** «Виготовляє»: until the order is being printed; the work planned by hand is planned again. Returns why it cannot */
function moveProduction(o: Order, user: User, to: string): string | null {
  if (to === o.production_branch_id) return null
  if (stageIndex(o.status) < 0 || stageIndex(o.status) >= stageIndex('printing')) return 'Замовлення вже друкується'
  if (!db.branches.some((b) => b.id === to && b.workshop)) return 'Філія не має цеху'
  const lacks = missingAt(to, planItemsOf(itemsOf(o)))
  if (lacks.length) return `Немає обладнання: ${lacks.join(', ')}`
  log(o, user, { group: 'production', text: 'Змінено поле «Виготовляє»', old: branchName(o.production_branch_id), new: branchName(to) })
  o.production_branch_id = to
  for (const id of Object.keys(db.workPins)) if (id.startsWith(`${o.number}:`)) delete db.workPins[id]
  db.workLog = db.workLog?.filter((t) => t.order !== o.number)
  saveDb()
  return null
}

export const orderDocHandlers = [
  // automatic messages that have not gone yet (Auto-Message): the page asks often, a WebSocket later
  http.get(
    `${API}/outbox`,
    handle(({ user }) => {
      settleOutbox()
      return HttpResponse.json(outboxOf(user))
    }),
  ),
  http.post(
    `${API}/outbox`,
    handle(async ({ request, user }) => {
      const { ids, action } = (await request.json()) as { ids: string[]; action: OutboxAction }
      return HttpResponse.json({ late: actOutbox(user, ids, action), items: outboxOf(user) })
    }),
  ),

  http.get(
    `${API}/orders/:ref`,
    handle(({ params, user }) => {
      const o = findOrder(decodeURIComponent(String(params.ref)))
      return o ? HttpResponse.json(buildDoc(o, user)) : error(404, 'Замовлення не знайдено')
    }),
  ),

  // State change from the document: one step or a jump (skipped stages logged); back needs a reason.
  http.put(
    `${API}/orders/:ref/status`,
    handle(async ({ params, request, user }) => {
      const o = findOrder(decodeURIComponent(String(params.ref)))
      if (!o) return error(404, 'Замовлення не знайдено')
      const b = (await request.json()) as { status: OrderStatus; reason?: string; comment?: string; notify?: string[]; writeOff?: Array<{ balanceId: string; qty: number }> }
      const from = o.status
      if (b.status === 'canceled') {
        if (!b.reason) return error(422, 'Вкажіть причину скасування')
        const asked = materialsToAsk(o)
        if (asked.length && !b.writeOff) return error(422, 'Вкажіть, скільки матеріалу списати')
        const written = writeOffCanceled(o, b.writeOff ?? [])
        if (!written.ok) return error(written.status, written.detail)
        o.canceled_from = from
        o.status = 'canceled'
        sysComment(o, user, `✕ Замовлення скасовано: ${b.reason}${b.comment ? `. ${b.comment}` : ''}`)
        log(o, user, { group: 'status', text: `Замовлення скасовано · ${b.reason}`, from, to: 'canceled' })
        autoMessage(o, user, 'canceled')
        saveDb()
        return HttpResponse.json(buildDoc(o, user))
      }
      const doc = buildDoc(o)
      const opts = stateOptions(rolesOf(user), { status: from, payment_status: o.payment_status, on_contract: doc.on_contract, start_block: doc.start_block, in_merged: Boolean(doc.merged), imposed: doc.items.every((i) => i.imposeOk) })
      const opt = [...opts.back, ...opts.forward].find((x) => x.status === b.status)
      if (!opt) return error(409, 'Перехід недоступний')
      if (opt.disabled) return error(409, opt.disabled)
      const back = stageIndex(b.status) < stageIndex(from)
      if (back && (!b.reason || (b.comment ?? '').trim().length < 5)) return error(422, 'Вкажіть причину й коментар (від 5 символів)')
      await delay(300)
      const skipped = back ? [] : LIFECYCLE.slice(stageIndex(from) + 1, stageIndex(b.status))
      o.status = b.status
      // moved by hand: a canceled posting no longer takes it back
      delete o.auto_started
      if (b.status === 'paid') payByStatus(db, o, now(), { name: nameOf(user), manual: true })
      // a confirmed quote of a payer with a contract joins the super-order
      if ((from === 'calculation' || from === 'remind') && !back) collect(o, user)
      if (b.status === 'successful') o.done_at = now().toISOString()
      if (back) {
        sysComment(o, user, `↩ Повернуто на «${ORDER_STATUS_LABEL[b.status]}»: ${b.reason}. ${b.comment}`)
        log(o, user, { group: 'status', text: `Повернуто · ${b.reason}`, from, to: b.status })
      } else {
        log(o, user, { group: 'status', text: 'Стан змінено', from, to: b.status, skipped: skipped.length ? skipped : undefined })
        if (b.status === 'paid') afterPaid(o, user)
        else autoMessage(o, user, eventOf(b.status, o.delivery.type))
        docsAfter(o, user, from)
      }
      saveDb()
      return HttpResponse.json(buildDoc(o, user))
    }),
  ),

  // Requisites edited in the document (only before production): payment, delivery, deadline, channel, urgent, client
  http.put(
    `${API}/orders/:ref`,
    handle(async ({ params, request, user }) => {
      const o = findOrder(decodeURIComponent(String(params.ref)))
      if (!o) return error(404, 'Замовлення не знайдено')
      const b = (await request.json()) as Partial<{ payment_method: PaymentMethod; organization_id: string; finish_at: string; channel: SalesChannel; is_urgent: boolean; contact_id: string; payer_company_id: string | null; delivery: Order['delivery']; branch_id: string; production_branch_id: string }>
      // only the deadline may move after production starts (Order-Detail-Deadline-Overdue)
      const onlyDeadline = Object.keys(b).every((k) => k === 'finish_at')
      const staff = user.role.role === 'admin' || user.role.role === 'manager'
      if (b.production_branch_id && Object.keys(b).length === 1) {
        const refusal = staff ? moveProduction(o, user, b.production_branch_id) : 'Недоступно для вашої ролі'
        return refusal ? error(409, refusal) : HttpResponse.json(buildDoc(o, user))
      }
      if (!(editable(o, user) || (onlyDeadline && staff && !['successful', 'canceled', 'returned'].includes(o.status)))) return error(409, 'Замовлення в роботі — реквізити не змінюються')
      const seller = db.ownCompanies.find((c) => c.id === (b.organization_id ?? o.company_id))
      const method = b.payment_method ?? o.payment_method
      if ((b.organization_id || b.payment_method) && seller && method && !takes(seller, method)) return error(422, 'Ця організація приймає лише оплату на рахунок')
      const field = (label: string, old: string, nw: string) => {
        if (old !== nw) log(o, user, { group: 'status', text: `Змінено поле «${label}»`, old, new: nw })
      }
      if (b.branch_id && b.branch_id !== o.branch_id) {
        const [was, next] = [o.branch_id, b.branch_id].map((id) => db.branches.find((x) => x.id === id))
        if (!next?.pickup) return error(422, 'Філія не видає замовлень')
        // the receipt and its return belong to one cash register
        if (db.money.receipts.some((r) => r.orderId === o.id)) return error(409, 'За замовленням уже є чек: філію не змінюють')
        if (o.delivery.ttn) return error(409, `Спершу видаліть ТТН ${o.delivery.ttn}`)
        field('Приймає й видає', was?.name ?? '—', next.name)
        o.branch_id = next.id
        o.delivery = atBranch(o.delivery, next.id)
      }
      if (b.payment_method) {
        field('Оплата', o.payment_method ?? '—', b.payment_method)
        o.payment_method = b.payment_method
        if (o.status !== 'calculation' && o.status !== 'remind') autoDoc(o, user, 'invoice')
      }
      if (b.organization_id) {
        const name = (id: string) => shortNameOf(id) ?? '—'
        if (!shortNameOf(b.organization_id)) return error(422, 'Виберіть організацію')
        field('Організація', name(o.company_id), name(b.organization_id))
        o.company_id = b.organization_id
      }
      if (b.finish_at) {
        field('Дедлайн', o.finish_at ?? '—', b.finish_at)
        o.finish_at = b.finish_at
        o.deadline_has_time = true
      }
      if (b.channel) {
        field('Канал звернення', o.channel, b.channel)
        o.channel = b.channel
      }
      if (b.is_urgent !== undefined) {
        if (o.status !== 'calculation') return error(409, '«Терміново» змінюється лише в стані «Розрахунок»')
        o.is_urgent = b.is_urgent
      }
      if (b.delivery) {
        // the number belongs to the ТТН: requisites neither set nor lose it
        if (o.delivery.ttn) return error(409, `Спершу видаліть ТТН ${o.delivery.ttn}`)
        field('Доставка', `${o.delivery.type} · ${o.delivery.point}`, `${b.delivery.type} · ${b.delivery.point}`)
        o.delivery = atBranch({ ...b.delivery, ttn: null }, o.branch_id)
      }
      if (b.contact_id) {
        const c = db.contacts.find((x) => x.id === b.contact_id)
        const payer = b.payer_company_id ? db.clientCompanies.find((x) => x.id === b.payer_company_id) : null
        const payerChanged = (payer?.id ?? c?.id) !== o.customer_id
        const merged = o.super_order_id ? findMerged(db, o.super_order_id) : undefined
        if (c && merged && payerChanged) {
          const left = removeOrder(db, merged, o.id, now(), nameOf(user))
          if (!left.ok) return error(left.status, left.detail)
        }
        if (c) {
          field('Контакт · Платник', `${o.contact_name} · ${o.customer_name}`, `${c.name} · ${payer?.name ?? 'особисто'}`)
          o.contact_id = c.id
          o.payer_company_id = payer?.id ?? null
          o.customer_id = payer?.id ?? c.id
          o.customer_name = payer?.name ?? c.name
          o.contact_name = payer ? c.name : 'приватна особа'
          if (payerChanged) collect(o, user)
        }
      }
      saveDb()
      return HttpResponse.json(buildDoc(o, user))
    }),
  ),

  http.put(
    `${API}/orders/:ref/items`,
    handle(async ({ params, request, user }) => {
      const o = findOrder(decodeURIComponent(String(params.ref)))
      if (!o) return error(404, 'Замовлення не знайдено')
      if (!editable(o, user)) return error(409, 'Замовлення в роботі — вироби змінюються через «Створити на підставі»')
      const { items } = (await request.json()) as { items: DocItem[] }
      // a larger discount given by the admin stays; the manager only cannot give one
      const had = new Map(itemsOf(o).map((i) => [i.id, i.discount]))
      const refusal = discountRefusal(user, items.filter((i) => i.discount > (had.get(i.id) ?? 0)), 0)
      if (refusal) return error(422, refusal)
      db.items[o.id] = nameLayouts(o.number, items)
      const total = items.reduce((s, i) => s + i.price - i.discount, 0)
      o.total_price = total.toFixed(2)
      o.summary = items.map((i) => `${i.name} · ${i.qty} ${i.unit}`).join('; ')
      log(o, user, { group: 'production', text: 'Змінено склад виробів' })
      saveDb()
      return HttpResponse.json(buildDoc(o, user))
    }),
  ),

  // Executor: item ready ↔ in work (partial completion)
  http.patch(
    `${API}/orders/:ref/items/:itemId`,
    handle(async ({ params, request, user }) => {
      const o = findOrder(decodeURIComponent(String(params.ref)))
      if (!o) return error(404, 'Замовлення не знайдено')
      const items = itemsOf(o)
      const n = items.findIndex((i) => i.id === params.itemId)
      if (n < 0) return error(404, 'Виріб не знайдено')
      const { ready } = (await request.json()) as { ready: boolean }
      items[n].ready = ready
      sysComment(o, user, ready ? `✓ Виріб ${n + 1} готовий` : `Виріб ${n + 1} знову в роботі`)
      log(o, user, { group: 'production', text: ready ? `Виріб ${n + 1} готовий` : `Виріб ${n + 1} знову в роботі` })
      saveDb()
      return HttpResponse.json(buildDoc(o, user))
    }),
  ),

  http.post(
    `${API}/orders/:ref/comments`,
    handle(async ({ params, request, user }) => {
      const o = findOrder(decodeURIComponent(String(params.ref)))
      if (!o) return error(404, 'Замовлення не знайдено')
      const { text = '', file } = (await request.json()) as { text?: string; file?: ChatFile }
      if (!text.trim() && !file) return error(422, 'Коментар порожній')
      const c: OrderComment = { id: crypto.randomUUID(), order_id: o.id, author: nameOf(user), role: ROLE_TITLE[user.role.role], text: text.trim(), created_at: now().toISOString(), ...(file ? { file } : {}) }
      db.comments.push(c)
      notifyMentions({ text: c.text, actor: user, order: o.number })
      log(o, user, { group: 'comments', text: file ? `Додано файл «${file.name}» до коментарів` : 'Додано коментар' })
      saveDb()
      return HttpResponse.json(c, { status: 201 })
    }),
  ),

  // «Повідомити клієнта?» after «Готово»
  http.post(
    `${API}/orders/:ref/notify`,
    handle(async ({ params, request, user }) => {
      const o = findOrder(decodeURIComponent(String(params.ref)))
      if (!o) return error(404, 'Замовлення не знайдено')
      const { channel, text } = (await request.json()) as { channel: MessageChannel; text: string }
      if (!text.trim() || /\{[^{}]*\}/.test(text)) return error(422, 'Заповніть текст повідомлення')
      await delay(700)
      if (putInChat(clientOf(o).contact_id, channel, { text: text.trim(), author: nameOf(user), orderNumber: o.number })) chatStore.save()
      log(o, user, { group: 'comments', text: `Клієнту надіслано повідомлення · ${MESSAGE_CHANNEL[channel]}` })
      saveDb()
      return HttpResponse.json({ ok: true })
    }),
  ),

  // the text of an event for this order, «Повідомити клієнта?» shows it
  http.get(
    `${API}/orders/:ref/message`,
    handle(({ params, url }) => {
      const o = findOrder(decodeURIComponent(String(params.ref)))
      if (!o) return error(404, 'Замовлення не знайдено')
      const event = url.searchParams.get('event') as MessageEvent
      if (!(event in EVENTS)) return error(422, 'Невідома подія')
      const { mode, text, channel, channels } = messageFor(o, clientOf(o).contact_id, event)
      return HttpResponse.json({ mode, text, channel, channels })
    }),
  ),

  // «Надіслати клієнту» (Order-Send): the order for confirmation, by hand
  http.get(
    `${API}/orders/:ref/confirmation`,
    handle(({ params, user }) => {
      const o = findOrder(decodeURIComponent(String(params.ref)))
      if (!o) return error(404, 'Замовлення не знайдено')
      const refused = refusal(o, user)
      if (refused) return refused
      const { contact_id } = clientOf(o)
      const { mode, text, channel, channels } = messageFor(o, contact_id, 'accepted')
      const last = db.orderSends?.[o.id]?.at(-1)
      const { state, ...sent } = last ?? { state: '' }
      return HttpResponse.json({ mode, text, channel, channels, client: db.contacts.find((c) => c.id === contact_id)?.name ?? o.customer_name, sent: last ? sent : null, changed: Boolean(last && state !== stateOf(o)) })
    }),
  ),
  // goes only when it agrees with the conversation, or when the manager insists
  http.post(
    `${API}/orders/:ref/confirmation`,
    handle(async ({ params, request, user }) => {
      const o = findOrder(decodeURIComponent(String(params.ref)))
      if (!o) return error(404, 'Замовлення не знайдено')
      const refused = refusal(o, user)
      if (refused) return refused
      const b = (await request.json()) as { channel: MessageChannel; text: string; force?: boolean }
      const text = b.text.trim()
      if (!text || /\{[^{}]*\}/.test(text)) return error(422, 'Заповніть текст повідомлення')
      const { contact_id } = clientOf(o)
      const to = messageFor(o, contact_id, 'accepted').channels.find((c) => c.channel === b.channel)
      if (!to) return error(422, 'Канал зараз не приймає повідомлень')
      const talk = chatStore.get().chats.find((c) => c.contactId === contact_id && c.orderNumber === o.number)
      const diffs = talk ? checkForm(talk, o) : []
      if (talk && diffs.length) {
        if (!b.force) return HttpResponse.json({ sent: false, diffs, chat: viewOf(talk, user) })
        logForced(talk, nameOf(user), diffs)
      }
      const c = putInChat(contact_id, b.channel, { text, author: nameOf(user), orderNumber: o.number, confirm: true })
      if (c) c.readAt[user.id] = now().toISOString()
      if (c || diffs.length) chatStore.save()
      const sends = ((db.orderSends ??= {})[o.id] ??= [])
      log(o, user, { group: 'comments', text: `Замовлення надіслано клієнту${sends.length ? ' ще раз' : ''} · ${MESSAGE_CHANNEL[b.channel]}` })
      sends.push({ at: now().toISOString(), author: nameOf(user), channel: b.channel, address: to.address, state: stateOf(o) })
      saveDb()
      return HttpResponse.json({ sent: true }, { status: 201 })
    }),
  ),
  // copied to the clipboard: nobody knows whether it was sent
  http.post(
    `${API}/orders/:ref/confirmation/copied`,
    handle(({ params, user }) => {
      const o = findOrder(decodeURIComponent(String(params.ref)))
      if (!o) return error(404, 'Замовлення не знайдено')
      const refused = refusal(o, user)
      if (refused) return refused
      log(o, user, { group: 'comments', text: 'Скопійовано текст замовлення для клієнта' })
      saveDb()
      return new HttpResponse(null, { status: 204 })
    }),
  ),

  // «Повтор без змін / зі змінами» (Orders-Basis): a copy of the same series with current prices
  http.post(
    `${API}/orders/:ref/repeat`,
    handle(async ({ params, request, user }) => {
      const o = findOrder(decodeURIComponent(String(params.ref)))
      if (!o) return error(404, 'Замовлення не знайдено')
      const { with_changes } = (await request.json()) as { with_changes: boolean }
      await delay(500)
      const lines = itemsOf(o).map((it) => ({ ...it, id: crypto.randomUUID(), ready: false, imposeOk: false }))
      const num = Math.max(...db.orders.filter((x) => x.source === o.source).map((x) => x.order_number_id)) + 1
      const r: Order = {
        ...o,
        id: crypto.randomUUID(),
        order_number_id: num,
        number: `${o.source}-${String(num).padStart(4, '0')}`,
        status: with_changes ? 'calculation' : 'pending',
        payment_status: 'pending',
        created_at: now().toISOString(),
        done_at: null,
        is_reprint: false,
        reprint_of: null,
        super_order_id: null,
        baf: null,
        delivery: { ...o.delivery, ttn: null },
        manager_id: o.manager_id ?? user.id,
        manager_name: o.manager_name ?? nameOf(user),
        executor_ids: [],
        executor_names: [],
      }
      db.orders.unshift(r)
      db.items[r.id] = nameLayouts(r.number, lines)
      log(o, user, { group: 'documents', text: `Створено повтор ${r.number} · ${with_changes ? 'зі змінами' : 'без змін'}` })
      collect(r, user)
      log(r, user, { group: 'origin', text: `Повтор замовлення ${o.number} · ${with_changes ? 'зі змінами' : 'без змін'}` })
      saveDb()
      return HttpResponse.json(r, { status: 201 })
    }),
  ),

  // «Створити на підставі → Передрук (брак)»: same series, current prices, 0 ₴ to pay, «Оплачено»
  http.post(
    `${API}/orders/:ref/reprint`,
    handle(async ({ params, request, user }) => {
      const o = findOrder(decodeURIComponent(String(params.ref)))
      if (!o) return error(404, 'Замовлення не знайдено')
      if (stageIndex(o.status) < stageIndex('printed')) return error(409, 'Передрук — лише для замовлень від «Надруковано»')
      const b = (await request.json()) as { items: Array<{ id: string; qty: number }>; reason: string; responsible: string; comment: string }
      if (!b.items?.length || !b.reason || !b.responsible) return error(422, 'Виберіть позиції, причину й відповідального')
      await delay(600)
      const src = itemsOf(o)
      const lines = b.items.map((x) => {
        const it = src.find((i) => i.id === x.id)!
        const k = x.qty / it.qty
        return { ...it, id: crypto.randomUUID(), qty: x.qty, price: Math.round(it.price * k * 100) / 100, ready: false, imposeOk: false }
      })
      const loss = Math.round(lines.reduce((s, i) => s + i.price * 0.62, 0))
      const same = db.orders.filter((x) => x.source === o.source)
      const num = Math.max(...same.map((x) => x.order_number_id)) + 1
      const r: Order = {
        ...o,
        id: crypto.randomUUID(),
        order_number_id: num,
        number: `${o.source}-${String(num).padStart(4, '0')}`,
        status: 'paid',
        payment_status: 'paid',
        total_price: '0.00',
        created_at: now().toISOString(),
        done_at: null,
        is_reprint: true,
        baf: null,
        super_order_id: null,
        summary: lines.map((i) => `${i.name} · ${i.qty} ${i.unit}`).join('; '),
        reprint_of: { number: o.number, reason: b.reason, responsible: b.responsible, loss },
        manager_id: o.manager_id ?? user.id,
        manager_name: o.manager_name ?? nameOf(user),
      }
      db.orders.unshift(r)
      db.items[r.id] = nameLayouts(r.number, lines)
      log(o, user, { group: 'documents', text: `Створено передрук ${r.number} · ${b.reason}` })
      log(r, user, { group: 'origin', text: `Передрук (брак) замовлення ${o.number} · ${b.reason}` })
      if (b.comment) db.comments.push({ id: crypto.randomUUID(), order_id: r.id, author: nameOf(user), role: ROLE_TITLE[user.role.role], text: b.comment, created_at: now().toISOString() })
      saveDb()
      return HttpResponse.json(r, { status: 201 })
    }),
  ),

  http.get(
    `${API}/orders/:ref/history`,
    handle(({ params, url }) => {
      const o = findOrder(decodeURIComponent(String(params.ref)))
      if (!o) return error(404, 'Замовлення не знайдено')
      const at = now()
      const stored = db.history.filter((e) => e.order_id === o.id)
      const all = [...(o.reprint_of ? [] : synthesizeHistory(withSeededTtn(o), itemsOf(o), at, seededMoney(o))), ...stored].sort((a, b) => a.at.localeCompare(b.at))
      const types = (url.searchParams.get('types') ?? '').split(',').filter(Boolean)
      const events = types.length ? all.filter((e) => e.group === 'origin' || e.group === 'finish' || types.includes(e.group)) : all
      return HttpResponse.json({ number: o.number, ...historyFrame(o, all, at), events })
    }),
  ),

  http.get(
    `${API}/orders/:ref/related`,
    handle(({ params }) => {
      const o = findOrder(decodeURIComponent(String(params.ref)))
      if (!o) return error(404, 'Замовлення не знайдено')
      return HttpResponse.json(relatedOf(o, db.orders.filter((x) => x.reprint_of?.number === o.number), moneyOf(db, o), o.super_order_id ? findMerged(db, o.super_order_id) : undefined, infoFor(db, o, now()), db.shipments[o.id]?.createdAt, db.bafOrders.find((x) => x.id === o.baf?.id)))
    }),
  ),
]
