import { http, HttpResponse } from 'msw'

import type { Tech } from '@/features/constructor/types'
import type { ImpositionPage, ImpositionParams, PreflightPage, PrepressItem } from '@/features/prepress/types'
import type { Order, User } from '@/types'

import { rolesOf } from '@/lib/permissions'
import { findingOfFile, SHEETS } from '../data/prepress'
import { scopeOf, visibleOrder } from '../branchScope'
import { db, saveDb } from '../db'
import { approve, currentFinding, findLine, impositionReport, impositionRow, impositionRows, isOpen, type Line, onSheets, openErrors, preflightReport, preflightRow, preflightRows, preview, setCheck, setParams, setupOf } from '../prepressStore'
import { logProduction, orderItemsOf } from './orderDoc'
import { API, cursorPage, error, handle } from './utils'

// «Префлайт» and «Імпозинг» (specs/41-prepress.md). Mock contract — to be confirmed with the backend.

const nameOf = (u: User) => `${u.name} ${u.lastname ?? ''}`.trim()
const list = (url: URL, key: string) => url.searchParams.get(key)?.split(',')
const has = (values: string[] | undefined, v: string) => !values || values.includes(v)
const found = (q: string, r: PrepressItem, more = '') => !q || `${r.order} ${r.client} ${r.item} ${more}`.toLowerCase().includes(q)
/** days of the filter against a moment in local time */
function inDays(url: URL, iso: string | null) {
  const [from, to] = [url.searchParams.get('from'), url.searchParams.get('to')]
  if (!from && !to) return true
  if (!iso) return false
  const day = new Date(iso).toLocaleDateString('sv-SE')
  return (!from || day >= from) && (!to || day <= to)
}
const staff = (resolver: Parameters<typeof handle>[0]) => handle((ctx) => (rolesOf(ctx.user).some((r) => r === 'prepress' || r === 'admin') ? resolver(ctx) : error(403, 'Недостатньо прав')))
/** files and sheets are prepared where the order is made */
const madeHere = (ctx: Parameters<typeof scopeOf>[0]) => {
  const ids = scopeOf(ctx)
  return (o: Order) => ids.includes(o.production_branch_id)
}
/** a write works with a stored line of an order that is not printed yet */
const write = (resolver: (l: Line, ctx: { request: Request; user: User }) => Response | Promise<Response>) =>
  staff(async ({ params, request, user }) => {
    const id = decodeURIComponent(String(params.id))
    const l = findLine(id)
    if (!l || !visibleOrder(l.order, user)) return error(404, 'Виріб не знайдено')
    if (!isOpen(l.order)) return error(409, 'Замовлення вже друкується')
    const item = orderItemsOf(l.order.id)[l.n - 1]
    const res = await resolver({ ...l, item }, { request, user })
    saveDb()
    return res
  })

