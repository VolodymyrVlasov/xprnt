import { http, HttpResponse } from 'msw'

import type { Balance, CountReason, CountStart, ReceiptSave, ScanFile, StockDoc, StockGroup, TransferSave, WriteoffBody } from '@/features/stock/types'
import { cents } from '@/features/merged/model'
import { now } from '@/lib/clock'
import { CAPABILITIES } from '@/lib/permissions'
import type { User } from '@/types'

import { oneBranch, scopeOf, visibleBranches } from '../branchScope'
import { SCAN_SAMPLES, sampleFile } from '../data/stockScan'
import { db } from '../db'
import { activeModules } from '../moduleStore'
import * as store from '../stockStore'
import { API, cursorPage, error, handle } from './utils'

// «Склад» (specs/44-stock.md). Mock contract — names invented here are listed in the PR.
const S = `${API}/stock`
type Ctx = Parameters<Parameters<typeof handle>[0]>[0]

const nameOf = (u: User) => `${u.name} ${u.lastname ?? ''}`.trim()
/** cost and sums are for the admin */
const money = (u: User) => CAPABILITIES[u.role.role].canSeeFinance
const many = (url: URL, key: string) => (url.searchParams.has(key) ? url.searchParams.get(key)!.split(',') : null)
const id = (params: Ctx['params'], key = 'id') => decodeURIComponent(String(params[key]))
const number = (r: store.Result<StockDoc>) => (r.ok ? HttpResponse.json({ id: r.value.id, number: r.value.number }) : error(r.status, r.detail))
const found = (v: object | null, what = 'Документ не знайдено') => (v ? HttpResponse.json(v) : error(404, what))

/** the branch of a new document: chosen in the form, in the header, or the only one */
function branchFor(ctx: Ctx, asked: string | null): string | null {
  if (asked) return visibleBranches(ctx.user).includes(asked) ? asked : null
  return oneBranch(ctx)
}
const NO_BRANCH = 'Виберіть філію'
const dayOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
/** a document of a branch the person does not see does not exist for them */
const sees = (ctx: Ctx, docId: string) => store.documentView(docId, visibleBranches(ctx.user), false) !== null

function filtered({ url }: Ctx, list: Balance[]): Balance[] {
  const q = (url.searchParams.get('q') ?? '').trim().toLowerCase()
  const [groups, suppliers, carriers] = ['groups', 'suppliers', 'carriers'].map((k) => many(url, k))
  return list.filter(
    (b) =>
      (!q || [b.name, b.article].some((x) => x.toLowerCase().includes(q))) &&
      (!groups || groups.includes(b.groupId)) &&
      (!suppliers || suppliers.includes(b.supplierId ?? 'none')) &&
      (!carriers || carriers.includes(b.carrier)) &&
      (url.searchParams.get('inStock') !== 'true' || b.onHand !== 0) &&
      (url.searchParams.get('reserved') !== 'true' || b.reserved > 0),
  )
}
const SORT: Record<string, (b: Balance) => string | number> = { onHand: (b) => b.onHand, reserved: (b) => b.reserved, available: (b) => b.available, value: (b) => b.value ?? 0, lastAt: (b) => b.lastAt ?? '' }

