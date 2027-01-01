/**
 * Brings a configuration into the system through the same requests the forms make. It only adds what is not there yet:
 * nothing that exists is changed, so the same file may be imported again. `dry` — the check: nothing is written.
 */
import type { OwnCompany, CompaniesState } from '@/features/companies/types'
import { fetchSources } from '@/features/constructor/api'
import { importProduct } from '@/features/constructor/transfer/io'
import { type CalcFile, resolve } from '@/features/constructor/transfer/model'
import type { EquipmentDetail, EquipmentFolder } from '@/features/equipment/types'
import type { Equipment, ItemsPage, NomNode, Tier, Unit } from '@/features/nomenclature/types'
import { api, ApiError } from '@/lib/api'
import { now } from '@/lib/clock'
import type { ClientSearchResult } from '@/types/clients'

import { type Config, list, num, type Row, yes } from './format'

export type Status = 'new' | 'exists' | 'error'
export type Part = 'Компанії' | 'Обладнання' | 'Групи' | 'Номенклатура' | 'Клієнти' | 'Калькулятори'
export interface Line {
  part: Part
  name: string
  status: Status
  note: string
}

const today = () => now().toLocaleDateString('sv-SE')
const key = (s: string) => s.trim().replace(/\s+/g, ' ').toLocaleLowerCase('uk')
const digits = (s: string) => s.replace(/\D/g, '').slice(-9)
const UNITS: Record<string, Unit> = { арк: 'sheet', 'м²': 'm2', м2: 'm2', 'м.п.': 'mp', мп: 'mp', шт: 'pcs', опер: 'op' }

class Problem extends Error {}
const need = (v: string, what: string) => {
  if (!v) throw new Problem(`порожнє поле «${what}»`)
  return v
}
const value = (s: string, what: string): number | null => {
  const n = num(s)
  if (n !== null && (!Number.isFinite(n) || n < 0)) throw new Problem(`«${what}» — не число`)
  return n
}
const currency = (s: string) => {
  const c = (s || 'UAH').toUpperCase()
  if (c !== 'UAH' && c !== 'EUR' && c !== 'USD') throw new Problem(`невідома валюта «${s}»`)
  return c
}
/** 11 numbers of a row «Поріг;1;5;…» or of a cell «a|b|…» */
function eleven(values: string[], what: string): number[] {
  const out = values.map((v) => num(v) ?? NaN)
  if (out.length !== 11 || !out.every((n) => n > 0)) throw new Problem(`«${what}»: потрібно 11 чисел більше нуля`)
  return out
}
const TIER_NAMES = ['1', '5', '10', '20', '40', '50', '100', '200', '400', '500', '1000']
function markups(rows: Row[]): Tier[] {
  const of = (name: string) => {
    const r = rows.find((x) => key(x.get('Поріг')) === key(name))
    if (!r) throw new Problem(`у розділі [НАЦІНКИ] немає рядка «${name}»`)
    return eleven(TIER_NAMES.map((t) => r.get(t)), name)
  }
  const mult = of('Множник')
  const round = of('Заокруглення')
  return mult.map((m, i) => ({ mult: m, round: round[i] }))
}

async function allItems(): Promise<Map<string, number>> {
  const out = new Map<string, number>()
  let cursor: string | null = '0'
  while (cursor !== null) {
    const page: ItemsPage = await api.get<ItemsPage>('/nomenclature/items', { limit: 100, cursor })
    for (const i of page.items) out.set(key(i.name), i.id)
    cursor = page.next_cursor
  }
  return out
}