export const prepressHandlers = [
  http.get(
    `${API}/preflight`,
    staff((ctx) => {
      const { url } = ctx
      const all = preflightRows(madeHere(ctx))
      const tab = url.searchParams.get('tab')
      const q = (url.searchParams.get('q') ?? '').trim().toLowerCase()
      const [names, results] = [list(url, 'profiles'), list(url, 'results')]
      const inTab = all.filter((r) => (tab === 'errors' ? r.state === 'error' : tab === 'warnings' ? r.state === 'warn' && r.open : true))
      const rows = inTab.filter((r) => found(q, r, r.file) && has(names, r.profile) && has(results, r.state) && inDays(url, r.checkedAt))
      const profiles = [...new Set(all.map((r) => r.profile))].sort((a, b) => a.localeCompare(b, 'uk')).map((name) => ({ name, count: inTab.filter((r) => r.profile === name).length }))
      return HttpResponse.json({ ...cursorPage(url, rows), counts: { errors: openErrors(all), warnings: all.filter((r) => r.state === 'warn' && r.open).length }, profiles } satisfies PreflightPage)
    }),
  ),
  http.get(`${API}/preflight/profiles`, staff(() => HttpResponse.json([{ productId: null, name: 'Базовий профіль', tech: db.prepress.base }, ...db.cnstProducts.map((p) => ({ productId: p.id, name: p.name, tech: p.tech }))]))),
  http.put(
    `${API}/preflight/profiles/base`,
    handle(async ({ request, user }) => {
      if (user.role.role !== 'admin') return error(403, 'Недостатньо прав')
      const t = (await request.json()) as Tech
      if (!t.colorModels.length || !t.formats.length) return error(422, 'Виберіть кольори й формати')
      db.prepress.base = t
      saveDb()
      return HttpResponse.json(t)
    }),
  ),
  // the report is open to everyone who sees the order
  http.get(
    `${API}/preflight/:id`,
    handle(({ params }) => {
      const l = findLine(decodeURIComponent(String(params.id)))
      return l?.item.files.layout ? HttpResponse.json(preflightReport(l)) : error(404, 'Звіт не знайдено')
    }),
  ),
  http.post(
    `${API}/preflight/:id/check`,
    write((l, { user }) => {
      const row = setCheck(l, currentFinding(l), nameOf(user))
      logProduction(l.order.id, user, `Префлайт повторено · виріб ${l.n}`)
      return HttpResponse.json(row)
    }),
  ),
  http.post(
    `${API}/preflight/:id/approve`,
    write(async (l, { request, user }) => {
      const { reason } = (await request.json()) as { reason: string }
      if (preflightRow(l).state !== 'error') return error(409, 'У макеті немає помилок')
      if ((reason ?? '').trim().length < 5) return error(422, 'Вкажіть причину (від 5 символів)')
      approve(l, nameOf(user), reason.trim())
      logProduction(l.order.id, user, `Макет погоджено попри помилку · виріб ${l.n} · ${reason.trim()}`)
      return HttpResponse.json(preflightRow(l))
    }),
  ),
  http.post(
    `${API}/preflight/:id/file`,
    write(async (l, { request, user }) => {
      const { name } = (await request.json()) as { name: string }
      const old = l.item.files.layout
      l.item.files.layout = name
      l.item.layoutOk = true
      const row = setCheck(l, findingOfFile(name), nameOf(user))
      logProduction(l.order.id, user, `Макет замінено · виріб ${l.n} · ${old ?? '—'} → ${name}`)
      return HttpResponse.json(row)
    }),
  ),

  http.get(
    `${API}/imposition`,
    staff((ctx) => {
      const { url } = ctx
      const all = impositionRows(madeHere(ctx))
      const tab = url.searchParams.get('tab')
      const q = (url.searchParams.get('q') ?? '').trim().toLowerCase()
      const [sheets, machines, states] = [list(url, 'sheets'), list(url, 'machines'), list(url, 'states')]
      const queue = all.filter((r) => r.queued)
      const attention = queue.filter((r) => r.state !== 'ready')
      const rows = (tab === 'queue' ? queue : tab === 'attention' ? attention : all).filter((r) => found(q, r) && has(sheets, r.sheet.id) && has(machines, r.machine) && has(states, r.state) && inDays(url, r.deadline))
      return HttpResponse.json({ ...cursorPage(url, rows), counts: { queue: queue.length, attention: attention.length }, machines: [...new Set(all.map((r) => r.machine))], sheets: SHEETS } satisfies ImpositionPage)
    }),
  ),
  http.get(
    `${API}/imposition/:id`,
    handle(({ params }) => {
      const l = findLine(decodeURIComponent(String(params.id)))
      const r = l?.item.imposeOk && onSheets(l.item) ? impositionReport(l) : null
      return r ? HttpResponse.json(r) : error(404, 'Спуск ще не створено')
    }),
  ),
  http.get(
    `${API}/imposition/:id/setup`,
    staff(({ params }) => {
      const l = findLine(decodeURIComponent(String(params.id)))
      return l && onSheets(l.item) ? HttpResponse.json(setupOf(l)) : error(404, 'Виріб не знайдено')
    }),
  ),
  // the module answers what the sheet would look like; nothing is saved
  http.post(
    `${API}/imposition/:id/preview`,
    staff(async ({ params, request }) => {
      const l = findLine(decodeURIComponent(String(params.id)))
      return l ? HttpResponse.json({ layout: preview(l, (await request.json()) as ImpositionParams) }) : error(404, 'Виріб не знайдено')
    }),
  ),
  http.put(
    `${API}/imposition/:id/params`,
    write(async (l, { request, user }) => {
      const p = (await request.json()) as ImpositionParams
      if (!(p.gapMm >= 0) || !(p.overs >= 0)) return error(422, 'Відступ і запас не можуть бути відʼємними')
      if (!preview(l, p)) return error(422, 'Не вміщується на аркуш')
      setParams(l, p, nameOf(user))
      logProduction(l.order.id, user, `Змінено розкладку · виріб ${l.n}`)
      return HttpResponse.json(impositionRow(l))
    }),
  ),
  http.post(
    `${API}/imposition/:id/run`,
    write((l, { user }) => {
      if (impositionRow(l).state === 'waiting') return error(409, 'Спершу вирішіть помилку макета')
      setParams(l, setupOf(l).params, nameOf(user))
      logProduction(l.order.id, user, `Імпозинг повторено · виріб ${l.n}`)
      return HttpResponse.json(impositionRow(l))
    }),
  ),
]
