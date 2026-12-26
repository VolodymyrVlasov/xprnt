/**
 * Where the calculator opens the design editor. For now it is a plain dialog with the places and sizes of a T-shirt print;
 * Product Designer (features/designer) replaces the content of this file, the props stay.
 */
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog'

import { NumInput } from '../editor/panels/chrome'
import { getParam, PLACE_LABEL } from '../model/params'
import type { SourceIndex } from '../model/sources'
import type { Audience, CalcValues, DesignRef, PlaceItem, PlaceValue, Product } from '../types'

export interface PrintDesignerProps {
  product: Pick<Product, 'params' | 'templateKey' | 'tech'>
  ix: SourceIndex
  values: CalcValues
  audience: Audience
  open: boolean
  onOpenChange: (open: boolean) => void
  onApply: (places: PlaceValue[], design: DesignRef | null) => void
}

export function PrintDesigner(props: PrintDesignerProps) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="w-[520px] sm:max-w-[520px]" showCloseButton={false}>
        <PlacesForm {...props} />
      </DialogContent>
    </Dialog>
  )
}

function PlacesForm({ product, values, onOpenChange, onApply }: PrintDesignerProps) {
  const prm = getParam(product, 'places')
  const [places, setPlaces] = useState<PlaceValue[]>(values.places ?? [])
  const items = prm?.items.filter((i) => i.enabled) ?? []
  const first = (i: PlaceItem): PlaceValue => {
    const p = prm?.presets.find((x) => x.width <= i.maxWidth && x.height <= i.maxHeight)
    return { key: i.key, width: p?.width ?? i.maxWidth, height: p?.height ?? i.maxHeight }
  }
  const tooBig = (x: PlaceValue, i: PlaceItem) => !(x.width > 0 && x.height > 0 && x.width <= i.maxWidth && x.height <= i.maxHeight)
  const invalid = items.some((i) => places.some((x) => x.key === i.key && tooBig(x, i)))
  return (
    <>
      <DialogTitle className="text-xl leading-7">Друк на футболці</DialogTitle>
      <DialogDescription>Тимчасове вікно: згодом тут буде редактор дизайну.</DialogDescription>
      <div className="flex flex-col gap-3">
        {items.map((i) => {
          const v = places.find((x) => x.key === i.key)
          const patch = (p: Partial<PlaceValue>) => setPlaces(places.map((x) => (x.key === i.key ? { ...x, ...p } : x)))
          return (
            <div key={i.key} className="grid min-h-10 grid-cols-[150px_1fr_1fr] items-center gap-2">
              <label className="flex cursor-pointer items-center gap-2 text-sm">
                <Checkbox checked={Boolean(v)} onCheckedChange={(on) => setPlaces(on ? items.flatMap((x) => (x.key === i.key ? [first(i)] : (places.find((p) => p.key === x.key) ?? []))) : places.filter((x) => x.key !== i.key))} />
                {PLACE_LABEL[i.key]}
              </label>
              {v ? (
                <>
                  <NumInput label="Ширина" unit="мм" value={v.width} invalid={v.width > i.maxWidth} onChange={(width) => patch({ width })} />
                  <NumInput label="Висота" unit="мм" value={v.height} invalid={v.height > i.maxHeight} onChange={(height) => patch({ height })} />
                </>
              ) : (
                <span className="num col-span-2 text-sm text-muted-foreground">
                  до {i.maxWidth} × {i.maxHeight} мм
                </span>
              )}
            </div>
          )
        })}
      </div>
      <DialogFooter>
        <Button variant="ghost" onClick={() => onOpenChange(false)}>
          Скасувати
        </Button>
        <Button
          disabled={invalid}
          onClick={() => {
            onApply(places, null)
            onOpenChange(false)
          }}
        >
          Готово
        </Button>
      </DialogFooter>
    </>
  )
}