export async function run(config: Config, calculators: CalcFile[], { dry, onProgress }: { dry: boolean; onProgress?: (done: number) => void }): Promise<Line[]> {
  const out: Line[] = []
  /** `make` returns nothing when the row is already here */
  const row = async (part: Part, name: string, make: () => Promise<{ status: Status; note?: string }>) => {
    try {
      const r = await make()
      out.push({ part, name, status: r.status, note: r.note ?? '' })
    } catch (e) {
      const note = e instanceof Problem ? e.message : e instanceof ApiError ? e.detail : 'помилка'
      out.push({ part, name, status: 'error', note })
    }
    onProgress?.(out.length)
  }
  const added = (note = '') => ({ status: 'new' as const, note })
  const there = { status: 'exists' as const }

  // ---- own companies
  if (config['КОМПАНІЇ'].length) {
    const { companies } = await api.get<CompaniesState>('/own-companies')
    const have = companies.map((c) => ({ name: key(c.name), code: c.code }))
    let first = !companies.length
    for (const r of config['КОМПАНІЇ']) {
      const name = r.get('Назва')
      await row('Компанії', name, async () => {
        const code = r.get('Код')
        need(name, 'Назва')
        if (have.some((c) => c.name === key(name) || (code && c.code === code))) return there
        const form = key(r.get('Форма')) === 'тов' ? 'tov' : 'fop'
        const vat = yes(r.get('ПДВ'))
        const group = r.get('Група ЄП')
        const body: OwnCompany = {
          id: 'new', form, name, code, vatCode: '', address: r.get('Адреса'), director: '',
          tax: group === '2' ? 'single2' : group === '3' ? 'single3' : 'general', vat,
          retail: form === 'fop', otherIncome: { year: now().getFullYear(), amount: 0 }, isDefault: first, accounts: [],
        }
        if (!dry) await api.put('/own-companies/new', body)
        first = false
        have.push({ name: key(name), code })
        return added(code ? '' : 'без коду')
      })
    }
  }

  // ---- machines
  /** by the name and the short name; option name → id */
  const machines = new Map<string, { id: string; options: Map<string, string> }>()
  const here = await api.get<Equipment[]>('/equipment')
  for (const m of here) {
    const v = { id: m.id, options: new Map(m.modes.map((o) => [key(o.name), o.id])) }
    for (const n of [m.name, m.name.split(' · ')[0], m.short]) if (n && !machines.has(key(n))) machines.set(key(n), v)
  }
  if (config['ОБЛАДНАННЯ'].length) {
    const folders = await api.get<EquipmentFolder[]>('/equipment/folders')
    for (const r of config['ОБЛАДНАННЯ']) {
      const name = r.get('Назва')
      await row('Обладнання', name, async () => {
        need(name, 'Назва')
        const short = (r.get('Коротка назва') || name).slice(0, 10)
        if (machines.has(key(name)) || machines.has(key(short))) return there
        const carrier = key(r.get('Носій')) === 'рулон' ? 'roll' : 'sheet'
        const size = (c: string) => value(r.get(c), c)
        const margin = size('Поле мм') ?? 0
        let free = 0
        const options = config['ОПЦІЇ']
          .filter((o) => key(o.get('Обладнання')) === key(name))
          .map((o) => {
            const cost = value(o.get('Собівартість'), 'Собівартість')
            if (cost === null) free++
            const required = yes(o.get('Обовʼязкова'))
            const own = (c: string, fallback: number[]) => (o.get(c) ? eleven(list(o.get(c)), c) : fallback)
            const base = markups(config['НАЦІНКИ'])
            return {
              id: '', name: need(o.get('Опція'), 'Опція'), required, toggleable: !required, maxLengthMm: null,
              cost: cost ?? 0, currency: currency(o.get('Валюта')), sides: value(o.get('Сторони'), 'Сторони'),
              multipliers: own('Множники', base.map((t) => t.mult)), rounding: own('Заокруглення', base.map((t) => t.round)),
            }
          })
        const body = {
          name, shortName: short, description: '', branchId: '', folderId: null as string | null, imageId: null,
          icon: 'printer', carrier,
          minW: size('Мін ширина мм'), minH: size('Мін висота мм'),
          maxW: size('Макс ширина мм'), maxH: size('Макс висота мм'),
          rollMinW: carrier === 'roll' ? size('Мін ширина мм') : null, rollMaxW: carrier === 'roll' ? size('Макс ширина мм') : null,
          margins: { top: margin, bottom: margin, left: margin, right: margin },
          // «487=1|660=2»: clicks of one side of a long sheet
          lengthUnits: list(r.get('Кліки за довжиною')).map((x) => {
            const [maxLengthMm, units] = x.split('=').map(Number)
            if (!(maxLengthMm > 0 && units > 0)) throw new Problem('«Кліки за довжиною» записано неправильно')
            return { maxLengthMm, units }
          }),
          unit: r.get('Одиниця'), amortCost: value(r.get('Вартість машини'), 'Вартість машини'), amortCurrency: currency(r.get('Валюта') || 'EUR'),
          amortUnits: value(r.get('Ресурс одиниць'), 'Ресурс одиниць'), options, trainingMaterials: [],
        }
        let made = { id: `new:${name}`, options: new Map(options.map((o) => [key(o.name), o.name])) }
        if (!dry) {
          const folder = r.get('Папка')
          if (folder) {
            let f = folders.find((x) => !x.parentId && key(x.name) === key(folder))
            if (!f) folders.push((f = await api.post<EquipmentFolder>('/equipment/folders', { name: folder, parentId: null })))
            body.folderId = f.id
          }
          const m = await api.post<EquipmentDetail>('/equipment/items', body)
          made = { id: m.id, options: new Map(m.options.map((o) => [key(o.name), o.id])) }
        }
        machines.set(key(name), made)
        machines.set(key(short), made)
        return added(free ? `без собівартості: ${free}` : '')
      })
    }
  }

  // ---- folders and groups
  const tree = await api.get<NomNode[]>('/nomenclature/tree')
  const groups = new Map(tree.filter((n) => n.kind === 'group').map((n) => [key(n.name), n.id]))
  const folder = async (path: string): Promise<string | null> => {
    let parent: string | null = null
    for (const name of path.split('/').map((x) => x.trim()).filter(Boolean)) {
      let node = tree.find((n) => n.kind === 'folder' && n.parentId === parent && key(n.name) === key(name))
      if (!node) {
        node = dry ? { id: `new:${parent}/${name}`, parentId: parent, kind: 'folder', name, description: '', order: 0 } : await api.post<NomNode>('/nomenclature/nodes', { kind: 'folder', name, parentId: parent })
        tree.push(node)
      }
      parent = node.id
    }
    return parent
  }
  for (const r of config['ГРУПИ']) {
    const name = r.get('Група')
    await row('Групи', name, async () => {
      need(name, 'Група')
      if (groups.has(key(name))) return there
      const unit = UNITS[key(r.get('Одиниця'))]
      if (!unit) throw new Problem(`невідома одиниця «${r.get('Одиниця')}»`)
      const lost: string[] = []
      /** «Машина=Опція|Опція / Машина=Опція» */
      const bind = (column: string) =>
        r
          .get(column)
          .split(' / ')
          .filter((x) => x.trim())
          .flatMap((part) => {
            const [machine, modes = ''] = part.split('=')
            const m = machines.get(key(machine))
            if (!m) {
              lost.push(machine.trim())
              return []
            }
            const ids = list(modes).flatMap((o) => {
              const id = m.options.get(key(o))
              if (!id) lost.push(`${machine.trim()}: ${o}`)
              return id ? [id] : []
            })
            return [{ equipmentId: m.id, modes: ids }]
          })
      const finishing = { print: bind('Друк'), cut: bind('Порізка'), coatings: [] }
      const roll = r.get('Рулон')
        ? (([loadMm, layoutMarginMm, sideMarginMm, rollWasteMm]) => ({ loadMm, layoutMarginMm, sideMarginMm, rollWasteMm }))(list(r.get('Рулон')).map((x) => value(x, 'Рулон') ?? 0))
        : null
      const tiers = markups(config['НАЦІНКИ'])
      const parent = await folder(need(r.get('Папка'), 'Папка'))
      let id = `new:${name}`
      if (!dry) {
        id = (await api.post<NomNode>('/nomenclature/nodes', { kind: 'group', name, parentId: parent, unit: unit === 'op' ? 'pcs' : unit })).id
        // «Колір:Біла=#ffffff|Чорна=#000000»
        const [attribute, colours = ''] = r.get('Кольори').split(':')
        const swatches = colours ? { [attribute]: Object.fromEntries(list(colours).map((c) => [c.split('=')[0], (c.split('=')[1] ?? '').split(',')])) } : {}
        await api.put(`/nomenclature/groups/${id}`, {
          name, folderId: parent, description: '', unit, tiers, priceFrom: today(), finishing, roll, dryHours: 0, options: [],
          attributes: list(r.get('Характеристики')), swatches, sides: null, service: yes(r.get('Без складу')), applyToItems: false, keepIndividual: true,
        })
      }
      groups.set(key(name), id)
      return added(lost.length ? `не привʼязано: ${lost.join(', ')}` : '')
    })
  }

  // ---- positions
  if (config['НОМЕНКЛАТУРА'].length) {
    const items = await allItems()
    for (const r of config['НОМЕНКЛАТУРА']) {
      const name = r.get('Найменування')
      await row('Номенклатура', name, async () => {
        need(name, 'Найменування')
        if (items.has(key(name))) return there
        const groupId = groups.get(key(r.get('Група')))
        if (!groupId) throw new Problem(`немає групи «${r.get('Група')}»`)
        const carrier = key(r.get('Носій')) === 'рулон' ? 'roll' : 'sheet'
        const cost = value(r.get('Собівартість'), 'Собівартість')
        const stock = value(r.get('Залишок'), 'Залишок') ?? 0
        const w = value(r.get('Ширина мм'), 'Ширина мм') ?? 0
        const h = value(r.get('Висота мм'), 'Висота мм') ?? 0
        const lengthM = value(r.get('Довжина рулону м'), 'Довжина рулону м') ?? 0
        const cup = list(r.get('Чашка'))
        const customer = yes(r.get('Матеріал замовника'))
        if (!dry) {
          await api.post('/nomenclature/items', {
            article: r.get('Артикул'), name, shortName: r.get('Коротка назва') || name, groupId, supplierId: null, carrier,
            cost: { value: cost ?? 0, currency: currency(r.get('Валюта')) }, tiers: null, finishing: null,
            sizes: carrier === 'sheet' ? [{ id: 's0', w, h, stock }] : [],
            rollWidths: carrier === 'roll' ? [{ id: `w${w}`, width: w, lengthM, restMp: stock }] : [],
            roll: null, dryHours: null, underOrder: false, thickness: value(r.get('Товщина мм'), 'Товщина мм'),
            attributes: Object.fromEntries(list(r.get('Характеристики')).map((a) => a.split('='))),
            cup: cup.length ? { heightMm: Number(cup[0]), diameterMm: Number(cup[1]), printWidthMm: Number(cup[2]), printHeightMm: Number(cup[3]), colorHandle: yes(cup[4] ?? '') } : null,
            customerOwned: customer,
          })
        }
        items.set(key(name), 0)
        return added(cost === null && !customer ? 'без собівартості' : '')
      })
    }
  }

  // ---- clients
  const companiesMade = new Map<string, string>()
  const contactsMade = new Set<string>()
  for (const r of config['КЛІЄНТИ']) {
    const name = r.get('Контакт')
    await row('Клієнти', name, async () => {
      need(name, 'Контакт')
      const phone = need(r.get('Телефон'), 'Телефон')
      const found = await api.get<ClientSearchResult>('/clients/search', { q: name })
      if (contactsMade.has(key(name)) || found.contacts.some((c) => key(c.name) === key(name))) return there
      const byPhone = await api.get<ClientSearchResult>('/clients/search', { q: phone })
      if (byPhone.contacts.some((c) => digits(c.phone ?? '') === digits(phone))) return { status: 'exists', note: 'є клієнт з цим телефоном' }
      const company = r.get('Компанія')
      let linkCompanyId = companiesMade.get(key(company))
      if (company && !linkCompanyId) linkCompanyId = (await api.get<ClientSearchResult>('/clients/search', { q: company })).companies.find((c) => key(c.name) === key(company))?.id
      if (!dry) {
        const email = r.get('Email')
        const made = await api.post<{ contactId: string | null; companyId: string | null }>('/clients', {
          contact: { name, points: [{ kind: 'phone', value: phone }, ...(email ? [{ kind: 'email', value: email }] : [])], addresses: [] },
          company: company && !linkCompanyId ? { name: company, code: r.get('ЄДРПОУ') || null, iban: r.get('IBAN') || null, addresses: [] } : null,
          linkCompanyId: linkCompanyId ?? null,
        })
        if (company && made.companyId) companiesMade.set(key(company), made.companyId)
      }
      contactsMade.add(key(name))
      return added()
    })
  }

  // ---- calculators, after everything they point at
  for (const file of calculators) {
    const name = file.product.name
    await row('Калькулятори', name, async () => {
      const page = await api.get<{ items: { name: string }[] }>('/products', { q: name })
      if (page.items.some((p) => key(p.name) === key(name))) return there
      if (dry) return added('чернетка')
      const { product, lost } = resolve(file, await fetchSources())
      await importProduct(file, product)
      return added(lost ? `чернетка, не підставлено: ${lost}` : 'чернетка')
    })
  }
  return out
}
