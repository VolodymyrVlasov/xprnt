import { delay, http, HttpResponse } from 'msw'

import { dayOf } from '@/features/contracts/model'
import type { Addendum, Contract, ContractDraft, ContractFile, ContractPatch, ContractRow, ContractSettings, ContractState, EndReason, PayKind, SendChannel, Terms, TextSection } from '@/features/contracts/types'
import { now } from '@/lib/clock'
import type { User } from '@/types'

import * as store from '../contractStore'
import { db, saveDb } from '../db'
import type { Result } from '../mergedStore'
import { API, cursorPage, error, handle } from './utils'

// Contracts and the public offer (docs/admin-design/specs/43-contracts-offer.md). Mock contract, ours until the backend has one.

store.syncAll(db, now())

const C = `${API}/contracts`
type Ctx = Parameters<Parameters<typeof handle>[0]>[0]
type Resolver = (ctx: Ctx) => Response | Promise<Response>
const nameOf = (u: User) => `${u.name} ${u.lastname ?? ''}`.trim()

const staff = (resolver: Resolver) =>
  handle((ctx) => {
    if (ctx.user.role.role !== 'admin' && ctx.user.role.role !== 'manager') return error(403, 'Немає доступу до договорів')
    store.syncAll(db, now())
    return resolver(ctx)
  })
/** texts and settings are changed by the admin */
const admin = (resolver: Resolver) => staff((ctx) => (ctx.user.role.role === 'admin' ? resolver(ctx) : error(403, 'Змінює лише адміністратор')))
const body = async <T>(ctx: Ctx) => (await ctx.request.json()) as T

const reply = <T>(r: Result<T>, view: (v: T) => unknown = (v) => v, status = 200) => {
  if (!r.ok) return error(r.status, r.detail)
  saveDb()
  return r.value === null ? new HttpResponse(null, { status: 204 }) : HttpResponse.json(view(r.value) as object, { status })
}
const view = (c: Contract) => store.viewOf(db, c, now())

const onContract = (resolver: (c: Contract, ctx: Ctx) => Response | Promise<Response>) =>
  staff((ctx) => {
    const c = store.find(db, String(ctx.params.id))
    return c ? resolver(c, ctx) : error(404, 'Договір не знайдено')
  })
/** the contract itself or one of its addenda: `addendumId` in the body */
const onDocument = (resolver: (c: Contract, a: Addendum | undefined, b: Record<string, unknown>, ctx: Ctx) => Response | Promise<Response>) =>
  onContract(async (c, ctx) => {
    const b = await body<Record<string, unknown>>(ctx)
    const a = b.addendumId ? c.addenda.find((x) => x.id === b.addendumId) : undefined
    return b.addendumId && !a ? error(404, 'Додаткову угоду не знайдено') : resolver(c, a, b, ctx)
  })

/** files of the prototype live until the page is reloaded: they are too large for the storage of the browser */
const files = new Map<string, string>()

function filtered(url: URL): ContractRow[] {
  const q = url.searchParams
  const text = (q.get('q') ?? '').trim().toLowerCase()
  const list = (k: string) => (q.get(k) ?? '').split(',').filter(Boolean)
  const states = list('states') as ContractState[]
  const pay = list('pay') as PayKind[]
  return db.contractBook.contracts
    .map((c) => store.rowOf(db, c, now()))
    .filter(
      (r) =>
        (!text || [r.number, r.buyerName, r.contactName].some((x) => x?.toLowerCase().includes(text))) &&
        (!states.length || states.includes(r.state)) &&
        (!pay.length || pay.includes(r.terms.pay.kind)) &&
        (!q.get('sellerId') || r.sellerId === q.get('sellerId')) &&
        (!q.get('buyerId') || r.buyerId === q.get('buyerId')) &&
        (!q.get('manager') || r.managerName === q.get('manager')) &&
        (!q.get('until') || r.terms.until <= q.get('until')!) &&
        (!q.get('over') || r.over),
    )
    .sort((a, b) => b.date.localeCompare(a.date) || b.number.localeCompare(a.number))
}

