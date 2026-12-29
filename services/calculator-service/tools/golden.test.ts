/**
 * Writes the reference answers of the admin-v2 calculator into tests/golden/*.json; the Python port must repeat them.
 * Run it after a deliberate change of the formulas in admin-v2:
 *   cd services/admin-v2 && npx vitest run --root .. calculator-service/tools/golden.test.ts --config admin-v2/vite.config.ts
 * FULL=1 writes every case and random combinations of them (about 20 MB): for a check by hand, not for the repository.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { amortPerUnit, optionPrices, sheetUnits } from '@/features/equipment/pricing'
import { newInsert, setBinding } from '@/features/constructor/model/change'
import { defaultPart, defaultValues, newWork, runProduct } from '@/features/constructor/model/inputs'
import { getParam } from '@/features/constructor/model/params'
import { respond } from '@/features/constructor/model/plan'
import { productChanges } from '@/features/constructor/model/history'
import { checkExample, validateProduct } from '@/features/constructor/model/validate'
import { availableCoatings, availableOptions, enabledItems, indexSources, machineOptions, type SourceIndex, variantItems } from '@/features/constructor/model/sources'
import type { CalcValues, Param, Product } from '@/features/constructor/types'
import { tierPrices } from '@/features/nomenclature/pricing'
import { rollLayout } from '@/features/nomenclature/rollLayout'
import { CalcError, plain, runCode } from '@/lib/calculation'
import { seedConstructorProducts } from '@/mocks/data/products'
import { beforeAll, expect, it, vi } from 'vitest'

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined, clear: () => undefined, key: () => null, length: 0 })

const FULL = Boolean(process.env.FULL)
const OUT = join(__dirname, '../tests/golden')
const ORDER = join(__dirname, '../../order-service')
// Infinity and NaN are not JSON
const json = (x: unknown, space?: number) => JSON.stringify(x, (_, v) => (typeof v === 'number' && !Number.isFinite(v) ? String(v) : v), space)
const save = (name: string, x: unknown) => writeFileSync(join(OUT, name), `${json(x)}\n`)
const saveLines = (name: string, xs: unknown[]) => writeFileSync(join(OUT, name), `[\n${xs.map((x) => json(x)).join(',\n')}\n]\n`)

let ix: SourceIndex
beforeAll(async () => {
  mkdirSync(OUT, { recursive: true })
  ix = (await import('@/mocks/products')).sourceIndex()
})

/** the defaults and every single choice that moves the price, one at a time */
function variants(p: Product): Record<string, CalcValues> {
  const d = defaultValues(p, ix)
  const out: Record<string, CalcValues> = { defaults: {} }
  const add = (name: string, v: CalcValues) => void (out[name] = v)
  for (const q of [1, 4, 7, 40, 99, 100, 333, 1000, 5000]) if (getParam(p, 'quantity') && !getParam(p, 'shirt')) add(`quantity ${q}`, { quantity: q })
  for (const s of [1, 3, 50]) if (getParam(p, 'sets')) add(`sets ${s}`, { sets: s })
  add('quantity 0', { quantity: 0, sets: 0 })

  const size = getParam(p, 'size')
  size?.presets.forEach((x, i) => add(`preset ${i}`, { size: { preset: i, width: x.width, height: x.height, diameter: x.diameter, radius: x.radius } }))
  if (size)
    for (const [w, h, dia, r] of [[70, 50, 0, 0], [33.5, 87.3, 0, 4.5], [420, 594, 0, 0], [90, 50, 0, 40], [0, 0, 37, 0], [310, 440, 0, 0], [5000, 5000, 0, 0]]) add(`size ${w}x${h}x${dia}x${r}`, { size: { preset: null, width: w, height: h, diameter: dia, radius: r } })

  const mat = getParam(p, 'material')
  const items = mat ? enabledItems(ix, mat.groups) : []
  for (const m of items) add(`material ${m.id}`, { materialId: m.id })
  const item = items.find((i) => i.id === d.materialId)
  const print = getParam(p, 'print')
  const shirt = getParam(p, 'shirt')
  const printed = item ?? (shirt ? variantItems(ix, shirt)[0] : undefined)
  if (print && printed) for (const o of machineOptions(ix, 'print', printed, print)) add(`print ${o.key} ${o.machine.id}`, { printKey: o.key, machineId: o.machine.id })
  const cut = getParam(p, 'cut')
  if (cut && item) for (const o of availableOptions(ix, 'cut', item, cut)) for (const quantity of [10, 700]) add(`cut ${o.key} ${quantity}`, { cutKey: o.key, quantity })
  if (cut) add('no cut', { cutKey: null })
  const coating = getParam(p, 'coating')
  if (coating) {
    const list = availableCoatings(ix, item, coating)
    for (const c of list) add(`coating ${c.id}`, { coatingFrontId: c.id, coatingBackId: c.id })
    for (const c of list) for (const b of list) if (b !== c && b.groupId === c.groupId) add(`coating ${c.id}/${b.id}`, { coatingFrontId: c.id, coatingBackId: b.id })
  }
  if (mat) for (const [w, h] of [[297, 420], [330, 487], [700, 1000], [0, 0]]) add(`sheet ${w}x${h}`, { sheet: { widthMm: w, heightMm: h } })
  for (const kind of ['post', 'custom'] as const)
    for (const g of getParam(p, kind)?.groups ?? [])
      for (const i of enabledItems(ix, [g])) {
        const one = newWork(ix, g, i.id)
        add(`${kind} ${i.id}`, { [kind]: [one] })
        add(`${kind} ${i.id} twice`, { [kind]: [{ ...one, count: 3 }, newWork(ix, g, i.id, [one])] })
      }

  const binding = getParam(p, 'binding')
  for (const b of binding?.items ?? []) {
    const v = setBinding(p, d, b.itemId)
    add(`binding ${b.itemId}`, { bindingId: b.itemId, parts: v.parts, inserts: v.inserts })
    add(`binding ${b.itemId} raw`, { bindingId: b.itemId })
  }
  const insert = getParam(p, 'insert')
  if (insert) {
    const one = newInsert(p, d, defaultPart(insert, ix))
    add('insert', { inserts: [one] })
    add('two inserts', { inserts: [one, { ...one, pages: 8, sheet: { widthMm: 297, heightMm: 420 } }] })
  }
  for (const k of ['cover', 'block'] as const) {
    const pp = getParam(p, k)
    const pv = d.parts?.[k]
    if (!pp || !pv) continue
    for (const m of enabledItems(ix, pp.material.groups)) add(`${k} ${m.id}`, { parts: { ...d.parts, [k]: { ...pv, materialId: m.id } } })
    add(`${k} pages`, { parts: { ...d.parts, [k]: { ...pv, pages: 47 } } })
    add(`${k} off`, { parts: { ...d.parts, [k]: { ...pv, enabled: false } } })
    add(`${k} sheet`, { parts: { ...d.parts, [k]: { ...pv, sheet: { widthMm: 330, heightMm: 487 } } } })
  }

  if (shirt && d.shirt) {
    const all = variantItems(ix, shirt)
    const cells = (n: number[]) => Object.fromEntries(n.map((q, i) => [String(all[i * 3 % all.length].id), q]))
    for (const n of [[1], [5, 10], [50], [3, 0, 7, 12], []]) add(`shirts ${n.join('+')}`, { shirt: { ...d.shirt, cells: cells(n) } })
    for (const o of print ? machineOptions(ix, 'print', all[0], print) : [])
      for (const places of [[], [[210, 297]], [[210, 297], [80, 80]], [[320, 320]], [[0, 50]]])
        add(`places ${o.key} ${JSON.stringify(places)}`, { printKey: o.key, machineId: o.machine.id, shirt: { ...d.shirt, cells: cells([5, 10]) }, places: places.map(([width, height], i) => ({ key: i ? 'back' as const : 'front' as const, width, height })) })
    add('two prints on one side', { places: [{ key: 'front', width: 100, height: 100 }, { key: 'front', part: 2, width: 900, height: 900 }] })
  }
  const cup = getParam(p, 'cup')
  if (cup) for (const i of enabledItems(ix, cup.groups)) add(`cup ${i.id}`, { cup: { groupId: i.groupId, itemId: i.id } })
  const stretch = getParam(p, 'stretch')
  if (stretch) {
    add('no stretch', { stretch: false, quantity: 5 })
    for (const f of stretch.frames) add(`frame ${f.itemId}`, { stretch: true, frameId: f.itemId })
    for (const f of getParam(p, 'fixing')?.items ?? []) add(`fixing ${f.itemId}`, { stretch: true, fixingId: f.itemId, quantity: 12 })
  }
  if (FULL) {
    // several choices at once; the generator of pseudo-random numbers gives the same ones every time
    let seed = p.id.length
    const random = (n: number) => (seed = (seed * 48271 + 11) % 2147483647) % n
    const all = Object.values(out)
    for (let i = 0; i < 150; i++) add(`mix ${i}`, Object.assign({}, ...Array.from({ length: 2 + random(4) }, () => all[random(all.length)])))
  }
  return out
}

