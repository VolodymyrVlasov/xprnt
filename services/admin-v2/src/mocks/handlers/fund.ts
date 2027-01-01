import { http, HttpResponse } from 'msw'

import { calculate } from '@/features/distribution/calc'
import { partnerNames } from '@/features/distribution/model'
import type { Distribution, DistributionInput, DistributionRow, FinanceSetup, ObligationInput } from '@/features/distribution/types'
import { now } from '@/lib/clock'

import { fundStore, withLast } from '../fundStore'
import { API, cursorPage, error, handle } from './utils'

// «Фінанси» → «Розподіл коштів». The real one: order-service, routes/finance.py (with the word `orders`).

type Ctx = Parameters<Parameters<typeof handle>[0]>[0]
const admin = (fn: (ctx: Ctx) => Response | Promise<Response>) => handle((ctx) => (ctx.user.role.role === 'admin' ? fn(ctx) : error(403, 'Доступно лише адміністратору')))
const sum = (xs: Array<{ amount: number }>) => xs.reduce((a, x) => a + Math.round(x.amount * 100), 0) / 100
const done = () => new HttpResponse(null, { status: 204 })
const find = (ctx: Ctx) => fundStore.get().rows.find((d) => d.id === ctx.params.id)
const gone = () => error(404, 'Розрахунок не знайдено')

const row = (d: Distribution): DistributionRow => {
  const name = partnerNames(d.input)
  const r = d.result
  return { id: d.id, date: d.input.date, total: r.total, rest: r.rest, payments: sum(r.payments), payouts: sum(r.payouts), transfers: r.transfers.map((t) => ({ from: name(t.from), to: name(t.to), amount: t.amount })), author: d.author, sentAt: d.sentAt }
}

export const fundHandlers = [
  http.get(`${API}/finance/setup`, admin(() => HttpResponse.json(fundStore.get().setup))),
  http.put(`${API}/finance/setup`, admin(async ({ request }) => {
    const setup = (await request.json()) as FinanceSetup
    if (setup.partners.length && setup.partners.reduce((a, p) => a + Math.round(p.share * 100), 0) !== 10000) return error(422, 'Частки партнерів мають давати 100 %')
    fundStore.set({ setup })
    return HttpResponse.json(setup)
  })),
  http.get(`${API}/finance/chats`, admin(() => HttpResponse.json({ connected: true, groups: [{ id: '-1', name: 'Фінанси (приклад)' }] }))),

  http.get(`${API}/finance/obligations`, admin(() => HttpResponse.json(withLast(fundStore.get())))),
  http.put(`${API}/finance/obligations/:id`, admin(async ({ request, params }) => {
    const o = { ...((await request.json()) as ObligationInput), id: String(params.id) }
    const { obligations } = fundStore.get()
    fundStore.set({ obligations: obligations.some((x) => x.id === o.id) ? obligations.map((x) => (x.id === o.id ? o : x)) : [...obligations, o] })
    return HttpResponse.json(withLast(fundStore.get()).find((x) => x.id === o.id))
  })),
  http.delete(`${API}/finance/obligations/:id`, admin(({ params }) => {
    fundStore.set({ obligations: fundStore.get().obligations.filter((x) => x.id !== params.id) })
    return done()
  })),

  http.get(`${API}/finance/distributions`, admin(({ url }) => HttpResponse.json(cursorPage(url, fundStore.get().rows.map(row))))),
  http.get(`${API}/finance/distributions/latest`, admin(() => HttpResponse.json(fundStore.get().rows[0] ?? null))),
  http.get(`${API}/finance/distributions/:id`, admin((ctx) => {
    const d = find(ctx)
    return d ? HttpResponse.json(d) : gone()
  })),
  http.put(`${API}/finance/distributions/:id`, admin(async (ctx) => {
    const { version, input } = (await ctx.request.json()) as { version: number; input: DistributionInput }
    const was = find(ctx)
    if (version && !was) return gone()
    if (was && was.version !== version) return error(409, 'Розрахунок уже змінили в іншому вікні: відкрийте його ще раз')
    const result = calculate(input)
    if (result.errors.length) return error(422, result.errors[0])
    const d: Distribution = { id: String(ctx.params.id), version: version + 1, input, result, author: `${ctx.user.name} ${ctx.user.lastname ?? ''}`.trim(), updatedAt: now().toISOString(), sentAt: was?.sentAt ?? null }
    fundStore.set({ rows: [d, ...fundStore.get().rows.filter((x) => x.id !== d.id)] })
    return HttpResponse.json(d)
  })),
  http.delete(`${API}/finance/distributions/:id`, admin(({ params }) => {
    fundStore.set({ rows: fundStore.get().rows.filter((x) => x.id !== params.id) })
    return done()
  })),
  http.post(`${API}/finance/distributions/:id/send`, admin((ctx) => {
    const d = find(ctx)
    if (!d) return gone()
    const sent = { ...d, sentAt: now().toISOString() }
    fundStore.set({ rows: fundStore.get().rows.map((x) => (x.id === d.id ? sent : x)) })
    return HttpResponse.json(sent)
  })),
]
