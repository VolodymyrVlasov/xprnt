import { http, HttpResponse } from 'msw'

import { amortPerUnit, optionPrices } from '@/features/equipment/pricing'
import { costUah, tierPrices } from '@/features/nomenclature/pricing'
import type { ProfileInput, UserAccess } from '@/features/profile/types'
import { passwordError, profileError } from '@/features/profile/model'
import { dictionaryError, discountError, FORM_KEYS, messagesError, nextRates, printError } from '@/features/settings/model'
import type { Dictionaries, DiscountSettings, ExchangeRates, MessageSettings, PrintSettings, RateRule, Rates, RatesPreview } from '@/features/settings/types'
import { now } from '@/lib/clock'
import { normalizePhone } from '@/lib/phone'
import type { User } from '@/types'

import { FX } from '../data/nomenclature'
import { NBU } from '../data/office'
import { withRights } from '../access'
import { homeBranch, oneBranch } from '../branchScope'
import { db, saveDb } from '../db'
import { equipmentState } from '../equipmentStore'
import { nomState } from '../nomenclatureStore'
import { officeStore } from '../officeStore'
import { API, error, handle } from './utils'

// «Налаштування»: друк, повідомлення, знижки, курси, довідники; «Профіль» (docs/admin-design/specs/37-settings.md). Mock contract.

type Ctx = Parameters<Parameters<typeof handle>[0]>[0]
const admin = (fn: (ctx: Ctx) => Response | Promise<Response>) => handle((ctx) => (ctx.user.role.role === 'admin' ? fn(ctx) : error(403, 'Доступно лише адміністратору')))
const nameOf = (u: User) => `${u.name} ${u.lastname ?? ''}`.trim()

/** the server checks what the browser has checked */
export const discountRefusal = (u: User, lines: Array<{ price: number; discount?: number }>, order: number) => (u.role.role === 'admin' ? null : discountError(lines, order, officeStore.get().discounts))

/** the settings of a branch: `?branchId=`, else the one chosen in the header, else the main one of the person */
function printOf(ctx: Parameters<typeof oneBranch>[0]): PrintSettings {
  const { print } = officeStore.get()
  const branchId = oneBranch(ctx) ?? homeBranch(ctx.user)
  return print[branchId] ?? { branchId, agent: false, printers: [], forms: Object.fromEntries(FORM_KEYS.map((k) => [k, { printerId: null, copies: 1, auto: false }])) as PrintSettings['forms'] }
}

const rates = (): ExchangeRates => ({ ...officeStore.get().rates, nbu: NBU })
const validRates = (r: Rates) => [r.EUR, r.USD].every((x) => Number.isFinite(x) && x > 0 && x < 1000)

/** how many prices change with other rates */
export function previewRates(next: Rates): RatesPreview {
  const fx = { ...FX, ...next }
  const differ = (a: number[], b: number[]) => a.some((x, i) => x !== b[i])
  const items = nomState.items.filter((i) => {
    const tiers = i.tiers ?? nomState.groups.find((g) => g.id === i.groupId)!.tiers
    return differ(tierPrices(costUah(i.cost, FX), tiers), tierPrices(costUah(i.cost, fx), tiers))
  })
  const options = equipmentState.items.flatMap((e) =>
    e.options.map((o) => {
      const at = (f: typeof fx) => optionPrices(o, amortPerUnit(e.amortCost, e.amortUnits, e.amortCurrency, f), f)
      return differ(at(FX), at(fx))
    }),
  )
  return { items: items.length, itemsTotal: nomState.items.length, options: options.filter(Boolean).length, optionsTotal: options.length }
}

export function dictionaries(): Dictionaries {
  const { suppliers, reasons } = officeStore.get()
  const free = (rows: Array<{ id: string; name: string }>) => rows.map((r) => ({ ...r, used: 0 }))
  return {
    suppliers: suppliers.map((s) => ({ ...s, used: nomState.items.filter((i) => i.supplierId === s.id).length })),
    cancelReasons: free(reasons.cancelReasons),
    backReasons: free(reasons.backReasons),
    reprintReasons: free(reasons.reprintReasons),
    refundReasons: free(reasons.refundReasons),
  }
}

/** this browser and an invented phone, until the backend keeps the sign-ins */
function sessionsOf(u: User) {
  return (officeStore.get().sessions[u.id] ??= [
    { id: 'this', device: 'Chrome, Windows', city: 'Київ', at: now().toISOString() },
    { id: 'phone', device: 'Safari, iPhone', city: 'Київ', at: '2026-11-24T19:05:00' },
  ])
}
const access = (u: User): UserAccess => ({ passwordAt: officeStore.get().passwordAt[u.id] ?? '2026-10-12T10:00:00', sessions: sessionsOf(u).map((s) => ({ ...s, current: s.id === 'this' })) })

