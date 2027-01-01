import { ChevronDown, ChevronRight, Copy, Layers, Link2, Pencil, Unlink2, Upload, X } from 'lucide-react'
import { Fragment, useMemo, useState } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Field, InputWithUnit } from '@/components/ui/field'
import { useAuthStore } from '@/features/auth/authStore'
import { formatInt, formatMoney, plural } from '@/lib/format'
import { cn } from '@/lib/utils'

import { parseNum, showNum } from '../editor/panels/num'
import { TestValues } from '../editor/TestValues'
import { bindingOf, insertPlaces, insertStep, nearestPages, newInsert, pagesRule, pickMaterial, pickPaper, setBinding, setPages } from '../model/change'
import { changeChoice, nameInGroup, pickVariant, setSingleShirt, shirtsTotal, shortNames, singleShirt, swatchesOf, valuesOf } from '../model/goods'
import { askedOptions, defaultPart, newWork } from '../model/inputs'
import { getParam } from '../model/params'
import { cupOf, designOutdated, designScene, isDesignable, placeId, placeName } from '../model/places'
import { type RequirementLine, requirementLines, requirementsText } from '../model/requirements'
import { productScheme } from '../model/scheme'
import { availableCoatings, availableOptions, available, coatingSides, enabledItems, machineOptions, pickOption, type SourceIndex, unitOf, variantItems } from '../model/sources'
import type { Audience, BlockId, CalcValues, CalculateResponse, CoatingConfig, InsertValues, MaterialConfig, OptionsConfig, PartValues, Product, SourceItem, VariantsParam, ViewBlock, WorkGroup, WorkValue } from '../types'
import { Breakdown } from './breakdown'
import { BigNumber, type MenuGroup, MenuField, TextButton } from './controls'
import { CountInput, CupCaption, CupScheme, RollScheme, SizeTable, SwatchField, SwitchField } from './goods'
import { SheetPicture, ShirtSides } from './DesignPicture'
import { PrintDesigner } from './PrintDesigner'
import { TemplateButton } from '@/features/designer/BlankParts'
import { PlanCaption, ProductScheme, SheetPlanScheme } from './schemes'

const OWN = 'own'

export interface CalcViewProps {
  product: Pick<Product, 'params' | 'templateKey' | 'tech' | 'calculation' | 'view'>
  ix: SourceIndex
  values: CalcValues
  onChange: (v: CalcValues) => void
  calc: CalculateResponse | undefined
  /** the answer belongs to other values: the previous one is shown until the new comes */
  pending: boolean
  /** the calculation request failed */
  error?: string | null
  audience: Audience
  showPrices?: boolean
  /** an order in production: values are shown, not changed */
  locked?: boolean
  /** buttons of the bottom row (admin) or beside the price (site) */
  before?: React.ReactNode
  actions?: React.ReactNode
  /** site, a product with a ready design: «Додати в кошик» */
  cart?: React.ReactNode
  onMultiRun?: () => void
  /** the layouts are uploaded files: the editor cannot open them, so its button is not shown */
  filesUploaded?: boolean
  /** starts with the design editor open */
  startDesigning?: boolean
  /** discount of an order position, ₴: taken off the price */
  discount?: number
  /** a row of «Розрахунок» (the discount of an order position) */
  extraRow?: React.ReactNode
}

/** fields that belong to one paper: the product itself, a cover, a block, an insert */
interface Scope {
  key: string
  /** part of `issues` */
  part?: string
  material?: MaterialConfig
  print?: OptionsConfig & { required?: boolean }
  coating?: CoatingConfig | null
  paper: Pick<PartValues, 'materialId' | 'printKey' | 'coatingFrontId' | 'coatingBackId' | 'sheet' | 'machineId'>
  set: (p: Partial<PartValues>) => void
  pick: (item: SourceItem) => void
}

/**
 * The calculator of a product: the approved look of 26.12.2026. The same component is used in the constructor («Десктоп»)
 * and in an order. What is drawn and in which order comes from `product.view`; every number comes from the backend.
 */
