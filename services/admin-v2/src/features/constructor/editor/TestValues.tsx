import { Lock, Unlock } from 'lucide-react'

import { Checkbox } from '@/components/ui/checkbox'
import { Field } from '@/components/ui/field'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'

import { newInsert } from '../model/change'
import { defaultPart, newWork } from '../model/inputs'
import { getParam, paramLabel } from '../model/params'
import { attributeValues, availableCoatings, availableOptions, coatingSides, enabledItems, type SourceIndex, variantItems } from '../model/sources'
import type { CalcValues, PartKey, PartValues, Product, SourceItem, VariantsParam, WorkValue } from '../types'
import { NumInput } from './panels/chrome'
import { PLACE_LABEL, presetLabel } from './summary'

const NONE = '__none'
const CUSTOM = '__custom'

function Pick({ label, value, onChange, options, none, className }: { label: string; value: string | null; onChange: (v: string | null) => void; options: { value: string; label: string }[]; none?: string; className?: string }) {
  return (
    <Field label={label} className={className}>
      <Select value={value ?? NONE} onValueChange={(v) => onChange(v === NONE ? null : v)}>
        <SelectTrigger className="w-full" aria-label={label}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {(none !== undefined || value === null) && <SelectItem value={NONE}>{none ?? '—'}</SelectItem>}
          {options.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  )
}

const items = (list: SourceItem[]) => list.map((i) => ({ value: String(i.id), label: i.name }))
const num = (v: string | null) => (v === null ? null : Number(v))

/** «Тестові значення»: the fields of the product as in the calculator; they never change the product */
export function TestValues({ product, ix, values, onChange }: { product: Product; ix: SourceIndex; values: CalcValues; onChange: (v: CalcValues) => void }) {
  const set = (p: Partial<CalcValues>) => onChange({ ...values, ...p })
  const material = values.materialId != null ? ix.items.get(values.materialId) : undefined
  const fields: React.ReactNode[] = []

  for (const prm of product.params) {
    const label = paramLabel(prm.type, product.templateKey)
    switch (prm.type) {
      case 'size': {
        const s = values.size ?? { preset: null, width: 0, height: 0, diameter: 0, radius: 0 }
        const custom = s.preset === null
        fields.push(
          <Pick
            key="size"
            label={label}
            value={custom ? CUSTOM : String(s.preset)}
            options={[...prm.presets.map((p, i) => ({ value: String(i), label: presetLabel(p) })), ...(prm.allowCustom ? [{ value: CUSTOM, label: 'Довільний розмір' }] : [])]}
            onChange={(v) => {
              if (v === CUSTOM || v === null) return set({ size: { ...s, preset: null } })
              const p = prm.presets[Number(v)]
              set({ size: { preset: Number(v), width: p.width, height: p.height, diameter: p.diameter, radius: p.radius } })
            }}
          />,
        )
        if (custom) {
          const keys = (['width', 'height', 'diameter', 'radius'] as const).filter((k) => prm.fields[k].enabled)
          for (const k of keys) fields.push(<NumInput key={`size-${k}`} label={{ width: 'Ширина', height: 'Висота', diameter: 'Діаметр', radius: 'Радіус' }[k]} unit="мм" value={s[k]} onChange={(x) => set({ size: { ...s, [k]: x } })} />)
        } else if (prm.fields.radius.enabled) fields.push(<NumInput key="size-radius" label="Радіус кутів" unit="мм" value={s.radius} onChange={(radius) => set({ size: { ...s, radius } })} />)
        break
      }
      case 'material':
        fields.push(<Pick key="material" label={label} value={values.materialId != null ? String(values.materialId) : null} options={items(enabledItems(ix, prm.groups))} onChange={(v) => set({ materialId: num(v) })} />)
        break
      case 'print':
      case 'cut': {
        const base = prm.type === 'print' && !material && getParam(product, 'shirt') ? variantItems(ix, getParam(product, 'shirt')!)[0] : material
        const opts = base ? availableOptions(ix, prm.type, base, prm) : []
        const key = prm.type === 'print' ? values.printKey : values.cutKey
        fields.push(
          <Pick
            key={prm.type}
            label={label}
            value={key ?? null}
            none={prm.required ? undefined : prm.type === 'cut' ? 'Без порізки' : 'Без друку'}
            options={opts.map((o) => ({ value: o.key, label: o.name }))}
            onChange={(v) => set(prm.type === 'print' ? { printKey: v } : { cutKey: v })}
          />,
        )
        break
      }
      case 'coating': {
        const list = availableCoatings(ix, material, prm)
        const front = values.coatingFrontId ?? null
        const sides = coatingSides(ix, front != null ? ix.items.get(front) : undefined)
        const locked = values.coatingBackId === values.coatingFrontId
        const two = prm.allowDifferentSides && sides === 2 && front !== null
        fields.push(
          <Pick
            key="coating"
            label={two ? 'Покриття · лице' : label}
            value={front != null ? String(front) : null}
            none="Без покриття"
            options={items(list)}
            onChange={(v) => {
              const id = num(v)
              set({ coatingFrontId: id, coatingBackId: locked || !prm.allowDifferentSides ? id : values.coatingBackId })
            }}
          />,
        )
        if (two) {
          const group = ix.items.get(front)?.groupId
          fields.push(
            <div key="coating-back" className="flex items-end gap-1.5">
              <button
                type="button"
                aria-pressed={locked}
                aria-label={locked ? 'Розімкнути сторони' : 'Замкнути сторони'}
                title={locked ? 'Обидві сторони однакові' : 'Різні плівки на сторонах'}
                onClick={() => set({ coatingBackId: locked ? values.coatingBackId : front })}
                className="mb-2 grid size-7 flex-none cursor-pointer place-items-center rounded-md border-none bg-transparent text-muted-foreground hover:bg-accent"
              >
                {locked ? <Lock className="size-4" /> : <Unlock className="size-4" />}
              </button>
              <Pick
                className="flex-1"
                label="Зворот"
                value={values.coatingBackId != null ? String(values.coatingBackId) : null}
                options={items(list.filter((c) => c.groupId === group))}
                onChange={(v) => set({ coatingBackId: num(v) })}
              />
            </div>,
          )
        }
        break
      }
      case 'post':
      case 'custom': {
        const cur = values[prm.type] ?? []
        for (const g of prm.groups) {
          const v = cur.find((x) => x.groupId === g.groupId)
          const others = cur.filter((x) => x !== v)
          const name = ix.groups.get(g.groupId)?.name ?? label
          const put = (w: WorkValue | null) => set({ [prm.type]: w ? [...others, w] : others })
          fields.push(<Pick key={`${prm.type}-${g.groupId}`} label={prm.groups.length > 1 ? name : label} value={v ? String(v.itemId) : null} none="Без" options={items(enabledItems(ix, [g]))} onChange={(x) => put(x === null ? null : v ? { ...v, itemId: Number(x) } : newWork(ix, g, Number(x), others))} />)
          if (g.askCount && v)
            fields.push(<NumInput key={`${prm.type}-${g.groupId}-n`} label={`${name} · кількість`} value={v.count} min={1} onChange={(count) => put({ ...v, count: Math.min(g.maxCount, Math.max(1, Math.round(count))) })} />)
        }
        break
      }
      case 'quantity':
        if (!getParam(product, 'shirt')) fields.push(<NumInput key="quantity" label={label} value={values.quantity ?? prm.default} min={0} onChange={(quantity) => set({ quantity })} />)
        break
      case 'sets':
        fields.push(<NumInput key="sets" label={label} value={values.sets ?? prm.default} min={1} onChange={(sets) => set({ sets })} />)
        break
      case 'insert':
        fields.push(<PartFields key="insert" part="insert" product={product} ix={ix} values={values} onChange={onChange} />)
        break
      case 'cover':
      case 'block':
        fields.push(<PartFields key={prm.type} part={prm.type} product={product} ix={ix} values={values} onChange={onChange} />)
        break
      case 'binding':
        fields.push(
          <Pick
            key="binding"
            label={label}
            value={values.bindingId != null ? String(values.bindingId) : null}
            options={prm.items.filter((i) => i.enabled).map((i) => ({ value: String(i.itemId), label: ix.items.get(i.itemId)?.name ?? `#${i.itemId}` }))}
            onChange={(v) => set({ bindingId: num(v) })}
          />,
        )
        break
      case 'shirt':
        fields.push(<ShirtFields key="shirt" p={prm} ix={ix} values={values} onChange={onChange} />)
        break
      case 'cup': {
        const groups = prm.groups
        const groupId = values.cup?.groupId ?? groups[0]?.groupId ?? null
        if (groups.length > 1)
          fields.push(
            <Pick key="cup-group" label={prm.groupFieldName || 'Група'} value={groupId} options={groups.map((g) => ({ value: g.groupId, label: ix.groups.get(g.groupId)?.name ?? g.groupId }))} onChange={(g) => set({ cup: { groupId: g, itemId: null } })} />,
          )
        const list = variantItems(ix, prm).filter((i) => i.groupId === groupId)
        fields.push(<Pick key="cup" label={label} value={values.cup?.itemId != null ? String(values.cup.itemId) : null} options={items(list)} onChange={(v) => set({ cup: { groupId, itemId: num(v) } })} />)
        break
      }
      case 'places': {
        const cur = values.places ?? []
        fields.push(
          <div key="places" className="col-span-2 flex flex-col gap-2">
            <span className="text-xs font-medium text-field-label">{label}</span>
            {prm.items
              .filter((i) => i.enabled)
              .map((i) => {
                const v = cur.find((x) => x.key === i.key)
                return (
                  <div key={i.key} className="grid grid-cols-[140px_1fr_1fr] items-end gap-2">
                    <label className="flex h-10 cursor-pointer items-center gap-2 text-sm">
                      <Checkbox
                        checked={Boolean(v)}
                        onCheckedChange={(on) => set({ places: on ? [...cur, { key: i.key, width: Math.min(i.maxWidth, prm.presets[0]?.width ?? i.maxWidth), height: Math.min(i.maxHeight, prm.presets[0]?.height ?? i.maxHeight) }] : cur.filter((x) => x.key !== i.key) })}
                      />
                      {PLACE_LABEL[i.key]}
                    </label>
                    {v && (
                      <>
                        <NumInput label="Ширина" unit="мм" value={v.width} onChange={(width) => set({ places: cur.map((x) => (x.key === i.key ? { ...x, width } : x)) })} />
                        <NumInput label="Висота" unit="мм" value={v.height} onChange={(height) => set({ places: cur.map((x) => (x.key === i.key ? { ...x, height } : x)) })} />
                      </>
                    )}
                  </div>
                )
              })}
          </div>,
        )
        break
      }
      case 'stretch': {
        fields.push(
          <label key="stretch" className="flex h-10 cursor-pointer items-center gap-2 self-end text-sm">
            <Switch checked={values.stretch ?? prm.default} onCheckedChange={(stretch) => set({ stretch, fixingId: stretch ? values.fixingId : null })} aria-label="З натяжкою" />
            З натяжкою
          </label>,
        )
        const frames = prm.frames.filter((f) => f.enabled)
        if ((values.stretch ?? prm.default) && frames.length > 1)
          fields.push(<Pick key="frame" label="Підрамник" value={values.frameId != null ? String(values.frameId) : null} options={frames.map((f) => ({ value: String(f.itemId), label: ix.items.get(f.itemId)?.name ?? `#${f.itemId}` }))} onChange={(v) => set({ frameId: num(v) })} />)
        break
      }
      case 'fixing':
        if (values.stretch ?? getParam(product, 'stretch')?.default)
          fields.push(
            <Pick key="fixing" label={label} value={values.fixingId != null ? String(values.fixingId) : null} none="Без кріплення" options={prm.items.filter((i) => i.enabled).map((i) => ({ value: String(i.itemId), label: ix.items.get(i.itemId)?.name ?? `#${i.itemId}` }))} onChange={(v) => set({ fixingId: num(v) })} />,
          )
        break
    }
  }
  return <div className="grid grid-cols-2 gap-x-3 gap-y-3">{fields}</div>
}

function PartFields({ part, product, ix, values, onChange }: { part: PartKey; product: Product; ix: SourceIndex; values: CalcValues; onChange: (v: CalcValues) => void }) {
  const pp = getParam(product, part)!
  const empty: PartValues = { enabled: !pp.optional, pages: pp.pages.default, materialId: null, printKey: null, coatingFrontId: null, coatingBackId: null }
  const insert = values.inserts?.[0]
  const v: PartValues = part === 'insert' ? (insert ?? { ...empty, enabled: false }) : (values.parts?.[part] ?? empty)
  const set = (p: Partial<PartValues>) => {
    if (part !== 'insert') return onChange({ ...values, parts: { ...values.parts, [part]: { ...v, ...p } } })
    // the test values edit the first insert; the switch adds and removes it
    if (p.enabled !== undefined) return onChange({ ...values, inserts: p.enabled ? [newInsert(product, values, defaultPart(pp, ix))] : [] })
    onChange({ ...values, inserts: (values.inserts ?? []).map((x, i) => (i === 0 ? { ...x, ...p } : x)) })
  }
  const mat = v.materialId != null ? ix.items.get(v.materialId) : undefined
  const label = paramLabel(part, product.templateKey)
  return (
    <div className="col-span-2 flex flex-col gap-3 rounded-md border p-3">
      <div className="flex items-center justify-between text-sm font-medium">
        {label}
        {pp.optional && <Switch checked={v.enabled} onCheckedChange={(enabled) => set({ enabled })} aria-label={`${label}: увімкнено`} />}
      </div>
      {v.enabled && (
        <div className={cn('grid grid-cols-2 gap-3')}>
          <NumInput label="Сторінок" value={v.pages} min={0} onChange={(pages) => set({ pages })} />
          <Pick label="Матеріал" value={v.materialId != null ? String(v.materialId) : null} options={items(enabledItems(ix, pp.material.groups))} onChange={(x) => set({ materialId: num(x) })} />
          <Pick label="Друк" value={v.printKey} options={mat ? availableOptions(ix, 'print', mat, pp.print).map((o) => ({ value: o.key, label: o.name })) : []} onChange={(printKey) => set({ printKey })} />
          {pp.coating && (
            <Pick
              label="Покриття"
              value={v.coatingFrontId != null ? String(v.coatingFrontId) : null}
              none="Без покриття"
              options={items(availableCoatings(ix, mat, pp.coating))}
              onChange={(x) => set({ coatingFrontId: num(x), coatingBackId: num(x) })}
            />
          )}
        </div>
      )}
    </div>
  )
}

/** Футболка: «Вибір» chips as selects, the size table (rows × columns) of quantities */
function ShirtFields({ p, ix, values, onChange }: { p: VariantsParam; ix: SourceIndex; values: CalcValues; onChange: (v: CalcValues) => void }) {
  const all = variantItems(ix, p)
  const shirt = values.shirt ?? { choice: {}, cells: {} }
  const choice = p.attributes.filter((a) => a.placement === 'choice')
  const row = p.attributes.find((a) => a.placement === 'rows')
  const col = p.attributes.find((a) => a.placement === 'columns')
  const fixed = all.filter((i) => choice.every((a) => !shirt.choice[a.key] || i.attributes[a.key] === shirt.choice[a.key]))
  const rows = row ? attributeValues(ix, p.groups, row.key).filter((v) => fixed.some((i) => i.attributes[row.key] === v)) : ['']
  const cols = col ? attributeValues(ix, p.groups, col.key).filter((v) => fixed.some((i) => i.attributes[col.key] === v)) : ['']
  const cell = (r: string, c: string) => fixed.find((i) => (!row || i.attributes[row.key] === r) && (!col || i.attributes[col.key] === c))
  return (
    <>
      {choice.map((a) => (
        <Pick
          key={a.key}
          label={a.key}
          value={shirt.choice[a.key] ?? null}
          options={attributeValues(ix, p.groups, a.key)
            .filter((v) => !a.disabledValues.includes(v) && all.some((i) => i.attributes[a.key] === v))
            .map((v) => ({ value: v, label: v }))}
          onChange={(v) => onChange({ ...values, shirt: { choice: { ...shirt.choice, [a.key]: v ?? '' }, cells: {} } })}
        />
      ))}
      <div className="col-span-2 overflow-x-auto">
        <table className="num w-full border-collapse text-xs">
          <thead>
            <tr>
              <th className="p-1 text-left font-medium text-muted-foreground">{row?.key ?? ''}</th>
              {cols.map((c) => (
                <th key={c} className="p-1 font-medium text-muted-foreground">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r}>
                <td className="p-1 pr-2 whitespace-nowrap">{r}</td>
                {cols.map((c) => {
                  const it = cell(r, c)
                  return (
                    <td key={c} className="p-0.5">
                      {it ? (
                        <input
                          aria-label={`${r} ${c}`}
                          inputMode="numeric"
                          value={shirt.cells[String(it.id)] ?? ''}
                          onChange={(e) => {
                            const n = Math.max(0, Math.round(Number(e.target.value.replace(/\D/g, '')) || 0))
                            const cells = { ...shirt.cells }
                            if (n) cells[String(it.id)] = n
                            else delete cells[String(it.id)]
                            onChange({ ...values, shirt: { ...shirt, cells } })
                          }}
                          className="h-8 w-full min-w-11 rounded-sm border border-input-soft bg-background px-1.5 text-right"
                        />
                      ) : (
                        <span className="block text-center text-muted-foreground">—</span>
                      )}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}

