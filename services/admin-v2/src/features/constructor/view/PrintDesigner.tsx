/** Where the calculator opens Product Designer: on the whole screen for the site, in place of the parameters for the manager. */
import { Dialog as DialogPrimitive } from 'radix-ui'
import { lazy, Suspense, useMemo } from 'react'

import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'

import { colorKeyOf, colorsOf, pickVariant, setSingleShirt, type ShirtValue, singleShirt, valuesOf } from '../model/goods'
import { getParam } from '../model/params'
import { type SourceIndex, variantItems } from '../model/sources'
import type { Audience, CalcValues, DesignRef, PlaceValue, Product, SourceItem, VariantsParam } from '../types'
import { MenuField } from './controls'

const Designer = lazy(() => import('@/features/designer/Designer'))

export interface PrintDesignerProps {
  product: Pick<Product, 'params' | 'templateKey' | 'tech'>
  ix: SourceIndex
  values: CalcValues
  audience: Audience
  open: boolean
  onOpenChange: (open: boolean) => void
  onApply: (places: PlaceValue[], design: DesignRef | null) => void
  /** «Змінити виріб»: the same design on another model, colour or size */
  onShirt: (shirt: ShirtValue) => void
}

export function PrintDesigner({ product, ix, values, audience, open, onOpenChange, onApply, onShirt }: PrintDesignerProps) {
  const site = audience === 'site'
  const param = getParam(product, 'shirt')
  const item = param && singleShirt(ix, param, values.shirt).item
  const target = useMemo(() => {
    const sizeKey = param?.attributes.find((a) => a.placement === 'columns')?.key
    const colorKey = param && colorKeyOf(ix, param)
    const color = colorKey ? (values.shirt?.choice[colorKey] ?? item?.attributes[colorKey] ?? null) : null
    return {
      // the calculator passes the whole product, unsaved changes of the constructor included
      product: product as Product,
      values,
      audience,
      title: item?.name ?? '',
      size: (sizeKey && item?.attributes[sizeKey]) || null,
      item: item ? { groupId: item.groupId, attributes: item.attributes } : null,
      fill: (param && colorsOf(ix, param).find((c) => c.name === color)?.hex) ?? '#ffffff',
      facts: [...(param?.attributes.flatMap((a): [string, string][] => (item?.attributes[a.key] ? [[a.key, item.attributes[a.key]]] : [])) ?? []), ...(values.printKey ? [['Друк', values.printKey] as [string, string]] : [])],
    }
  }, [product, param, item, ix, values, audience])
  const sizes = useMemo(() => {
    const key = param?.attributes.find((a) => a.placement === 'columns')?.key
    if (!param || !key) return []
    const ordered = variantItems(ix, param).filter((i) => (values.shirt?.cells[String(i.id)] ?? 0) > 0)
    return valuesOf(ix, param, ordered, key)
  }, [param, ix, values.shirt])

  const close = () => onOpenChange(false)
  const editor = (
    <Suspense fallback={null}>
      <Designer
        target={target}
        designId={values.design?.id ?? null}
        places={values.places ?? []}
        sizes={sizes}
        productMenu={site && param && item && <ProductMenu ix={ix} param={param} item={item} onPick={(i) => onShirt(setSingleShirt(param, i, singleShirt(ix, param, values.shirt).quantity))} />}
        onClose={close}
        onDone={(r) => {
          onApply(r.places, r.design)
          close()
        }}
      />
    </Suspense>
  )
  if (!open) return null
  if (!site) return <div className="h-[clamp(440px,calc(100vh-452px),600px)]">{editor}</div>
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

function ProductMenu({ ix, param, item, onPick }: { ix: SourceIndex; param: VariantsParam; item: SourceItem; onPick: (i: SourceItem) => void }) {
  const all = variantItems(ix, param)
  const order = param.attributes.map((a) => a.key)
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost">Змінити виріб</Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="flex w-[280px] flex-col gap-2.5" style={{ '--field-bg': 'var(--popover)' } as React.CSSProperties}>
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