export const contractHandlers = [
  http.get(C, staff(({ url }) => HttpResponse.json(cursorPage(url, filtered(url))))),
  http.get(`${C}/count`, staff(({ url }) => HttpResponse.json({ count: filtered(url).length }))),
  http.get(`${C}/managers`, staff(() => HttpResponse.json([...new Set(db.contractBook.contracts.map((c) => c.managerName))].sort((a, b) => a.localeCompare(b, 'uk'))))),
  http.get(`${C}/buyers`, staff(({ url }) => HttpResponse.json(store.buyers(db, url.searchParams.get('q') ?? '', now(), url.searchParams.get('id') ?? undefined)))),
  http.post(
    C,
    staff(async (ctx) => {
      const b = await body<ContractDraft>(ctx)
      await delay(300)
      return reply(store.create(db, b, now(), nameOf(ctx.user)), view, 201)
    }),
  ),
  http.get(`${C}/:id`, onContract((c) => HttpResponse.json(view(c)))),
  http.patch(`${C}/:id`, onContract(async (c, ctx) => reply(store.patch(db, c, await body<ContractPatch>(ctx), now(), nameOf(ctx.user)), view))),
  http.delete(`${C}/:id`, onContract((c) => reply(store.remove(db, c)))),
  http.get(`${C}/:id/history`, onContract((c) => HttpResponse.json([...c.history].reverse()))),
  http.get(`${C}/:id/text`, onContract((c) => HttpResponse.json(store.contractText(db, c)))),
  /** how the text will look with these changes; nothing is saved */
  http.post(`${C}/:id/text/preview`, onContract(async (c, ctx) => HttpResponse.json(store.contractText(db, c, (await body<{ sections: TextSection[] }>(ctx)).sections)))),
  http.post(`${C}/:id/send`, onDocument((c, a, b, { user }) => reply(store.send(db, c, a, b as { channel: SendChannel; email?: string | null }, now(), nameOf(user)), view))),
  http.post(`${C}/:id/recall`, onDocument((c, a, _b, { user }) => reply(store.recall(c, a, now(), nameOf(user)), view))),
  http.post(`${C}/:id/sign`, onDocument((c, a, b, { user }) => reply(store.sign(db, c, a, b as { date: string; file?: ContractFile | null }, now(), nameOf(user)), view))),
  http.post(`${C}/:id/addenda`, onContract(async (c, ctx) => reply(store.addAddendum(db, c, await body<{ from: string; terms: Terms }>(ctx), now(), nameOf(ctx.user)), view, 201))),
  http.delete(
    `${C}/:id/addenda/:addendumId`,
    onContract((c, { params, user }) => {
      const a = c.addenda.find((x) => x.id === params.addendumId)
      return a ? reply(store.removeAddendum(c, a, now(), nameOf(user)), view) : error(404, 'Додаткову угоду не знайдено')
    }),
  ),
  http.post(`${C}/:id/end`, onContract(async (c, ctx) => reply(store.end(db, c, await body<{ date: string; reason: EndReason }>(ctx), now(), nameOf(ctx.user)), view))),
  // the file comes as a data URL: the real server will take the file itself
  http.post(
    `${API}/contract-files`,
    staff(async (ctx) => {
      const { name, size, url } = await body<{ name: string; size: number; url: string }>(ctx)
      if (size > store.MAX_FILE) return error(422, 'Файл більший за 20 МБ')
      const f: ContractFile = { id: crypto.randomUUID(), name, size }
      files.set(f.id, url)
      return HttpResponse.json(f, { status: 201 })
    }),
  ),
  http.get(
    `${API}/contract-files/:id`,
    staff(({ params }) => {
      const url = files.get(String(params.id))
      return url ? HttpResponse.json({ url }) : error(404, 'У прототипі файл доступний лише до перезавантаження сторінки')
    }),
  ),
  http.post(`${C}/:id/files`, onContract(async (c, ctx) => reply(store.addFile(c, await body<ContractFile>(ctx), now(), nameOf(ctx.user)), view))),

  http.get(`${API}/contract-settings`, staff(() => HttpResponse.json(db.contractBook.settings))),
  http.put(`${API}/contract-settings`, admin(async (ctx) => reply(store.saveSettings(db, await body<ContractSettings>(ctx))))),
  http.get(`${API}/contract-templates`, staff(() => HttpResponse.json(store.templateRows(db)))),
  http.post(`${API}/contract-templates`, admin(async (ctx) => reply(store.copyTemplate(db, (await body<{ name: string }>(ctx)).name, now()), undefined, 201))),
  ...(['get', 'put', 'post'] as const).map((method) =>
    http[method](
      `${API}/contract-templates/:id${method === 'post' ? '/preview' : ''}`,
      admin(async (ctx) => {
        const t = db.contractBook.templates.find((x) => x.id === ctx.params.id)
        if (!t) return error(404, 'Шаблон не знайдено')
        if (method === 'get') return HttpResponse.json(store.templateText(db, t))
        const { sections } = await body<{ sections: TextSection[] }>(ctx)
        return method === 'post' ? HttpResponse.json(store.templateText(db, t, sections)) : reply(store.saveTemplate(t, sections, now()), (x) => store.templateText(db, x))
      }),
    ),
  ),

  http.get(`${API}/offer/versions`, staff(() => HttpResponse.json(store.offerRows(db, now())))),
  http.get(
    `${API}/offer/versions/:version`,
    staff(({ params }) => {
      const v = db.contractBook.versions.find((x) => String(x.version) === params.version)
      return v ? HttpResponse.json(v) : error(404, 'Версію не знайдено')
    }),
  ),
  http.get(
    `${API}/offer/draft`,
    admin(() => {
      const t = store.offerText(db, now())
      saveDb()
      return HttpResponse.json(t)
    }),
  ),
  http.put(`${API}/offer/draft`, admin(async (ctx) => reply(store.saveOffer(db, (await body<{ sections: TextSection[] }>(ctx)).sections, now()), () => store.offerText(db, now())))),
  http.post(`${API}/offer/draft/preview`, admin(async (ctx) => HttpResponse.json(store.offerText(db, now(), (await body<{ sections: TextSection[] }>(ctx)).sections)))),
  http.post(`${API}/offer/publish`, admin(async (ctx) => reply(store.publishOffer(db, await body<{ from: string; reviewedBy: string; reviewed: boolean }>(ctx), now(), nameOf(ctx.user))))),
  http.get(`${API}/contacts/:id/offer-acceptances`, staff(({ params }) => HttpResponse.json(store.acceptances(db, String(params.id))))),
  /** the version valid today */
  http.get(`${API}/offer`, staff(() => HttpResponse.json(store.offerOn(db, dayOf(now()))))),
]