it('products', () => {
  const products = seedConstructorProducts(new Date('2026-12-29T00:00:00Z'))
  const calcOnly = (p: Product) => ({ id: p.id, name: p.name, templateKey: p.templateKey, params: p.params, tech: p.tech, calculation: { code: p.calculation.code, extras: p.calculation.extras } })
  const sent = products.map(calcOnly)
  // the same products with other settings of «Тех. вимоги», and with broken code
  const more = products.flatMap((p) => [
    { ...calcOnly(p), id: `${p.id}/fixed`, tech: { ...p.tech, rotate: false, bleedMm: 3, gapMm: 0, makeready: 5 } },
    { ...calcOnly(p), id: `${p.id}/no-params`, params: p.params.filter((x) => !['quantity', 'print'].includes(x.type)) },
  ])
  save('sources.json', ix.src)
  saveLines('products.json', [...sent, ...more])
  const cases = [...sent, ...more].flatMap((p) => Object.entries(variants(p as Product)).filter(([k], i) => FULL || k === 'defaults' || i % (p.id.includes('/') ? 25 : 5) === 0).map(([name, values]) => ({ product: p.id, name, values, expected: respond(p as Product, values, ix, 'admin', () => 0) })))
  for (const c of cases) delete (c.expected as { minutes?: number }).minutes
  saveLines('cases.json', cases)
  console.log(products.length, 'products,', cases.length, 'cases,', cases.filter((c) => c.expected.total !== null).length, 'with a price')
  expect(cases.length).toBeGreaterThan(200)
})