export const stockHandlers = [
  http.get(
    `${S}/balances`,
    handle((ctx) => {
      const { url, user } = ctx
      const rows = filtered(ctx, store.balances(scopeOf(ctx), money(user)))
      const by = SORT[url.searchParams.get('sort') ?? '']
      const dir = url.searchParams.get('dir') === 'asc' ? 1 : -1
      if (by) rows.sort((a, b) => (by(a) < by(b) ? -dir : by(a) > by(b) ? dir : 0))
      return HttpResponse.json({ ...cursorPage(url, rows), value: money(user) ? cents(rows.reduce((s, b) => s + (b.value ?? 0), 0)) : null })
    }),
  ),
  http.get(
    `${S}/groups`,
    handle((ctx) => {
      const out = new Map<string, StockGroup>()
      for (const b of store.balances(scopeOf(ctx), false)) {
        const g = out.get(b.groupId) ?? { id: b.groupId, name: b.groupName, count: 0, countRows: 0 }
        out.set(b.groupId, { ...g, count: g.count + 1, countRows: g.countRows + (b.carrier === 'roll' ? b.rolls.length : 1) })
      }
      return HttpResponse.json([...out.values()])
    }),
  ),

  http.get(
    `${S}/documents`,
    handle((ctx) => {
      const { url, user } = ctx
      const [types, states] = [many(url, 'types'), many(url, 'states')]
      const [from, to] = [url.searchParams.get('from'), url.searchParams.get('to')]
      const q = (url.searchParams.get('q') ?? '').trim().toLowerCase()
      const day = (iso: string) => dayOf(new Date(iso))
      const rows = store
        .documents(scopeOf(ctx), money(user))
        .filter((d) => (!types || types.includes(d.type)) && (!states || states.includes(d.state)) && (!from || day(d.at) >= from) && (!to || day(d.at) <= to) && (!q || [d.number, d.summary, d.author].some((x) => x.toLowerCase().includes(q))))
      return HttpResponse.json(cursorPage(url, rows))
    }),
  ),
  http.get(`${S}/counts/open`, handle((ctx) => HttpResponse.json({ count: store.documents(scopeOf(ctx), false).filter((d) => d.state === 'counting').length }))),
  http.get(`${S}/documents/:id`, handle((ctx) => found(store.documentView(id(ctx.params), visibleBranches(ctx.user), money(ctx.user))))),
  http.post(
    `${S}/documents/:id/cancel`,
    handle((ctx) => (sees(ctx, id(ctx.params)) ? number(store.cancelDocument(id(ctx.params), nameOf(ctx.user), ctx.user.role.role === 'admin')) : error(404, 'Документ не знайдено'))),
  ),
  http.delete(
    `${S}/documents/:id`,
    handle((ctx) => {
      if (!sees(ctx, id(ctx.params))) return error(404, 'Документ не знайдено')
      const r = store.deleteDraft(id(ctx.params))
      return r.ok ? new HttpResponse(null, { status: 204 }) : error(r.status, r.detail)
    }),
  ),

  http.get(`${S}/receipts/duplicate`, handle(({ url }) => HttpResponse.json({ number: store.duplicateOf(url.searchParams.get('supplierId'), url.searchParams.get('invoiceNo') ?? '', url.searchParams.get('except') ?? undefined) }))),
  // the pages of one document → a draft. No model here: only the examples are read (data/stockScan.ts), `sample` is not a part of the contract
  http.post(
    `${S}/receipts/scan`,
    handle(async (ctx) => {
      if (!activeModules().includes('ai.invoices')) return error(409, 'Розпізнавання документів вимкнено')
      const form = await ctx.request.formData()
      const branch = branchFor(ctx, String(form.get('branchId') ?? '') || null)
      if (!branch) return error(422, NO_BRANCH)
      const own = form.getAll('files').filter((f): f is File => f instanceof File)
      const sample = String(form.get('sample') ?? '')
      if (!own.length && !SCAN_SAMPLES[sample]) return error(422, 'Додайте файл')
      const date = dayOf(now())
      const files = own.map((f): ScanFile => ({ id: crypto.randomUUID(), name: f.name, type: f.type, url: URL.createObjectURL(f), paper: null }))
      const d = SCAN_SAMPLES[sample] ? store.draftFromScan(SCAN_SAMPLES[sample].reading, [sampleFile(sample, date), ...files], date, branch, nameOf(ctx.user)) : store.draftFromScan(null, files, date, branch, nameOf(ctx.user))
      return HttpResponse.json({ id: d.id, number: d.number })
    }),
  ),
  http.post(`${S}/receipts/:id/merge`, handle((ctx) => (sees(ctx, id(ctx.params)) ? number(store.mergeReceipt(id(ctx.params))) : error(404, 'Документ не знайдено')))),
  http.get(`${S}/receipts/:id`, handle((ctx) => found(store.receiptView(id(ctx.params), visibleBranches(ctx.user), money(ctx.user))))),
  ...(['post', 'put'] as const).map((method) =>
    http[method](
      `${S}/receipts${method === 'put' ? '/:id' : ''}`,
      handle(async (ctx) => {
        const b = (await ctx.request.json()) as ReceiptSave
        const old = method === 'put' ? id(ctx.params) : null
        if (old && !sees(ctx, old)) return error(404, 'Документ не знайдено')
        const branch = branchFor(ctx, b.branchId)
        return branch ? number(store.saveReceipt(old, b, branch, nameOf(ctx.user), money(ctx.user))) : error(422, NO_BRANCH)
      }),
    ),
  ),

  http.post(
    `${S}/writeoffs`,
    handle(async (ctx) => {
      const b = (await ctx.request.json()) as WriteoffBody
      const branch = branchFor(ctx, b.branchId)
      return branch ? number(store.writeOff(b, branch, nameOf(ctx.user))) : error(422, NO_BRANCH)
    }),
  ),

  http.post(
    `${S}/counts`,
    handle(async (ctx) => {
      const b = (await ctx.request.json()) as CountStart
      const branch = branchFor(ctx, b.branchId)
      return branch ? number(store.startCount(b, branch, nameOf(ctx.user))) : error(422, NO_BRANCH)
    }),
  ),
  http.get(`${S}/counts/:id`, handle((ctx) => found(store.countView(id(ctx.params), visibleBranches(ctx.user), money(ctx.user)), 'Переоблік не знайдено'))),
  http.put(
    `${S}/counts/:id/lines/:line`,
    handle(async (ctx) => {
      const b = (await ctx.request.json()) as { text?: string; reason?: CountReason | null }
      if (!sees(ctx, id(ctx.params))) return error(404, 'Переоблік не знайдено')
      const r = store.setFact(id(ctx.params), id(ctx.params, 'line'), b, nameOf(ctx.user))
      return r.ok ? found(store.countView(r.value.id, visibleBranches(ctx.user), money(ctx.user))) : error(r.status, r.detail)
    }),
  ),
  http.post(
    `${S}/counts/:id/post`,
    handle((ctx) => (ctx.user.role.role === 'admin' ? number(store.postCount(id(ctx.params), nameOf(ctx.user))) : error(403, 'Провести переоблік може адміністратор'))),
  ),
  http.post(`${S}/counts/:id/cancel`, handle((ctx) => (sees(ctx, id(ctx.params)) ? number(store.dropCount(id(ctx.params), nameOf(ctx.user))) : error(404, 'Переоблік не знайдено')))),

  http.get(`${S}/transfers/:id`, handle((ctx) => found(store.transferView(id(ctx.params), visibleBranches(ctx.user), visibleBranches(ctx.user), money(ctx.user))))),
  ...(['post', 'put'] as const).map((method) =>
    http[method](
      `${S}/transfers${method === 'put' ? '/:id' : ''}`,
      handle(async (ctx) => {
        const b = (await ctx.request.json()) as TransferSave
        const old = method === 'put' ? id(ctx.params) : null
        if ((old && !sees(ctx, old)) || !visibleBranches(ctx.user).includes(b.fromBranchId)) return error(404, 'Документ не знайдено')
        return number(store.saveTransfer(old, b, nameOf(ctx.user)))
      }),
    ),
  ),
  http.post(
    `${S}/transfers/:id/accept`,
    handle(async (ctx) => {
      const b = (await ctx.request.json()) as { received: Record<string, number> }
      const d = store.transferView(id(ctx.params), visibleBranches(ctx.user), visibleBranches(ctx.user), false)
      if (!d) return error(404, 'Документ не знайдено')
      return d.state === 'transit' && !d.canAccept ? error(403, 'Приймає працівник філії, куди везуть') : number(store.acceptTransfer(d.id, b.received, nameOf(ctx.user)))
    }),
  ),
  http.post(`${S}/transfers/:id/cancel`, handle((ctx) => (sees(ctx, id(ctx.params)) ? number(store.cancelTransfer(id(ctx.params), nameOf(ctx.user))) : error(404, 'Документ не знайдено')))),

  // asked when an order that is already on the press is cancelled
  http.get(
    `${S}/orders/:ref/materials`,
    handle(({ params }) => {
      const o = db.orders.find((x) => x.number === id(params, 'ref') || x.id === id(params, 'ref'))
      return o ? HttpResponse.json(store.materialsToAsk(o)) : error(404, 'Замовлення не знайдено')
    }),
  ),
]