export function CalcView({ product, ix, values, onChange, calc, pending, error, audience, showPrices = true, locked, before, actions, cart, onMultiRun, filesUploaded = false, startDesigning = false, discount = 0, extraRow }: CalcViewProps) {
  const site = audience === 'site'
  const view = product.view[audience]
  const [ownSheet, setOwnSheet] = useState<Record<string, boolean>>({})
  const [split, setSplit] = useState<Record<string, boolean>>({})
  const [blankPost, setBlankPost] = useState<'closed' | 'row' | 'open'>('closed')
  const [breakdown, setBreakdown] = useBreakdownOpen()
  const [reqOpen, setReqOpen] = useState(false)
  const [designing, setDesigning] = useState(startDesigning)
  const lines = useMemo(() => requirementLines(product, values, ix), [product, values, ix])
  const scene = useMemo(() => designScene(product, values, ix), [product, values, ix])
  const scheme = useMemo(() => (site ? productScheme(product, values, ix) : null), [site, product, values, ix])
  const shirtParam = getParam(product, 'shirt')
  const cupParam = getParam(product, 'cup')
  const places = shirtParam && getParam(product, 'places') ? (values.places ?? []) : null
  // several sets of a flat product are several layouts: they are uploaded as files
  const designable = isDesignable(product) && !(scene === null && (product.templateKey === 'sheet' || product.templateKey === 'sticker'))
  const blank = scene?.kind === 'sheet' ? scene : null
  const flat = product.templateKey === 'sheet' || product.templateKey === 'sticker'
  const outdated = designOutdated(product, values, ix)

  const set = (p: Partial<CalcValues>) => onChange({ ...values, ...p })
  const bad = (field: string, part?: string) => Boolean(calc?.issues.some((i) => i.field === field && i.part === part))
  const size = getParam(product, 'size')
  const book = product.templateKey === 'booklet'

  // ---------------------------------------------------------------- scopes
  const root: Scope = {
    key: 'root',
    material: getParam(product, 'material'),
    print: getParam(product, 'print'),
    coating: getParam(product, 'coating'),
    paper: { materialId: values.materialId ?? null, printKey: values.printKey ?? null, coatingFrontId: values.coatingFrontId ?? null, coatingBackId: values.coatingBackId ?? null, sheet: values.sheet, machineId: values.machineId },
    set: (p) => set(p),
    pick: (item) => onChange(pickMaterial(product, ix, values, item)),
  }
  const partScope = (key: 'cover' | 'block'): Scope | null => {
    const pp = getParam(product, key)
    const pv = values.parts?.[key]
    if (!pp || !pv || (pp.optional && !pv.enabled)) return null
    const patch = (p: Partial<PartValues>) => set({ parts: { ...values.parts, [key]: { ...pv, ...p } } })
    return { key, part: key, material: pp.material, print: pp.print, coating: pp.coating, paper: pv, set: patch, pick: (item) => patch(pickPaper(ix, item, pp, pv)) }
  }
  const insertScope = (i: number): Scope | null => {
    const pp = getParam(product, 'insert')
    const pv = values.inserts?.[i]
    if (!pp || !pv) return null
    const patch = (p: Partial<InsertValues>) => set({ inserts: values.inserts!.map((x, k) => (k === i ? { ...x, ...p } : x)) })
    return { key: `insert${i}`, part: `inserts[${i}]`, material: pp.material, print: pp.print, coating: pp.coating, paper: pv, set: patch, pick: (item) => patch(pickPaper(ix, item, pp, pv)) }
  }

  // ---------------------------------------------------------------- blocks: null — nothing to draw
  const materialsOf = (cfg: MaterialConfig, chosen: number | null) => enabledItems(ix, cfg.groups).filter((i) => (!site || !i.customerOwned) && (!cfg.onlyInStock || i.customerOwned || i.id === chosen || available(i) > 0))

  const block = (b: ViewBlock, sc: Scope): React.ReactNode => {
    const item = sc.paper.materialId != null ? ix.items.get(sc.paper.materialId) : undefined
    switch (b.id) {
      case 'material': {
        if (!sc.material) return null
        const list = materialsOf(sc.material, sc.paper.materialId)
        const groups: MenuGroup[] = sc.material.groups.map((g) => ({
          label: sc.material!.groups.length > 1 ? ix.groups.get(g.groupId)?.name : undefined,
          items: list.filter((i) => i.groupId === g.groupId).map((i) => ({ value: String(i.id), label: i.name, note: site || i.customerOwned || !sc.material!.showStock ? undefined : `${formatInt(available(i))} ${unitOf(ix, i)}` })),
        }))
        return <MenuField label="Матеріал" value={item ? String(item.id) : null} groups={groups} onChange={(v) => v && sc.pick(ix.items.get(Number(v))!)} />
      }
      case 'print': {
        if (shirtParam && sc.print) return shirtPrint(shirtParam, sc.print)
        if (!sc.print || !item) return null
        const cur = pickOption(ix, 'print', item, sc.print, sc.paper.printKey, sc.paper.machineId)
        const none = sc.print.required === false ? 'Без друку' : undefined
        if (site) {
          const opts = availableOptions(ix, 'print', item, sc.print)
          if (!opts.length) return null
          return <MenuField label="Друк" value={cur?.key ?? null} none={none} groups={[{ items: opts.map((o) => ({ value: o.key, label: o.name })) }]} onChange={(printKey) => sc.set({ printKey, machineId: null })} />
        }
        const rows = machineOptions(ix, 'print', item, sc.print)
        if (!rows.length) return null
        // several machines: the list is grouped by machine, in the priority order
        const machines = [...new Map(rows.map((o) => [o.machine.id, o.machine])).values()]
        const id = (o: (typeof rows)[number]) => `${o.machine.id}|${o.key}`
        return (
          <MenuField
            label={cur ? `Друк на ${cur.machine.shortName}` : 'Друк'}
            value={cur ? id(cur) : null}
            none={none}
            groups={machines.map((m) => ({ label: machines.length > 1 ? m.name : undefined, items: rows.filter((o) => o.machine.id === m.id).map((o) => ({ value: id(o), label: o.name })) }))}
            onChange={(v) => {
              const o = rows.find((x) => id(x) === v)
              sc.set({ printKey: o?.key ?? null, machineId: o && o.machine.id !== rows.find((x) => x.key === o.key)!.machine.id ? o.machine.id : null })
            }}
          />
        )
      }
      case 'sheet': {
        if (site || !item || item.carrier !== 'sheet' || !item.sizes.length) return null
        const { own } = sheetState(sc, item)
        const cur = own ? OWN : `${sc.paper.sheet?.widthMm ?? item.sizes[0].w}x${sc.paper.sheet?.heightMm ?? item.sizes[0].h}`
        return (
          <MenuField
            label="Розмір аркуша"
            value={cur}
            invalid={!own && bad('sheet', sc.part)}
            groups={[{ items: [...item.sizes.map((s, i) => ({ value: `${s.w}x${s.h}`, label: `${s.w} × ${s.h} мм`, isDefault: i === 0 })), { value: OWN, label: 'Власний' }] }]}
            onChange={(v) => {
              if (v === OWN) {
                setOwnSheet({ ...ownSheet, [sc.key]: true })
                sc.set({ sheet: sc.paper.sheet ?? { widthMm: item.sizes[0].w, heightMm: item.sizes[0].h } })
                return
              }
              const i = item.sizes.findIndex((s) => `${s.w}x${s.h}` === v)
              setOwnSheet({ ...ownSheet, [sc.key]: false })
              sc.set({ sheet: i > 0 ? { widthMm: item.sizes[i].w, heightMm: item.sizes[i].h } : null })
            }}
          />
        )
      }
      case 'cut': {
        const cfg = getParam(product, 'cut')
        if (!cfg || !item) return null
        const opts = availableOptions(ix, 'cut', item, cfg)
        if (!opts.length) return null
        return (
          <MenuField
            label={!site && product.templateKey === 'sticker' ? 'Порізка на плотері' : 'Порізка'}
            value={values.cutKey ?? null}
            none={cfg.required ? undefined : 'Без порізки'}
            groups={[{ items: opts.map((o) => ({ value: o.key, label: o.name })) }]}
            onChange={(cutKey) => set({ cutKey })}
          />
        )
      }
      case 'coating':
        return coating(sc, item)
      case 'custom':
        return custom()
      case 'post':
        return post()
      case 'binding':
        return binding()
      case 'goods':
        return cupParam ? cupFields(cupParam) : shirtParam ? shirtFields(shirtParam) : null
      case 'places':
        return placesList()
      case 'stretch':
        return stretch()
      case 'fixing': {
        const prm = getParam(product, 'fixing')
        const list = prm?.items.filter((i) => i.enabled) ?? []
        if (!list.length || (getParam(product, 'stretch') && !values.stretch)) return null
        return <MenuField label="Кріплення" value={values.fixingId != null ? String(values.fixingId) : null} none="Без кріплення" groups={[{ items: list.map((i) => ({ value: String(i.itemId), label: nameInGroup(ix, i.itemId) })) }]} onChange={(v) => set({ fixingId: v === null ? null : Number(v) })} />
      }
      case 'fields':
        return <TestValues product={product as Product} ix={ix} values={values} onChange={onChange} />
      default:
        return null
    }
  }

  const sheetState = (sc: Scope, item: SourceItem) => {
    const s = sc.paper.sheet
    const known = !s || item.sizes.some((x, i) => i > 0 && x.w === s.widthMm && x.h === s.heightMm)
    return { own: Boolean(s && (ownSheet[sc.key] || !known)) }
  }
  /** the second row of «Розмір аркуша»: own width and height */
  const ownSheetRow = (sc: Scope) => {
    const item = sc.paper.materialId != null ? ix.items.get(sc.paper.materialId) : undefined
    const s = sc.paper.sheet
    if (site || !item || !s || item.carrier !== 'sheet' || !sheetState(sc, item).own) return null
    const invalid = bad('sheet', sc.part)
    const field = (label: string, key: 'widthMm' | 'heightMm') => (
      <Field label={label}>
        <InputWithUnit
          unit="мм"
          aria-label={`${label} аркуша`}
          aria-invalid={invalid || undefined}
          className="text-left disabled:bg-background"
          value={s[key] ? showNum(s[key]) : ''}
          onChange={(e) => {
            const v = parseNum(e.target.value)
            sc.set({ sheet: { ...s, [key]: v !== null && v > 0 ? v : 0 } })
          }}
        />
      </Field>
    )
    return (
      <div className="grid grid-cols-2 gap-2">
        {field('Ширина', 'widthMm')}
        {field('Висота', 'heightMm')}
      </div>
    )
  }

  const coating = (sc: Scope, item: SourceItem | undefined) => {
    if (!sc.coating) return null
    const list = availableCoatings(ix, item, sc.coating)
    if (!list.length) return null
    const { coatingFrontId: front, coatingBackId: back } = sc.paper
    const cur = list.find((c) => c.id === front)
    const two = sc.coating.allowDifferentSides && (cur ? coatingSides(ix, cur) === 2 : list.some((c) => coatingSides(ix, c) === 2))
    const groups = (only?: string): MenuGroup[] => {
      const ids = [...new Set(list.map((c) => c.groupId))].filter((g) => !only || g === only)
      return ids.map((g) => ({ label: ids.length > 1 ? ix.groups.get(g)?.name : undefined, items: list.filter((c) => c.groupId === g).map((c) => ({ value: String(c.id), label: c.name })) }))
    }
    const val = (x: number | null) => (x !== null && list.some((c) => c.id === x) ? String(x) : null)
    if (!two) return <MenuField label="Покриття" value={val(front)} none="Без покриття" groups={groups()} onChange={(v) => sc.set({ coatingFrontId: v === null ? null : Number(v), coatingBackId: v === null ? null : Number(v) })} />
    const linked = front === back && !split[sc.key]
    const title = linked ? 'Однакові покриття; натисніть, щоб зробити різними' : 'Різні покриття; натисніть, щоб зробити однаковими'
    return (
      <div className="grid grid-cols-[minmax(0,1fr)_28px_minmax(0,1fr)] items-end gap-2">
        <MenuField
          label="Покриття · Лице"
          value={val(front)}
          none="Без покриття"
          groups={groups()}
          onChange={(v) => {
            const id = v === null ? null : Number(v)
            const next = list.find((c) => c.id === id)
            const keep = !linked && next && list.find((c) => c.id === back)?.groupId === next.groupId
            sc.set({ coatingFrontId: id, coatingBackId: keep ? back : id })
          }}
        />
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-pressed={linked}
          aria-label={title}
          title={title}
          className="h-10 w-7 text-primary hover:text-primary"
          onClick={() => {
            setSplit({ ...split, [sc.key]: linked })
            if (!linked) sc.set({ coatingBackId: front })
          }}
        >
          {linked ? <Link2 /> : <Unlink2 />}
        </Button>
        <MenuField
          label="Покриття · Зворот"
          value={val(back)}
          none={linked || front === null ? 'Без покриття' : undefined}
          groups={groups(linked || !cur ? undefined : cur.groupId)}
          onChange={(v) => {
            const id = v === null ? null : Number(v)
            sc.set(linked || front === null ? { coatingFrontId: id, coatingBackId: id } : { coatingBackId: id })
          }}
        />
      </div>
    )
  }

  // ---- goods: cups, T-shirts, canvases
  const volumes = (p: VariantsParam) => {
    const names = shortNames(p.groups.map((g) => ix.groups.get(g.groupId)?.name ?? ''))
    return p.groups.map((g, i) => ({ value: g.groupId, label: names[i] }))
  }
  /** the select or the switch of one characteristic; colours are swatches, in the admin of T-shirts — dots in the select */
  const attributeField = (p: VariantsParam, items: SourceItem[], key: string, value: string | null, onPick: (v: string) => void, menu: boolean) => {
    const list = valuesOf(ix, p, items, key)
    const colors = swatchesOf(ix, p, key, list)
    if (!list.length) return null
    if (menu) return <MenuField key={key} label={key} value={value} groups={[{ items: list.map((v) => ({ value: v, label: v, colors: colors?.[v] })) }]} onChange={(v) => v && onPick(v)} />
    if (colors) return <SwatchField key={key} label={key} value={value} options={Object.keys(colors).filter((v) => list.includes(v))} colors={colors} onChange={onPick} />
    return <SwitchField key={key} label={key} value={value} options={list.map((v) => ({ value: v, label: v }))} onChange={onPick} />
  }
  const cupFields = (p: VariantsParam) => {
    const all = variantItems(ix, p)
    const item = cupOf(values, ix)
    const groupId = item?.groupId ?? values.cup?.groupId ?? null
    const order = p.attributes.map((a) => a.key)
    const pick = (x: SourceItem | undefined) => x && set({ cup: { groupId: x.groupId, itemId: x.id } })
    const inGroup = all.filter((i) => i.groupId === groupId)
    return (
      <>
        {p.groups.length > 1 && (
          <SwitchField
            label={p.groupFieldName || 'Група'}
            value={groupId}
            options={volumes(p)}
            onChange={(g) => {
              const next = all.filter((i) => i.groupId === g)
              // the same colour in another volume, white when it is not made
              pick(next.find((i) => order.every((k) => i.attributes[k] === item?.attributes[k])) ?? next[0])
            }}
          />
        )}
        {order.map((k) => attributeField(p, inGroup, k, item?.attributes[k] ?? null, (v) => pick(pickVariant(inGroup, order, item?.attributes ?? {}, k, v)), false))}
      </>
    )
  }
  const shirtFields = (p: VariantsParam) => {
    const all = variantItems(ix, p)
    const order = p.attributes.map((a) => a.key)
    if (site) {
      // one shirt: every characteristic is a switch, a value shows only the ones the picked shirt can have
      const { item, quantity } = singleShirt(ix, p, values.shirt)
      return (
        <>
          {order.map((k, i) => {
            const fits = all.filter((x) => order.slice(0, i).every((o) => x.attributes[o] === item?.attributes[o]))
            return attributeField(p, fits, k, item?.attributes[k] ?? null, (v) => {
              const next = pickVariant(fits, order, item?.attributes ?? {}, k, v)
              if (next) set({ shirt: setSingleShirt(p, next, quantity) })
            }, false)
          })}
        </>
      )
    }
    const shirt = values.shirt ?? { choice: {}, cells: {} }
    const fields = p.attributes.filter((a) => a.placement === 'choice')
    return <div className="grid grid-cols-2 gap-2 *:only:col-span-2">{fields.map((a, i) => attributeField(p, all.filter((x) => fields.slice(0, i).every((o) => x.attributes[o.key] === shirt.choice[o.key])), a.key, shirt.choice[a.key] ?? null, (v) => set({ shirt: changeChoice(ix, p, shirt, a.key, v) }), true))}</div>
  }
  const shirtPrint = (p: VariantsParam, cfg: OptionsConfig & { required?: boolean }) => {
    const picked = variantItems(ix, p).find((i) => String(i.id) in (values.shirt?.cells ?? {})) ?? variantItems(ix, p)[0]
    const opts = picked ? availableOptions(ix, 'print', picked, cfg).map((o) => ({ value: o.key, label: o.name })) : []
    if (!opts.length) return null
    const onChange = (printKey: string | null) => set({ printKey, machineId: null })
    return site ? <SwitchField label="Друк" value={values.printKey ?? null} options={opts} onChange={onChange} /> : <MenuField label="Друк" value={values.printKey ?? null} groups={[{ items: opts }]} onChange={onChange} />
  }
  /** what the design put on the shirt; only the designer changes it */
  const placesList = () => {
    if (!places || (site && !places.length)) return null
    return (
      <div>
        <div className="flex min-h-7 items-center justify-between text-[13px] text-muted-foreground">
          Друк на футболці
          {!locked && !site && (
            <TextButton on className="text-[13px]" onClick={() => setDesigning(true)}>
              {places.length ? 'Змінити' : 'Додати'}
            </TextButton>
          )}
        </div>
        <ul className="m-0 list-none p-0 text-sm">
          {places.map((x) => (
            <li key={placeId(x)} className="flex h-9 items-center justify-between gap-3">
              {placeName(x, places)}
              <span className="num text-muted-foreground">
                {showNum(x.width)} × {showNum(x.height)} мм
              </span>
            </li>
          ))}
          {!places.length && <li className="flex h-9 items-center text-muted-foreground">Без друку</li>}
        </ul>
      </div>
    )
  }
  const stretch = () => {
    const prm = getParam(product, 'stretch')
    if (!prm) return null
    const frames = prm.frames.filter((f) => f.enabled)
    return (
      <div className="grid grid-cols-2 gap-2 *:only:col-span-2">
        <MenuField label="Натяжка" value={values.stretch ? 'on' : 'off'} groups={[{ items: [{ value: 'on', label: 'З натяжкою' }, { value: 'off', label: 'Без натяжки' }] }]} onChange={(v) => set({ stretch: v === 'on' })} />
        {values.stretch && frames.length > 0 && <MenuField label="Підрамник" value={values.frameId != null ? String(values.frameId) : null} groups={[{ items: frames.map((f) => ({ value: String(f.itemId), label: nameInGroup(ix, f.itemId) })) }]} onChange={(v) => v && set({ frameId: Number(v) })} />}
      </div>
    )
  }
  /** the drawing of the product; the admin has a small one with a caption */
  const productPicture = () => {
    if (!shirtParam && values.design && !outdated) {
      const picture = <SheetPicture values={values} small={!site} />
      if (site) return picture
      return (
        <button type="button" disabled={locked} aria-label="Змінити дизайн" onClick={() => setDesigning(true)} className="cursor-pointer border-none bg-transparent p-0 disabled:cursor-default">
          {picture}
        </button>
      )
    }
    if (cupParam) {
      const item = cupOf(values, ix)
      const p = cupParam.attributes.map((a) => a.key).find((k) => item && swatchesOf(ix, cupParam, k, [item.attributes[k]]))
      const colors = item && p ? swatchesOf(ix, cupParam, p, [item.attributes[p]])![item.attributes[p]] : ['#ffffff']
      if (!item?.cup) return null
      if (site) return <div className="flex justify-center pt-2"><CupScheme item={item} colors={colors} big /></div>
      return (
        <div className="mt-2.5 flex flex-col items-center gap-0.5">
          <CupScheme item={item} colors={colors} big={false} />
          <span className="h-1.5" />
          <CupCaption item={item} color={p ? item.attributes[p] : ''} volume={volumes(cupParam).find((x) => x.value === item.groupId)?.label ?? ''} colored={colors.some((c) => c.toLowerCase() !== '#ffffff')} />
        </div>
      )
    }
    if (shirtParam && places) {
      if (site) return <ShirtSides scene={scene} values={values} />
      const film = calc?.result?.film
      return (
        <div className="mt-2.5 flex flex-col items-center gap-0.5">
          <button type="button" disabled={locked} aria-label="Змінити друк на футболці" onClick={() => setDesigning(true)} className="cursor-pointer border-none bg-transparent p-0 disabled:cursor-default">
            <ShirtSides scene={scene} values={values} small />
          </button>
          <span className="h-1.5" />
          <b className="num text-[13px] font-semibold">
            {formatInt(shirtsTotal(values))} шт · {places.length ? `${places.length} ${plural(places.length, ['нанесення', 'нанесення', 'нанесень'])}` : 'без друку'}
          </b>
          {typeof film === 'number' && film > 0 && <span className="num text-xs text-muted-foreground">Плівка {showNum(Math.round(film * 100) / 100)} м</span>}
        </div>
      )
    }
    return scheme ? <ProductScheme m={scheme} /> : null
  }

  // ---- personalisation and post-press
  const workLabel = (g: WorkGroup, itemId: number) => {
    const group = ix.groups.get(g.groupId)?.name ?? ''
    const name = ix.items.get(itemId)?.name ?? ''
    return name === group || !group ? name : `${group} · ${name.charAt(0).toLowerCase()}${name.slice(1)}`
  }
  const workMenu = (groups: WorkGroup[], used: (g: WorkGroup) => boolean): MenuGroup[] =>
    groups.map((g) => ({
      label: groups.length > 1 ? ix.groups.get(g.groupId)?.name : undefined,
      items: enabledItems(ix, [g]).map((i) => ({ value: `${g.groupId}|${i.id}`, label: workLabel(g, i.id), disabled: used(g) })),
    }))
  /** quantity and one select per option of the group under the chosen work; no select when one parameter is allowed */
  const workFields = (g: WorkGroup, row: WorkValue, others: WorkValue[], patch: (r: WorkValue) => void) => {
    const asked = askedOptions(ix, g).filter((o) => o.params.length > 1)
    if (!g.askCount && !asked.length) return null
    return (
      <>
        {g.askCount && (
          <Field label="Кількість на виріб">
            <InputWithUnit unit="шт" aria-label={`${ix.groups.get(g.groupId)?.name}: кількість`} className="text-left disabled:bg-background" value={showNum(row.count)} onChange={(e) => patch({ ...row, count: Math.min(g.maxCount || Infinity, Math.max(1, Math.round(parseNum(e.target.value) ?? 1))) })} />
          </Field>
        )}
        {asked.map(({ option, params }) => {
          const taken = option.scheme === 'point' ? others.filter((o) => o.groupId === g.groupId).flatMap((o) => o.options.filter((x) => x.optionId === option.id).map((x) => x.paramId)) : []
          return (
            <MenuField
              key={option.id}
              label={option.name}
              value={row.options.find((o) => o.optionId === option.id)?.paramId ?? null}
              groups={[{ items: params.map((x) => ({ value: x.id, label: x.name, disabled: taken.includes(x.id) })) }]}
              onChange={(paramId) => paramId && patch({ ...row, options: [...row.options.filter((o) => o.optionId !== option.id), { optionId: option.id, paramId }] })}
            />
          )
        })}
      </>
    )
  }
  const custom = () => {
    const prm = getParam(product, 'custom')
    const groups = prm?.groups.filter((g) => enabledItems(ix, [g]).length) ?? []
    if (!groups.length) return null
    const row = values.custom?.[0]
    const g = row && groups.find((x) => x.groupId === row.groupId)
    return (
      <>
        <MenuField
          label="Персоналізація"
          value={row ? `${row.groupId}|${row.itemId}` : null}
          none="Без персоналізації"
          groups={workMenu(groups, () => false)}
          onChange={(v) => {
            if (v === null) return set({ custom: [] })
            const [groupId, itemId] = v.split('|')
            set({ custom: [newWork(ix, groups.find((x) => x.groupId === groupId)!, Number(itemId))] })
          }}
        />
        {row && g && workFields(g, row, [], (r) => set({ custom: [r] }))}
      </>
    )
  }
  const post = () => {
    const prm = getParam(product, 'post')
    const groups = prm?.groups.filter((g) => enabledItems(ix, [g]).length) ?? []
    if (!groups.length) return null
    const rows = (values.post ?? []).filter((r) => groups.some((g) => g.groupId === r.groupId))
    const blank = !rows.length || blankPost !== 'closed'
    const field = (i: number) => {
      const row: WorkValue | undefined = rows[i]
      const others = rows.filter((_, k) => k !== i)
      const g = row && groups.find((x) => x.groupId === row.groupId)
      const label = g ? (ix.groups.get(g.groupId)?.name ?? '') : ''
      return (
        <Fragment key={row ? `${i}-${row.groupId}` : 'blank'}>
          <MenuField
            label="Постобробка"
            value={row ? `${row.groupId}|${row.itemId}` : null}
            none="Без обробки"
            groups={workMenu(groups, (x) => !x.repeatable && others.some((o) => o.groupId === x.groupId))}
            open={row ? undefined : blankPost === 'open'}
            onOpenChange={row ? undefined : (o) => setBlankPost((was) => (o ? 'open' : was === 'open' && rows.length ? 'row' : 'closed'))}
            clearLabel={`Прибрати: ${label.toLowerCase()}`}
            onClear={row || rows.length ? () => (row ? set({ post: others }) : setBlankPost('closed')) : undefined}
            onChange={(v) => {
              if (v === null) return row ? set({ post: others }) : setBlankPost('closed')
              const [groupId, itemId] = v.split('|')
              const next = groups.find((x) => x.groupId === groupId)!
              const value = row && row.groupId === groupId ? { ...row, itemId: Number(itemId) } : newWork(ix, next, Number(itemId), others)
              set({ post: row ? rows.map((r, k) => (k === i ? value : r)) : [...rows, value] })
              if (!row) setBlankPost('closed')
            }}
          />
          {row && g && workFields(g, row, others, (r) => set({ post: rows.map((x, k) => (k === i ? r : x)) }))}
        </Fragment>
      )
    }
    return (
      <div className="flex flex-col gap-2.5">
        {rows.map((_, i) => field(i))}
        {blank && field(rows.length)}
        <TextButton plus className="-mt-2" disabled={locked} onClick={() => setBlankPost('open')}>
          Постобробка
        </TextButton>
      </div>
    )
  }

  // ---- booklet
  const binding = () => {
    const prm = getParam(product, 'binding')
    const list = prm?.items.filter((i) => i.enabled) ?? []
    if (!list.length) return null
    const pages = values.parts?.block?.pages ?? 0
    return (
      <MenuField
        label="Скріплення"
        value={values.bindingId != null ? String(values.bindingId) : null}
        groups={[
          {
            items: list.map((i) => {
              const rule = pagesRule(product, i)
              return { value: String(i.itemId), label: ix.items.get(i.itemId)?.name ?? `#${i.itemId}`, disabled: !rule || rule.min > rule.max || nearestPages(pages, rule) === null }
            }),
          },
        ]}
        onChange={(v) => v && onChange(setBinding(product, values, Number(v)))}
      />
    )
  }
  const section = (b: ViewBlock): React.ReactNode => {
    if (b.id === 'whole') {
      const inner = rowsOf(b.blocks ?? [], root)
      return inner.length ? (
        <Section key={b.id} title="Уся брошура">
          {inner}
        </Section>
      ) : null
    }
    if (b.id === 'cover' || b.id === 'block') {
      const sc = partScope(b.id)
      return sc ? (
        <Section key={b.id} title={b.id === 'cover' ? 'Обкладинка' : 'Блок'}>
          {rowsOf(b.blocks ?? [], sc)}
        </Section>
      ) : null
    }
    // inserts: other paper inside the block, none until the manager adds one
    const pp = getParam(product, 'insert')
    if (!pp || !values.parts?.block) return null
    const list = values.inserts ?? []
    const bind = bindingOf(product, values)
    const step = insertStep(bind)
    const places = insertPlaces(values.parts.block.pages, bind)
    return (
      <Fragment key={b.id}>
        {list.map((x, i) => {
          const sc = insertScope(i)!
          const patch = (p: Partial<InsertValues>) => sc.set(p)
          const counts = Array.from({ length: Math.max(1, Math.floor(pp.pages.max / step)) }, (_, k) => (k + 1) * step)
          return (
            <Section key={i} title={list.length > 1 ? `Вставка ${i + 1}` : 'Вставка'} onRemove={locked ? undefined : () => set({ inserts: list.filter((_, k) => k !== i) })}>
              {rowsOf(b.blocks ?? [], sc)}
              <div className="grid grid-cols-2 gap-2">
                <MenuField label="Сторінок" value={String(x.pages)} groups={[{ items: counts.map((c) => ({ value: String(c), label: String(c) })) }]} onChange={(v) => v && patch({ pages: Number(v) })} />
                <MenuField label="Положення" value={String(x.afterPage)} groups={[{ items: places.map((c) => ({ value: String(c), label: `Після стор. ${c}` })) }]} onChange={(v) => v && patch({ afterPage: Number(v) })} />
              </div>
            </Section>
          )
        })}
        <TextButton plus className="-my-1.5 self-start" disabled={locked} onClick={() => set({ inserts: [...list, newInsert(product, values, defaultPart(pp, ix))] })}>
          Вставка
        </TextButton>
      </Fragment>
    )
  }

  /** fields one under another; half + half and wide + narrow share a row, a field without its neighbour takes it all */
  const rowsOf = (blocks: ViewBlock[], sc: Scope): React.ReactNode[] => {
    const shown = blocks.filter((b) => b.visible).flatMap((b) => {
      const node = block(b, sc)
      return node ? [{ b, node }] : []
    })
    const out: React.ReactNode[] = []
    for (let i = 0; i < shown.length; i++) {
      const { b, node } = shown[i]
      const next = shown[i + 1]
      const half = b.width === 'half' && next?.b.width === 'half'
      const wide = b.width === 'wide' && next?.b.width === 'narrow'
      if (half || wide) {
        out.push(
          <div key={b.id} className={cn('grid gap-2', half ? 'grid-cols-2 phone:grid-cols-1' : 'grid-cols-[minmax(0,17fr)_minmax(0,10fr)]')}>
            {node}
            {next.node}
          </div>,
        )
        i++
      } else out.push(<Fragment key={b.id}>{node}</Fragment>)
      if (b.id === 'sheet' || (i > 0 && shown[i].b.id === 'sheet')) out.push(<Fragment key="own-sheet">{ownSheetRow(sc)}</Fragment>)
    }
    return out
  }

  // ---------------------------------------------------------------- numbers and sizes
  const numbers = () => {
    const out: React.ReactNode[] = []
    const s = values.size
    if (size && s)
      for (const k of ['width', 'height', 'diameter', 'radius'] as const)
        if (size.fields[k].enabled)
          out.push(
            <BigNumber
              key={k}
              label={{ width: 'Ширина', height: 'Висота', diameter: 'Діаметр', radius: 'Радіус' }[k]}
              value={s[k]}
              disabled={!size.allowCustom && size.presets.length > 0 && k !== 'radius'}
              invalid={bad(k) || (k !== 'radius' && bad('layout'))}
              onChange={(x) => {
                const next = { ...s, [k]: x }
                const at = size.presets.findIndex((p) => p.width === next.width && p.height === next.height && p.diameter === next.diameter)
                set({ size: { ...next, preset: at >= 0 ? at : null } })
              }}
            />,
          )
    const pages = values.parts?.block?.pages
    const bind = bindingOf(product, values)
    const rule = pagesRule(product, bind)
    if (book && pages !== undefined && rule) {
      const label = 'Стор. блоку'
      out.push(
        bind?.type === 'staple' ? (
          <MenuField key="pages" big label={label} value={String(pages)} groups={[{ items: Array.from({ length: Math.floor((rule.max - rule.min) / rule.multiple) + 1 }, (_, i) => String(rule.min + i * rule.multiple)).map((x) => ({ value: x, label: x })) }]} onChange={(v) => v && onChange(setPages(product, values, Number(v)))} />
        ) : (
          <BigNumber key="pages" label={label} value={pages} invalid={bad('pages')} onChange={(x) => onChange({ ...values, parts: { ...values.parts, block: { ...values.parts!.block!, pages: Math.round(x) } } })} onLeave={() => onChange(setPages(product, values, nearestPages(pages, rule) ?? rule.max))} />
        ),
      )
    }
    const qty = getParam(product, 'quantity')
    // kiss-cut is handed over on whole sheets: when the field is left it shows the quantity of the whole sheets
    if (qty && !getParam(product, 'shirt')) out.push(<BigNumber key="quantity" label="Кількість" value={values.quantity ?? qty.default} settled={pending ? null : calc?.quantity} invalid={bad('quantity')} onChange={(x) => set({ quantity: Math.round(x) })} />)
    const sets = getParam(product, 'sets')
    if (sets) out.push(<BigNumber key="sets" label={book ? 'Тираж' : 'Комплекти'} value={values.sets ?? sets.default} invalid={bad('sets')} onChange={(x) => set({ sets: Math.round(x) })} />)
    return out.length ? (
      <div className="grid gap-2.5" style={{ gridTemplateColumns: `repeat(${out.length === 1 ? 4 : out.length}, minmax(0, 1fr))` }}>
        {out}
      </div>
    ) : null
  }
  const presets = () =>
    size && values.size && size.presets.length ? (
      <div className="-mt-1.5 flex flex-wrap gap-x-4">
        {size.presets.map((p, i) => {
          const s = values.size!
          const on = p.width === s.width && p.height === s.height && p.diameter === s.diameter
          return (
            <TextButton key={i} on={on} aria-pressed={on} onClick={() => set({ size: { preset: i, width: p.width, height: p.height, diameter: p.diameter, radius: p.radius || s.radius } })}>
              {p.name || (p.diameter ? `Ø ${p.diameter}` : `${p.width} × ${p.height}`)}
            </TextButton>
          )
        })}
      </div>
    ) : null

  // ---------------------------------------------------------------- price
  const problem = error ?? calc?.issues[0]?.message ?? (outdated ? 'Розмір змінився, перевірте дизайн' : null)
  const total = calc?.total != null && !error ? Math.max(0, calc.total - discount) : null
  const perItem = total !== null && calc?.perItem != null ? (discount && calc.total ? (calc.perItem * total) / calc.total : calc.perItem) : null
  const price = (
    <div aria-live="polite" aria-busy={pending} className={cn('num flex flex-col text-xs leading-4 text-muted-foreground transition-opacity', site ? 'items-start' : '-mt-1 items-center text-center', pending && 'opacity-60')}>
      <span>Вартість</span>
      <b className="text-3xl leading-[34px] font-bold whitespace-nowrap text-foreground">{total !== null ? formatMoney(total, Number.isInteger(total) ? 0 : 2) : '—'}</b>
      {problem ? <span className="font-sans text-destructive">{problem}</span> : <span className={cn(site && places && 'font-sans')}>{site && places ? (places.length ? `${formatInt(shirtsTotal(values))} шт, ${places.length} ${plural(places.length, ['нанесення', 'нанесення', 'нанесень'])}` : 'без друку') : perItem !== null ? `${formatMoney(perItem)} / шт` : '\u00a0'}</span>}
    </div>
  )

  /** goods and canvases: one button to the editor, files are uploaded there; with a ready design — the quantity and the cart */
  const siteActions = () => {
    if (!designable) return actions
    const ready = Boolean(shirtParam ? places?.length : values.design) && !outdated
    const edit = (
      <Button type="button" variant={ready ? 'outline' : 'default'} className={cn(ready && 'bg-background')} disabled={!scene} onClick={() => setDesigning(true)}>
        {flat && !ready ? <Upload /> : <Pencil />}
        {flat ? (ready || outdated ? 'Змінити макет' : 'Завантажити макет') : ready || outdated ? 'Змінити дизайн' : 'Додати дизайн'}
      </Button>
    )
    if (!ready) return edit
    const one = shirtParam && singleShirt(ix, shirtParam, values.shirt)
    return (
      <div className="flex flex-wrap items-center justify-end gap-2">
        {edit}
        {one && (
          <Field label="Кількість" className="w-[92px]">
            <CountInput label="Кількість" min={1} value={one.quantity} invalid={bad('quantity')} onChange={(q) => one.item && set({ shirt: setSingleShirt(shirtParam, one.item, q) })} />
          </Field>
        )}
        {cart}
      </div>
    )
  }

  const column = (blocks: ViewBlock[]): React.ReactNode[] => {
    const out: React.ReactNode[] = []
    const fields: ViewBlock[] = []
    const flush = () => {
      out.push(...rowsOf(fields.splice(0), root))
    }
    for (const b of blocks.filter((x) => x.visible)) {
      if (FIELD_BLOCKS.has(b.id)) {
        fields.push(b)
        continue
      }
      flush()
      const node = SECTIONS.has(b.id) ? section(b) : other(b.id)
      if (node) out.push(<Fragment key={b.id}>{node}</Fragment>)
    }
    flush()
    return out
  }
  const other = (id: BlockId): React.ReactNode => {
    switch (id) {
      case 'numbers':
        return numbers()
      case 'presets':
        return presets()
      case 'requirements':
        const template = flat && <TemplateButton scene={blank} className="h-7 px-2 text-muted-foreground" />
        return site ? <Requirements lines={lines} open={reqOpen} onToggle={() => setReqOpen(!reqOpen)} action={template} /> : <Requirements lines={lines} action={template} />
      case 'price':
        return site ? (
          <div className="flex items-center justify-between gap-4">
            {price}
            {siteActions()}
          </div>
        ) : showPrices || problem ? (
          price
        ) : null
      case 'productScheme':
        return productPicture()
      case 'sizeTable':
        return shirtParam ? <SizeTable ix={ix} param={shirtParam} values={values} invalid={bad('quantity')} onChange={(shirt) => set({ shirt })} /> : null
      case 'sheetScheme': {
        if (calc?.roll)
          return (
            <div className="mt-2.5 flex flex-col items-center gap-0.5 text-[13px]">
              <RollScheme plan={calc.roll} />
              <span className="h-1.5" />
              <b className="num font-semibold">{Math.min(calc.roll.rows[0].perRow, calc.roll.items)} шт у ряд</b>
              <span className="num text-xs text-muted-foreground">
                Рулон {formatInt(calc.roll.rollW)} мм · відріз {showNum(Math.round(calc.roll.meters * 100) / 100)} м
              </span>
            </div>
          )
        const plans = calc?.sheets.filter((p) => p.cols * p.rows > 0) ?? []
        const many = plans.some((p) => p.title)
        return plans.map((p, i) => (
          <div key={i} className="mt-2.5 flex flex-col items-center gap-0.5 text-[13px]">
            {p.title && <span className="mb-1 text-xs text-muted-foreground">{p.title}</span>}
            <SheetPlanScheme plan={p} width={many ? 112 : 165} maxHeight={many ? 160 : 236} />
            <span className="h-1.5" />
            <PlanCaption plan={p} />
          </div>
        ))
      }
      default:
        return null
    }
  }

  const footer = new Set(view.footer.filter((b) => b.visible).map((b) => b.id))
  const designer = designable && designing && scene && <PrintDesigner scene={scene} product={product} ix={ix} values={values} audience={audience} open onOpenChange={setDesigning} onApply={(next, design) => set({ places: next, design })} onItem={set} />
  // the manager sets the print in the same place where the parameters are
  if (designer && !site) return designer
  const runs = getParam(product, 'quantity')?.multiRun.enabled || getParam(product, 'sets')?.multiRun.enabled
  if (site)
    return (
      <div className="grid grid-cols-2">
        <fieldset disabled={locked} className="m-0 flex min-w-0 flex-col gap-2.5 border-0 p-4">
          {column(view.left)}
        </fieldset>
        <div className="flex min-w-0 flex-col gap-3.5 p-4">{column(view.main)}</div>
        {designer}
      </div>
    )
  return (
    <div className="flex flex-col">
      <div className="grid grid-cols-[minmax(0,35fr)_minmax(0,65fr)] phone:grid-cols-1">
        <fieldset disabled={locked} className="m-0 flex min-w-0 flex-col gap-2.5 border-0 px-4 pt-4 pb-2 phone:px-3">
          {column(view.left)}
        </fieldset>
        <div className={cn('grid min-w-0 items-start gap-5 px-4 pt-4 pb-2 phone:px-3', view.side.some((b) => b.visible) && 'grid-cols-[minmax(0,1fr)_194px] phone:grid-cols-1')}>
          <fieldset disabled={locked} className="m-0 flex min-w-0 flex-col gap-2.5 border-0 p-0">
            {column(view.main)}
          </fieldset>
          <div className="flex min-w-0 flex-col items-center">{column(view.side)}</div>
        </div>
      </div>
      <div data-breakdown className={cn(breakdown && footer.has('breakdown') ? 'bg-muted' : 'phone:sticky phone:bottom-0 phone:z-10 phone:border-t phone:bg-card')}>
        <div className="flex min-h-9 items-center justify-between gap-4 px-4 pt-2 pb-3 phone:flex-wrap phone:gap-2 phone:px-3">
          {footer.has('breakdown') ? (
            <button type="button" aria-expanded={breakdown} onClick={(e) => {
                const card = e.currentTarget.closest('[data-breakdown]')
                setBreakdown(!breakdown)
                // inside an order the panel scrolls: bring the opened list into view
                if (!breakdown) setTimeout(() => card?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 0)
              }} className="inline-flex h-9 cursor-pointer items-center gap-2.5 border-none bg-transparent pr-3 pl-0 text-sm font-medium text-foreground">
              {breakdown ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
              Розрахунок
              {/* on a phone the price card is far above the buttons */}
              {showPrices && typeof calc?.total === 'number' && <span className="num hidden text-base font-semibold phone:inline">{formatMoney(calc.total)}</span>}
            </button>
          ) : (
            <span />
          )}
          <div className="flex items-center gap-2 phone:flex-wrap">
            {before}
            {designable && !shirtParam && !locked && !(filesUploaded && !values.design) && (
              <Button type="button" variant="outline" className="bg-background" disabled={!scene} onClick={() => setDesigning(true)}>
                <Pencil />
                {values.design ? 'Замінити макет' : 'Додати дизайн'}
              </Button>
            )}
            {footer.has('multiRun') && runs && showPrices && !locked && onMultiRun && (
              <Button type="button" variant="outline" className="bg-background" onClick={onMultiRun}>
                <Layers />
                Кілька тиражів
              </Button>
            )}
            {actions}
          </div>
        </div>
        {breakdown && footer.has('breakdown') && calc && <Breakdown calc={calc} values={values} extra={extraRow} showPrices={showPrices} />}
      </div>
    </div>
  )
}

const FIELD_BLOCKS = new Set<BlockId>(['material', 'print', 'sheet', 'cut', 'coating', 'custom', 'post', 'binding', 'fields', 'goods', 'places', 'stretch', 'fixing'])
const SECTIONS = new Set<BlockId>(['cover', 'block', 'inserts', 'whole'])

function Section({ title, onRemove, children }: { title: string; onRemove?: () => void; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2.5">
      <h3 className="m-0 mt-1 -mb-1 flex items-center justify-between text-[13px] leading-[18px] font-semibold">
        {title}
        {onRemove && (
          <button type="button" aria-label={`Прибрати: ${title.toLowerCase()}`} onClick={onRemove} className="grid h-5 w-7 cursor-pointer place-items-center border-none bg-transparent p-0 text-muted-foreground hover:text-foreground">
            <X className="size-4" />
          </button>
        )}
      </h3>
      {children}
    </section>
  )
}

/** «Вимоги до макета» with a copy button; on the site it is folded */
export function Requirements({ lines, open, onToggle, action }: { lines: RequirementLine[]; open?: boolean; onToggle?: () => void; action?: React.ReactNode }) {
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(requirementsText(lines))
      toast.success('Вимоги скопійовано')
    } catch {
      toast.error('Не вдалося скопіювати')
    }
  }
  const button = (
    <button type="button" aria-label="Копіювати вимоги до макета" title="Копіювати" onClick={() => void copy()} className={cn('grid size-7 cursor-pointer place-items-center rounded-md border-none bg-transparent p-0 text-muted-foreground hover:bg-accent hover:text-foreground', !onToggle && '-ml-1.5')}>
      <Copy className="size-4" />
    </button>
  )
  return (
    <div className="text-muted-foreground">
      {onToggle ? (
        <div className="flex items-center gap-1">
          <button type="button" aria-expanded={open} onClick={onToggle} className="inline-flex h-9 cursor-pointer items-center gap-2.5 border-none bg-transparent pr-3 pl-0 text-sm font-medium text-foreground">
            {open ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
            Вимоги до макета
          </button>
          {button}
          {action && <span className="ml-auto">{action}</span>}
        </div>
      ) : (
        <div className="flex min-h-7 items-center gap-1 text-[13px] font-medium">
          {button}
          Вимоги до макета
          {action && <span className="ml-auto">{action}</span>}
        </div>
      )}
      {(!onToggle || open) && (
        <ul className="m-0 mt-0.5 flex list-none flex-col gap-[3px] p-0 text-xs leading-4">
          {lines.map((l) => (
            <li key={l.title} className="relative pl-3.5 before:absolute before:top-1.5 before:left-0.5 before:size-1 before:rounded-full before:bg-muted-foreground">
              <b className="font-medium">{l.title}</b>
              {l.text.startsWith(' ') ? l.text : ` ${l.text}`}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** «Розрахунок» stays open or closed as the person left it */
function useBreakdownOpen(): [boolean, (v: boolean) => void] {
  const key = `xprnt-calc-breakdown-${useAuthStore((s) => s.user?.id) ?? ''}`
  const [open, setOpen] = useState(() => localStorage.getItem(key) === '1')
  return [
    open,
    (v) => {
      localStorage.setItem(key, v ? '1' : '0')
      setOpen(v)
    },
  ]
}