export const officeHandlers = [
  // every branch has its own printers
  http.get(`${API}/print-settings`, handle((ctx) => HttpResponse.json(printOf(ctx)))),
  http.put(
    `${API}/print-settings`,
    admin(async (ctx) => {
      const b = (await ctx.request.json()) as PrintSettings
      const { branchId, agent } = printOf(ctx)
      const print = { branchId, agent, printers: b.printers.map((p) => ({ ...p, name: p.name.trim() })), forms: b.forms }
      const wrong = printError(print)
      if (wrong) return error(422, wrong)
      officeStore.set({ print: { ...officeStore.get().print, [branchId]: print } })
      return HttpResponse.json(print)
    }),
  ),

  http.get(`${API}/message-settings`, admin(() => HttpResponse.json(officeStore.get().messages))),
  http.put(
    `${API}/message-settings`,
    admin(async ({ request }) => {
      const messages = (await request.json()) as MessageSettings
      const wrong = messagesError(messages)
      if (wrong) return error(422, wrong)
      officeStore.set({ messages })
      return HttpResponse.json(messages)
    }),
  ),

  http.get(`${API}/discount-settings`, handle(() => HttpResponse.json(officeStore.get().discounts))),
  http.put(
    `${API}/discount-settings`,
    admin(async ({ request }) => {
      const { managerItemPct, managerOrderPct } = (await request.json()) as DiscountSettings
      if ([managerItemPct, managerOrderPct].some((x) => !(x >= 0 && x <= 100))) return error(422, 'Знижка — від 0 до 100 %')
      officeStore.set({ discounts: { managerItemPct, managerOrderPct } })
      return HttpResponse.json(officeStore.get().discounts)
    }),
  ),

  http.get(`${API}/exchange-rates`, admin(() => HttpResponse.json(rates()))),
  http.post(
    `${API}/exchange-rates/preview`,
    admin(async ({ request }) => {
      const b = (await request.json()) as Rates
      return validRates(b) ? HttpResponse.json(previewRates(b)) : error(422, 'Перевірте курс')
    }),
  ),
  http.put(
    `${API}/exchange-rates`,
    admin(async ({ request, user }) => {
      const b = (await request.json()) as RateRule & { rates: Rates }
      const was = officeStore.get().rates
      if (!(b.reservePct >= 0 && b.reservePct <= 50)) return error(422, 'Запас — від 0 до 50 %')
      const next = nextRates(b, b.rates, NBU.rates)
      if (!validRates(next)) return error(422, 'Перевірте курс')
      const changed = next.EUR !== was.rates.EUR || next.USD !== was.rates.USD
      officeStore.set({
        rates: { mode: b.mode, reservePct: b.reservePct, rates: next, history: changed ? [{ at: now().toISOString(), rates: next, author: b.mode === 'daily' ? 'За НБУ' : nameOf(user) }, ...was.history] : was.history },
      })
      return HttpResponse.json(rates())
    }),
  ),

  // everyone chooses from these lists, the admin changes them
  http.get(`${API}/dictionaries`, handle(() => HttpResponse.json(dictionaries()))),
  http.put(
    `${API}/dictionaries`,
    admin(async ({ request }) => {
      const b = (await request.json()) as Dictionaries
      const rows = (key: keyof Dictionaries) => b[key].map(({ id, name }) => ({ id, name: name.trim() }))
      for (const key of Object.keys(dictionaries()) as Array<keyof Dictionaries>) {
        const wrong = dictionaryError(key, b[key])
        if (wrong) return error(422, wrong)
      }
      const lost = dictionaries().suppliers.find((s) => s.used && !b.suppliers.some((x) => x.id === s.id))
      if (lost) return error(409, `«${lost.name}» стоїть у позиціях номенклатури`)
      officeStore.set({ suppliers: rows('suppliers'), reasons: { cancelReasons: rows('cancelReasons'), backReasons: rows('backReasons'), reprintReasons: rows('reprintReasons'), refundReasons: rows('refundReasons') } })
      return HttpResponse.json(dictionaries())
    }),
  ),

  // ---------------------------------------------------------------- profile
  http.put(
    `${API}/users/me`,
    handle(async ({ request, user }) => {
      const b = (await request.json()) as ProfileInput
      const wrong = profileError(b)
      if (wrong) return error(422, wrong)
      const email = b.email.trim().toLowerCase()
      const phone = normalizePhone(b.phone)
      if (db.users.some((u) => u.id !== user.id && u.email.toLowerCase() === email) || db.employees.some((e) => e.id !== user.id && e.email.toLowerCase() === email)) return error(409, 'Такий e-mail уже є в іншого працівника')
      if (phone && db.employees.some((e) => e.id !== user.id && e.phone && normalizePhone(e.phone) === phone)) return error(409, 'Такий телефон уже є в іншого працівника')
      const names = { name: b.name.trim(), lastname: b.lastname.trim() }
      Object.assign(user, { ...names, email, phone1: phone, telegram: b.telegram.trim() || null })
      const me = db.employees.find((e) => e.id === user.id)
      if (me) Object.assign(me, { ...names, email, phone })
      saveDb()
      return HttpResponse.json(withRights(user))
    }),
  ),
  http.get(`${API}/users/me/access`, handle(({ user }) => HttpResponse.json(access(user)))),
  http.post(
    `${API}/users/me/password`,
    handle(async ({ request, user }) => {
      const b = (await request.json()) as { current: string; next: string }
      // the prototype has no passwords: any current one is taken
      if (!b.current) return error(422, 'Вкажіть поточний пароль')
      const wrong = passwordError(b.current, b.next)
      if (wrong) return error(422, wrong)
      const { sessions, passwordAt } = officeStore.get()
      officeStore.set({ sessions: { ...sessions, [user.id]: sessionsOf(user).filter((s) => s.id === 'this') }, passwordAt: { ...passwordAt, [user.id]: now().toISOString() } })
      return HttpResponse.json(access(user))
    }),
  ),
  http.delete(
    `${API}/users/me/sessions/:id`,
    handle(({ params, user }) => {
      if (params.id === 'this') return error(409, 'Це поточний сеанс')
      officeStore.set({ sessions: { ...officeStore.get().sessions, [user.id]: sessionsOf(user).filter((s) => s.id !== params.id) } })
      return HttpResponse.json(access(user))
    }),
  ),
]
