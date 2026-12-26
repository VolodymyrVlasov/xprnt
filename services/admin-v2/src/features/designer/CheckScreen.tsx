import { ArrowLeft, Check, TriangleAlert } from 'lucide-react'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { cn } from '@/lib/utils'

import { Dimensions, Garment, Objects } from './Art'
import { Caption, IconButton } from './fields'
import { mmTransform } from './model/garment'
import { printSize, SIDE_NAME } from './model/labels'
import { type DesignIssue, sideBounds } from './model/objects'
import { Price, PrintList } from './Summary'
import type { DesignSettings, PlaceKey } from './types'
import type { DesignerProduct, DesignerState } from './useDesigner'

const TEXT: Record<DesignIssue['kind'], { title: (i: DesignIssue) => string; note: string }> = {
  dpi: { title: (i) => `${i.dpi} dpi`, note: 'Зображення може вийти нечітким.' },
  smallText: { title: () => 'замалий текст', note: 'Дрібні літери можуть не надрукуватися.' },
  outside: { title: () => 'за межею друку', note: 'Частину малюнка буде обрізано.' },
}

/** Pd-Shirt-Check: every side with a print, warnings, the agreement */
export function CheckScreen({ d, settings, target, onBack, onEdit, onDone }: { d: DesignerState; settings: DesignSettings; target: DesignerProduct; onBack: () => void; onEdit: (k: PlaceKey, objectId?: string) => void; onDone: () => void }) {
  const [agreed, setAgreed] = useState(false)
  const printed = d.keys.filter((k) => d.sides[k]?.length)
  const blank = d.keys.filter((k) => !d.sides[k]?.length)
  const blocked = d.issues.some((i) => i.blocking)
  const { choice } = target.values.shirt ?? {}
  const facts = [...Object.entries(choice ?? {}).filter(([k, v]) => v && k !== 'Розмір'), ...(target.size ? [['Розмір', target.size]] : []), ...(target.values.printKey ? [['Друк', target.values.printKey]] : [])]
  return (
    <div className="grid h-full grid-rows-[64px_minmax(0,1fr)] bg-background">
      <header className="flex items-center gap-3 border-b pr-6 pl-4">
        <IconButton label="Назад до редактора" onClick={onBack}>
          <ArrowLeft />
        </IconButton>
        <h1 className="m-0 text-lg leading-6 font-semibold">Перевірка дизайну</h1>
      </header>
      <div className="grid min-h-0 grid-cols-[minmax(0,1fr)_320px]">
        <main className="flex min-h-0 flex-col bg-muted">
          <div className={cn('grid min-h-0 flex-1 gap-4 p-6', printed.length === 2 && 'grid-cols-[1.35fr_1fr]', printed.length > 2 && 'grid-cols-2 grid-rows-2')}>
            {printed.map((k) => {
              const g = d.geometry.get(k)!
              const { x, y, w, h } = g.view
              return (
                <section key={k} aria-label={SIDE_NAME[k]} className="flex min-h-0 min-w-0 flex-col rounded-lg border bg-foreground/3">
                  <div className="flex items-center gap-3 py-3 pr-3 pl-4">
                    <b className="font-semibold">{SIDE_NAME[k]}</b>
                    <span className="num text-muted-foreground">{printSize(d.sides[k])}</span>
                    <Button variant="ghost" size="sm" className="ml-auto" onClick={() => onEdit(k)}>
                      Змінити
                    </Button>
                  </div>
                  <div className="min-h-0 flex-1 px-4 pb-4">
                    <svg viewBox={`${x} ${y} ${w} ${h}`} role="img" aria-label={`${SIDE_NAME[k]}: друк ${printSize(d.sides[k])}`} className="block size-full">
                      <Garment g={g} fill={target.fill} />
                      <g transform={mmTransform(g)}>
                        <Objects objects={d.sides[k]!} settings={settings} />
                      </g>
                      <Dimensions g={g} fill={target.fill} b={sideBounds(d.sides[k])!} font={printed.length > 2 ? 24 : printed.length === 2 ? 19 : 15} />
                    </svg>
                  </div>
                </section>
              )
            })}
          </div>
          {blank.length > 0 && <p className="m-0 px-6 pb-6 text-muted-foreground">Без друку: {blank.map((k) => SIDE_NAME[k].toLowerCase()).join(', ')}</p>}
        </main>
        <aside className="flex min-h-0 flex-col gap-3.5 overflow-y-auto border-l px-4 py-5">
          <div>
            <Caption>Футболка</Caption>
            <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
              {facts.map(([k, v]) => (
                <li key={k} className="flex justify-between gap-3">
                  <span className="text-muted-foreground">{k}</span>
                  <span>{v}</span>
                </li>
              ))}
            </ul>
          </div>
          {d.issues.map((i) => (
            <div key={i.objectId + i.kind} className={cn('flex gap-2.5 rounded-lg p-3 text-[13px]', i.blocking ? 'bg-destructive-soft' : 'bg-warning-soft')}>
              <TriangleAlert className={cn('mt-0.5 size-4 flex-none', i.blocking ? 'text-destructive' : 'text-warning')} />
              <div>
                <b className="block font-semibold">
                  {SIDE_NAME[i.side]}: {TEXT[i.kind].title(i)}
                </b>
                <span className="block">{TEXT[i.kind].note}</span>
                <button type="button" className="mt-1 cursor-pointer border-none bg-transparent p-0 font-medium text-primary" onClick={() => onEdit(i.side, i.objectId)}>
                  Виправити
                </button>
              </div>
            </div>
          ))}
          <div className="mt-auto flex flex-col gap-3">
            <PrintList places={d.places} />
            <Price calc={d.calc} />
            <label className="flex cursor-pointer items-center gap-2.5 text-[13px]">
              <Checkbox checked={agreed} onCheckedChange={(v) => setAgreed(v === true)} />
              Тексти й положення перевірено
            </label>
            <Button className="h-11 w-full" disabled={!agreed || blocked || !d.places.length} onClick={onDone}>
              <Check />
              Підтвердити дизайн
            </Button>
          </div>
        </aside>
      </div>
    </div>
  )
}