/** every number, switch and list of the settings is changed once; ids stay */
const flip = (x: unknown, key = ''): unknown => {
  if (/id$|ids$|^key$|^type$|^name$|preset$/i.test(key)) return x
  if (typeof x === 'number') return x + 1
  if (typeof x === 'boolean') return !x
  if (Array.isArray(x)) return x.map((v) => flip(v))
  return x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, flip(v, k)])) : x
}
/** products with mistakes of every kind */
function broken(p: Product): Record<string, Product> {
  const out: Record<string, Product> = { same: p }
  const put = (name: string, edit: (x: Product) => void) => {
    const x = structuredClone(p)
    edit(x)
    out[name] = x
  }
  const all = (x: unknown, key: string, v: (was: never) => unknown): void => {
    if (Array.isArray(x)) x.forEach((y) => all(y, key, v))
    else if (x && typeof x === 'object') for (const [k, y] of Object.entries(x)) k === key ? ((x as Record<string, unknown>)[k] = v(y as never)) : all(y, key, v)
  }
  put('flipped', (x) => ((x.params = flip(x.params) as Param[]), (x.tech = flip(x.tech) as Product['tech'])))
  put('empty', (x) => {
    x.name = ' '
    x.categoryId = null
    for (const key of ['groups', 'items', 'frames', 'presets']) all(x.params, key, () => [])
    Object.assign(x.tech, { bleedMm: -1, safeMm: -1, minDpi: 0, tacMax: 0, colorModels: [], formats: [], rules: [{ id: 'r', optionKey: 'cut:Kiss-cut: x', requirement: 'dpi', value: ' ', level: 'error' }] })
  })
  put('defaults', (x) => {
    all(x.params, 'defaultItemId', () => 999999)
    all(x.params, 'defaultFrameId', () => 999999)
    all(x.params, 'defaultOptionKey', () => 'Немає')
    all(x.params, 'step', () => 0)
    all(x.params, 'multiple', () => 0)
    all(x.params, 'wrapMm', () => -1)
    all(x.params, 'seamGapMm', () => -1)
    all(x.params, 'askCount', () => true)
    all(x.params, 'defaultCount', () => 50)
    all(x.params, 'allowCustom', () => false)
    all(x.params, 'maxPages', () => 1)
  })
  put('ranges', (x) => {
    all(x.params, 'min', () => 5000)
    all(x.params, 'default', (v) => (typeof v === 'number' ? v + 0.5 : v))
    all(x.params, 'defaultCount', () => 0)
    all(x.params, 'askCount', () => true)
  })
  put('off', (x) => {
    all(x.params, 'enabled', () => false)
    all(x.params, 'disabledOptionKeys', () => [...new Set(ix.src.machines.flatMap((m) => m.options.map((o) => o.name)))])
    all(x.params, 'required', () => true)
  })
  put('code', (x) => {
    x.calculation.code = `${x.calculation.code}\nresult.bad = nothing;`
    x.calculation.extras = [{ name: 'мʼяч', itemId: null }, { name: 'result', itemId: 999999 }, { name: 'own', itemId: 1843 }, { name: 'own', itemId: 1839 }]
  })
  put('examples', (x) => {
    const d = defaultValues(p, ix)
    const total = runProduct(p, d, ix)
    const prices = Object.fromEntries(total.rows.filter((r) => r.priced).map((r) => [r.field, r.price! * 2]))
    const stored = total.rows.reduce((a, r) => (r.priced ? a + Math.round(r.qty! * r.price! * 2 * 100) / 100 : a), 0)
    x.calculation.examples = [
      { id: 'a', label: 'без ціни', values: {}, expected: null, prices: {} },
      { id: 'b', label: 'збіглось', values: d, expected: total.total, prices: {} },
      { id: 'c', label: 'ціни', values: d, expected: Math.round(stored * 100) / 100, prices },
      { id: 'd', label: 'не те', values: d, expected: 12345.6, prices },
    ]
    x.calculation.extras = [...x.calculation.extras, { name: 'notUsed', itemId: 1843 }]
  })
  put('reversed', (x) => {
    x.params.reverse().pop()
    all(x.params, 'excludedItemIds', () => ix.src.items.filter((_, i) => i % 3 === 0).map((i) => i.id))
    all(x.params, 'order', (v) => [...(v as unknown[])].reverse())
    all(x.params, 'coating', () => null)
    x.calculation.code = x.calculation.code.split('\n').filter((l) => !/^\s*\/\//.test(l)).concat('// кінець').join('\n')
    Object.assign(x, { description: 'Опис', icon: 'mail', imageId: 'x', categoryId: null, status: 'disabled' })
  })
  return out
}

it('check, preview and history of a product', () => {
  // materials without a price, on the way to an empty shelf, a machine in repair
  const src = structuredClone(ix.src)
  src.items.forEach((x, i) => {
    if (i % 7 === 0) x.prices = x.prices.map(() => 0)
    if (i % 5 === 0) x.stock = x.reserve
  })
  src.machines.forEach((m, i) => {
    if (i % 2) m.status = 'repair'
    m.options.forEach((o, k) => k % 4 === 3 && (o.prices = o.prices.map(() => 0)))
  })
  const poor = indexSources(src)
  save('sources-poor.json', src)
  const seeds = seedConstructorProducts(new Date('2026-12-29T00:00:00Z'))
  const one = seeds.filter((p, i) => FULL || seeds.findIndex((x) => x.templateKey === p.templateKey) === i || p.name === 'Стікерпаки')
  const products: unknown[] = []
  const changes: { was: unknown; cases: unknown[] }[] = []
  for (const p of one) {
    const group = { was: strip(p), cases: [] as unknown[] }
    changes.push(group)
    for (const [name, x] of Object.entries(broken(p))) {
      const d = defaultValues(x, ix)
      const o = runProduct(x, d, ix)
      products.push({
        name: `${p.name}: ${name}`,
        product: x,
        good: validateProduct(x, ix),
        poor: validateProduct(x, poor),
        preview: { result: o.error ? null : o.result, lines: o.lines, rows: o.rows, total: o.total, perItem: o.perItem, errors: o.error ? [o.error] : [], examples: o.error ? [] : x.calculation.examples.map((e) => checkExample(x, e, ix)), units: o.units },
      })
      if (name !== 'same') group.cases.push({ name, now: strip(x), changes: productChanges(p, x, ix, (id) => id ?? '') })
    }
  }
  saveLines('check.json', products)
  // order-service writes the history; it knows only the names
  const names = {
    groups: ix.src.groups.map((g) => ({ id: g.id, name: g.name, options: g.options })),
    items: ix.src.items.map((i) => ({ id: i.id, name: i.name })),
    machines: ix.src.machines.map((m) => ({ id: m.id, name: m.name })),
  }
  writeFileSync(join(ORDER, 'tests/data/product_changes.json'), `${json({ names, products: changes })}\n`)
  console.log(products.length, 'checks,', products.filter((x) => !(x as { good: { errors: unknown[] } }).good.errors.length).length, 'without errors')
})
/** the look of the calculator is long and only «changed» is written about it */
const strip = (p: Product) => ({ ...p, view: {} })

const HEAD = 'const result = { x: 0 };\n'
/** code that runs or fails: the language of the calculators */
const SNIPPETS: string[] = [
  // numbers as in JavaScript
  ...['7 / 2', '1 / 0', '-1 / 0', '0 / 0', '-7 % 3', '7 % -3', '5 % 0', '2 ** 10', '2 ** -1', '(-8) ** 0.5', '0 ** -1', '10 ** 400', '0.1 + 0.2', '1e21 + 1', '1.5e3', '0xff', '1_000', '.5', '5.',
    'Math.round(2.5)', 'Math.round(-2.5)', 'Math.round(0.49999999999999994)', 'Math.ceil(-0.5)', 'Math.floor(-1.5)', 'Math.max()', 'Math.max(1, 5, 3)', 'Math.min(4, 2)', 'Math.max(1, 0 / 0)', 'Math.abs(-3)', 'Math.PI', 'Math.ceil(1 / 0)',
    'true + 1', '-true', '!0', '!""', '![]', '1 === true', '1 == 1', '"a" === "a"', 'null == undefined', 'null === null', '[] === []', '1 < 2', '"a" < "b"', '"b" <= "a"', 'null || 3', '0 && 3', '0 || null || 4', '0 ?? 5', 'null ?? 5', 'undefined ?? 6', '1 ? 2 : 3',
    '"n" + 5', '"n" + 5.0', '"n" + 0.1', '"n" + 1e21', '"n" + 0.00001', '"n" + 1e-7', '"n" + (0.1 + 0.2)', '"n" + null', '"n" + undefined', '"n" + true', '"n" + [1, [2, 3]]', '"n" + material', '"n" + (1 / 0)', '"n" + (0 / 0)', '`a${1 + 1}b${`c${3}`}`', '`\\n\\u0041`', '"\\x41\\t\'"',
    '[3, 1, 2].length', '"abc".length', '[1, 2][1]', '[1, 2][5]', '[1, 2]["0"]', '[1, 2].foo', '"a".foo', '[1, 2].map', '[1, 2, 3].reduce((a, b) => a + b)', '[].reduce((a, b) => a + b)', '[1, 2, 3].filter((v, i) => i > 0)', '[1, 2].map((v, i) => v * i)', '[1, 2].forEach((v) => v)', '[1].map(5)', '[1, 2].push(3)',
    '({ a: 1, "b": 2, 3: 4, ["c" + 1]: 5 })', '({ 2: 1, 1: 2, b: 3, a: 4 })', '({ width, height })', '({ a: { b: 1 } }).a.b', 'material.width', 'material.widht', 'material["he" + "ight"]', 'material[null]', 'material[1]', 'quantity.foo', 'null.foo', 'width()', 'material.width()', '(function (a) { return a * 2; })(4)', '(function f(n) { return n <= 1 ? 1 : n * f(n - 1); })(5)', '((a, b) => a - b)(5, 3)', '((a) => { if (a) { return 1; } })(0)', '(() => ({ a: 1 }))()',
    '2 + 3 * 4 - 1', '(2 + 3) * 4', '2 ** 3 ** 2', '10 - 3 - 2', '-(2 ** 2)', '1 < 2 === true', '!(1 > 2) && 5', '"a" * 2', 'material * 2', 'twice("a")', 'Math.ceil("1")', 'Math.sin(1)', 'width > height ? "w" : "h"', 'a', 'widht', 'result.y', 'window', 'typeof width', 'void 0', '~1', '1 | 2', '1 << 2', '"a" in material', 'material?.width', '/a/', '10n', 'this', 'new Foo()', '(1, 2)', '[1, , 2]', '[...[1]]', 'Math.max(...[1, 2])', '-2 ** 2', '1 2', '(1', '"abc', '`abc', '@', '1 +', 'delete material.width',
  ].map((e) => `${HEAD}result.x = ${e};`),
  // statements
  'const result = {};\nlet i = 0;\nresult.a = i++;\nresult.b = ++i;\nresult.c = i--;\nresult.d = i;',
  'const result = { a: 1 };\nresult.a += 2;\nresult.a *= 5;\nresult.a -= 1;\nresult.a /= 4;\nresult.a %= 2;',
  'const result = { a: [1, 2] };\nresult.a[1] = 5;\nresult.a[2] = 6;\nresult.a[0] += 1;',
  'const result = { a: [1, 2] };\nresult.a[5] = 5;',
  'const result = { a: [1, 2] };\nresult.a.b = 5;',
  'const result = { a: 0 }\nlet b = 1\nlet c = b\n+ 2\nresult.a = c\nif (b) result.a++\nelse result.a = 9',
  'const result = { a: 0 };\nfunction f() {\n  return\n  5;\n}\nresult.a = f() ?? 7;',
  'const result = { a: 0 };\nresult.a = f(2);\nfunction f(x) { return g(x) + 1; }\nfunction g(x) { return x * 10; }',
  'const result = { a: 0 };\nfor (let i = 0, j = 10; i < j; i++, j--) { result.a = i; }',
  'const result = { a: 0 };\nfor (let i = 0; i < 5; i++) { if (i > 2) { result.a += i; } else if (i === 1) { result.a -= 1; } else { result.a += 100; } }',
  'const result = { a: 0 };\nlet v;\nfor (v of [1, 2, 3]) result.a += v;',
  'const result = { a: 0 };\nfor (const v of 5) {}',
  'const result = { a: 0 };\nconst b = 1;\nconst b = 2;',
  'const result = { a: 0 };\nlet b = 1;\n{ let b = 2; result.a = b; }\nresult.b = b;',
  'const result = { a: 0 };\nconst c = [];\nfor (let i = 0; i < 3; i++) { c.push(() => i); }\nresult.a = c.map((f) => f());',
  'const result = { a: 0 };\nconst b;',
  'const result = { a: 0 };\nfunction f() { let x = 1; return () => { x += 1; return x; }; }\nconst g = f();\ng();\nresult.a = g();',
  'const result = { a: 0 };\n/* a\n comment */ result.a = 1; // the end',
  'const result = { a: 0 };\n/* a comment',
  'let result = { a: 0 };\nresult = 5;',
  'let result = { a: 0 };\nresult = { b: 2 };',
  'result.a = 1;',
  'const x = 5;',
  '',
  'const result = { a: 0 };\nwidth = 5;',
  'const result = { a: 0 };\nMath.PI = 5;',
  'const result = { a: 0 };\nmaterial.width = 5;',
  'const result = { a: 0 };\npost.push(1);',
  'const result = { a: 0 };\nconst width = 5;',
  'const result = { a: 0 };\nfunction twice() {}',
  'const result = { a: 0 };\nconst window = 5;',
  'const result = { a: 0 };\nresult.a = oldName;',
  'const result = { a: 0 };\nresult.a = later;\nconst later = 5;',
  'const result = { a: 0 };\nresult.a = 1 = 2;',
  'const result = { a: 0 };\nif (false) { while (true) {} }',
  'const result = { a: 0 };\ndo { } while (true);',
  'const result = { a: 0 };\nfor (const k in material) { }',
  'const result = { a: 0 };\nclass A { }',
  'const result = { a: 0 };\ntry { } catch (e) { }',
  'const result = { a: 0 };\nthrow 1;',
  'const result = { a: 0 };\nswitch (1) { default: }',
  'const result = { a: 0 };\nfor (;;) { break; }',
  'const result = { a: 0 };\nfor (;;) { continue; }',
  'const result = { a: 0 };\nvar x = 1;',
  'const result = { a: 0 };\nfor (var i = 0; i < 1; i++) { }',
  'const result = { a: 0 };\nconst { b } = { b: 1 };',
  'const result = { a: 0 };\nconst [b] = [1];',
  'const result = { a: 0 };\nfunction f(a = 1) { }',
  'const result = { a: 0 };\nfunction f(...a) { }',
  'const result = { a: 0 };\nasync function f() { }',
  'const result = { a: 0 };\nfunction* f() { }',
  'const result = { a: 0 };\nconst o = { get a() { return 1; } };',
  'const result = { a: 0 };\nconst o = { a() { return 1; } };',
  'const result = { a: 0 };\nconst o = { __proto__: 1 };',
  'const result = { a: 0 };\nconst o = material.constructor;',
  'const result = { a: 0 };\nconst o = material["proto" + "type"];',
  'const result = { a: 0 };\ndebugger;',
  'const result = { a: 0 };\nresult.a &&= 1;',
  'const result = { a: 0 };\nresult.a = (2;',
  'const result = { a: 0 };\nif (1 { }',
  'const result = { a: 0 };\n}',
  'const result = { a: 0 };\nreturn 5;',
  'const result = { a: 0 };\nfor (let i = 0; ; i++) { }',
  'const result = { a: 0 };\nfunction f(x) { return f(x + 1); }\nf(0);',
  'const result = { a: 0 };\nresult.a = result;',
  'const result = { a: 0 };\nlet s = "ab";\nfor (let i = 0; i < 60; i++) { s = s + s; }',
]

it('interpreter', () => {
  const opts = {
    inputs: { width: 100, height: 50, quantity: 10, material: { id: 1, name: 'Папір', width: 320, height: 450 }, post: [{ count: 1, per: 'item' }] },
    methods: { twice: (x: unknown) => { if (typeof x !== 'number') throw new CalcError('twice: число — має бути числом'); return x * 2 } },
    reserved: ['coatingFront'],
    forbidden: { oldName: 'Параметр «Старий» прибрано з виробу' },
  }
  const cases = SNIPPETS.map((code) => {
    try {
      const r = runCode(code, opts)
      return { code, result: plain(r.result), lines: r.lines, fieldLines: r.fieldLines }
    } catch (e) {
      if (!(e instanceof CalcError)) throw e
      return { code, error: { message: e.message, line: e.line } }
    }
  })
  // functions are not JSON; a cyclic result never gets here
  saveLines('interpreter.json', cases)
  console.log(cases.length, 'snippets,', cases.filter((c) => 'error' in c).length, 'errors')
})

it('prices and rolls', () => {
  const fx = { EUR: 48.35, USD: 41.7, UAH: 1 }
  const tiers = [4.1, 3.6, 3.2, 2.9, 2.75, 2.6, 2.3, 2.1, 1.95, 1.8, 1.65].map((mult, i) => ({ mult, round: i ? 1 : 5 }))
  const mult = tiers.map((t) => t.mult)
  const material = [0, 0.031, 0.05, 1, 6.05, 12.345, 99.99].map((costUah) => ({ costUah, tiers, prices: tierPrices(costUah, tiers) }))
  const option = [[0.02, 0, 0], [0.013, 900, 150000], [1, null, null], [0.35, 2000, 0]].map(([cost, amortCost, amortUnits]) => {
    const amort = amortPerUnit(amortCost, amortUnits, 'EUR', fx)
    return { cost, amortCost, amortUnits, fx, multipliers: mult, rounding: tiers.map((_, i) => (i ? 0.1 : 0.5)), amort, prices: optionPrices({ cost: cost!, currency: 'EUR', multipliers: mult, rounding: tiers.map((_, i) => (i ? 0.1 : 0.5)) }, amort, fx) }
  })
  const params = { sideMarginMm: 5, layoutMarginMm: 20, loadMm: 70, rollWasteMm: 750 }
  const rolls = [1000, 1370, 610].flatMap((width) => [[604, 904], [330, 487], [100, 1300], [2000, 2000], [50, 50]].flatMap(([w, h]) => [0, 1, 7, 100, 2503].map((qty) => ({ width, lengthM: 30, params, w, h, qty, layout: rollLayout({ width, lengthM: 30 }, params, { w, h }, qty) }))))
  const units = [450, 487, 488, 660, 661].map((len) => ({ len, units: sheetUnits(len, [{ maxLengthMm: 660, units: 2 }, { maxLengthMm: 487, units: 1 }]) }))
  save('pricing.json', { material, option, rolls, units })
})
