/** Where the calculator opens Product Designer: on the whole screen for the site, in place of the parameters for the manager. */
import { Dialog as DialogPrimitive } from 'radix-ui'
import { lazy, Suspense, useMemo } from 'react'

import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'

import { nameInGroup, pickVariant, setSingleShirt, shortNames, singleShirt, valuesOf } from '../model/goods'
import { getParam } from '../model/params'
import { cupOf, sceneTitle } from '../model/places'
import { type SourceIndex, variantItems } from '../model/sources'
import type { Audience, CalcValues, DesignRef, DesignScene, PlaceValue, Product, SourceItem, VariantsParam } from '../types'
import { MenuField } from './controls'

const Designer = lazy(() => import('@/features/designer/Designer'))

export interface PrintDesignerProps {
  product: Pick<Product, 'params' | 'templateKey' | 'tech'>
  ix: SourceIndex
  values: CalcValues
  scene: DesignScene
  audience: Audience
  open: boolean
  onOpenChange: (open: boolean) => void
  onApply: (places: PlaceValue[], design: DesignRef | null) => void
  /** «Змінити виріб»: the same design on another model, colour or size */
  onItem: (p: Pick<CalcValues, 'shirt' | 'cup'>) => void
}

export function PrintDesigner({ product, ix, values, scene, audience, open, onOpenChange, onApply, onItem }: PrintDesignerProps) {
  const site = audience === 'site'
  const shirt = getParam(product, 'shirt')
  const cup = getParam(product, 'cup')
  const param = shirt ?? cup
  const item = shirt ? singleShirt(ix, shirt, values.shirt).item : cupOf(values, ix)
  const target = useMemo(
    () => ({
      // the calculator passes the whole product, unsaved changes of the constructor included
      product: product as Product,
      values,
      audience,
      title: sceneTitle(product, values, ix, scene),
      scene,
      facts: factsOf(product, values, ix, item),
    }),
    [product, scene, item, ix, values, audience],
  )
  const pick = (i: SourceItem) => onItem(shirt ? { shirt: setSingleShirt(shirt, i, singleShirt(ix, shirt, values.shirt).quantity) } : { cup: { groupId: i.groupId, itemId: i.id } })

  const close = () => onOpenChange(false)
  const editor = (
    <Suspense fallback={null}>
      <Designer
        target={target}
        design={values.design ?? null}
        places={values.places ?? []}
        productMenu={site && param && item && <ProductMenu ix={ix} param={param} item={item} groups={!shirt} onPick={pick} />}
        onClose={close}
        onDone={(r) => {
          onApply(r.places, r.design)
          close()
        }}
      />
    </Suspense>
  )
  if (!open) return null
  if (!site) return <div className="h-[clamp(440px,calc(100vh-452px),600px)] phone:h-[calc(100dvh-200px)]">{editor}</div>
  return (
    <DialogPrimitive.Root open onOpenChange={(o) => !o && close()}>
      <DialogPrimitive.Portal>
        {/* Esc belongs to the editor: it takes the selection off, the draft must not close by accident */}
        <DialogPrimitive.Content className="fixed inset-0 z-50 bg-background outline-none" aria-describedby={undefined} onEscapeKeyDown={(e) => e.preventDefault()}>
          <DialogPrimitive.Title className="sr-only">Редактор дизайну</DialogPrimitive.Title>
          {editor}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}

/** «Модель · Класична», … for the check before the order */
function factsOf(product: Pick<Product, 'params'>, v: CalcValues, ix: SourceIndex, item: SourceItem | undefined): [string, string][] {
  const param = getParam(product, 'shirt') ?? getParam(product, 'cup')
  const out: [string, string][] = []
  if (getParam(product, 'cup') && item) out.push([param!.groupFieldName || 'Група', groupNames(ix, param!).find((g) => g.value === item.groupId)?.label ?? ''])
  for (const a of param?.attributes ?? []) if (item?.attributes[a.key]) out.push([a.key, item.attributes[a.key]])
  if (getParam(product, 'stretch')) {
    out.push(['Розмір', `${v.size?.width} × ${v.size?.height} мм`], ['Матеріал', ix.items.get(v.materialId ?? -1)?.name ?? ''], ['Натяжка', v.stretch ? 'З натяжкою' : 'Без натяжки'])
    if (v.stretch && v.frameId != null) out.push(['Підрамник', nameInGroup(ix, v.frameId)])
  } else {
    if (getParam(product, 'size') && !param && v.size) {
      out.push(['Розмір', v.size.diameter ? `Ø ${v.size.diameter} мм` : `${v.size.width} × ${v.size.height} мм`], ['Матеріал', ix.items.get(v.materialId ?? -1)?.name ?? ''])
    }
    if (v.printKey) out.push(['Друк', v.printKey])
  }
  return out.filter(([, value]) => value)
}
const groupNames = (ix: SourceIndex, param: VariantsParam) => {
  const names = shortNames(param.groups.map((g) => ix.groups.get(g.groupId)?.name ?? ''))
  return param.groups.map((g, i) => ({ value: g.groupId, label: names[i] }))
}

function ProductMenu({ ix, param, item, groups, onPick }: { ix: SourceIndex; param: VariantsParam; item: SourceItem; /** cups: a volume is a group */ groups: boolean; onPick: (i: SourceItem) => void }) {
  const items = variantItems(ix, param)
  const all = groups ? items.filter((i) => i.groupId === item.groupId) : items
  const order = param.attributes.map((a) => a.key)
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost">Змінити виріб</Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="flex w-[280px] flex-col gap-2.5" style={{ '--field-bg': 'var(--popover)' } as React.CSSProperties}>
        {groups && param.groups.length > 1 && (
          <MenuField
            label={param.groupFieldName || 'Група'}
            value={item.groupId}
            groups={[{ items: groupNames(ix, param) }]}
            onChange={(g) => {
              const next = items.filter((i) => i.groupId === g)
              const same = next.find((i) => order.every((k) => i.attributes[k] === item.attributes[k])) ?? next[0]
              if (same) onPick(same)
            }}
          />
        )}
        {order.map((key) => (
          <MenuField
            key={key}
            label={key}
            value={item.attributes[key] ?? null}
            groups={[{ items: valuesOf(ix, param, all, key).map((v) => ({ value: v, label: v })) }]}
            onChange={(v) => {
              const next = v && pickVariant(all, order, item.attributes, key, v)
              if (next) onPick(next)
            }}
          />
        ))}
      </PopoverContent>
    </Popover>
  )
}
