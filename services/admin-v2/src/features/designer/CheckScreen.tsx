import { ArrowLeft, Check, TriangleAlert } from 'lucide-react'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { cn } from '@/lib/utils'

import { BlankFrame, CanvasFrame, Dimensions, Garment, PrintedArt, PrintShade, PrintTag } from './Art'
import { Caption, IconButton } from './fields'
import { mmTransform, type SideGeometry } from './model/garment'
import { printSize, SIDE_NAME, sizeOf } from './model/labels'
import { type DesignIssue } from './model/objects'
import { SolidThumb } from './SideThumb'
import { Price, PrintList } from './Summary'
import type { DesignObject, DesignSettings, PlaceKey } from './types'
import type { DesignerProduct, DesignerState } from './useDesigner'
import { viewsOf } from './views'
import { useSheet } from './useSheet'

const TEXT: Record<DesignIssue['kind'], { title: (i: DesignIssue) => string; note: string }> = {
  dpi: { title: (i) => `${i.dpi} dpi`, note: 'Зображення може вийти нечітким.' },
  smallText: { title: () => 'замалий текст', note: 'Дрібні літери можуть не надрукуватися.' },
  contrast: { title: () => 'текст зливається з тканиною', note: 'Виберіть інший колір літер.' },
  outside: { title: () => 'за межею поля друку', note: 'Пересуньте або зменшіть.' },
  size: { title: (i) => `не вміщується на ${i.sizes?.join(', ')}`, note: 'Зменшіть або приберіть цей розмір.' },
  tooBig: { title: () => 'більше за одне нанесення', note: 'Зменшіть до межі друку за один раз.' },
  crowded: { title: () => 'напис не вміщується', note: 'Збільшіть коло або зменшіть літери.' },
  face: { title: () => 'лишаються білі краї', note: 'Зображення не закриває лицеву сторону.' },
  folds: { title: () => 'білі боки', note: 'Зображення не закриває підворот.' },
  bleed: { title: () => 'фон не доходить до вильотів', note: 'Після порізки може лишитися біла смужка.' },
  safe: { title: () => 'текст за безпечним полем', note: 'Може зрізатися під час порізки.' },
  gap: { title: (i) => `замалий проміжок: ${i.gap?.now} мм`, note: 'Розсуньте наліпки.' },
  margin: { title: () => 'наліпка біля краю аркуша', note: 'Пересуньте в безпечне поле.' },
}

/** Pd-Shirt-Check: every side with a print, warnings, the agreement */
export function CheckScreen({ d, settings, target, onBack, onEdit, onDone }: { d: DesignerState; settings: DesignSettings; target: DesignerProduct; onBack: () => void; onEdit: (k: PlaceKey, objectId?: string) => void; onDone: () => void }) {
  const [agreed, setAgreed] = useState(false)
  const printed = d.keys.filter((k) => d.sides[k]?.length)
  const blank = d.keys.filter((k) => !d.sides[k]?.length)
  const solid = d.geometry.get('wrap') ?? d.geometry.get('face')
  const blocked = d.issues.some((i) => i.blocking)
  return (
    <div className="grid h-full grid-rows-[64px_minmax(0,1fr)] bg-background phone:flex phone:flex-col phone:overflow-y-auto">
      <header className="flex items-center gap-3 border-b pr-6 pl-4 phone:min-h-16 phone:flex-none phone:pl-2">
        <IconButton label="Назад до редактора" onClick={onBack}>
          <ArrowLeft />
        </IconButton>
        <h1 className="m-0 text-lg leading-6 font-semibold">Перевірка дизайну</h1>
      </header>
      <div className="grid min-h-0 grid-cols-[minmax(0,1fr)_320px] phone:flex phone:flex-none phone:flex-col">
        <main className="flex min-h-0 flex-col bg-muted">
          <div className={cn('grid min-h-0 flex-1 gap-4 p-6 phone:flex phone:flex-col phone:p-3', printed.length === 2 && 'grid-cols-[1.35fr_1fr]', printed.length > 2 && 'grid-cols-2 grid-rows-2')}>
            {printed.map((k) => {
              const g = d.geometry.get(k)!
              const { x, y, w, h } = g.view
              const prints = d.prints.filter((p) => p.key === k)
              return (
                <section key={k} aria-label={SIDE_NAME[k]} className="flex min-h-0 min-w-0 flex-col rounded-lg border bg-foreground/3">
                  <div className="flex items-center gap-3 py-3 pr-3 pl-4">
                    <b className="font-semibold">{SIDE_NAME[k]}</b>
                    <span className="num text-muted-foreground">{printSize(d.sides[k], g, settings.joinMm)}</span>
                    <Button variant="ghost" size="sm" className="ml-auto" onClick={() => onEdit(k)}>
                      Змінити
                    </Button>
                  </div>
                  <div className="min-h-0 flex-1 px-4 pb-4 phone:h-[50dvh] phone:flex-none">
                    <svg viewBox={`${x} ${y} ${w} ${h}`} role="img" aria-label={`${SIDE_NAME[k]}: друк ${printSize(d.sides[k], g, settings.joinMm)}`} className="block size-full">
                      <Garment g={g} />
                      <g transform={mmTransform(g)}>
                        <PrintedArt g={g} objects={d.sides[k]!} settings={settings} edges={d.edges} />
                        {g.canvas && <CanvasFrame g={g} />}
                        {g.blank && <BlankFrame g={g} objects={d.sides[k]!} issues={d.issues} />}
                      </g>
                      <PrintShade g={g} objects={d.sides[k]!} />
                      {!g.sheet && prints.length === 1 && <Dimensions g={g} b={prints[0].rect} font={printed.length > 2 ? 24 : printed.length === 2 ? 19 : 15} />}
                      {prints.length > 1 && prints.map((p, i) => <PrintTag key={i} g={g} rect={p.rect} text={`${i + 1} · ${sizeOf(p.rect)}`} />)}
                    </svg>
                  </div>
                </section>
              )
            })}
          </div>
          {solid && <Turned g={solid} d={d} settings={settings} />}
          {blank.length > 0 && <p className="m-0 px-6 pb-6 text-muted-foreground">Без друку: {blank.map((k) => SIDE_NAME[k].toLowerCase()).join(', ')}</p>}
        </main>
        <aside className="flex min-h-0 flex-col gap-3.5 overflow-y-auto border-l px-4 py-5 phone:overflow-visible phone:border-l-0">
          <div>
            <Caption>{{ shirt: 'Футболка', cup: 'Чашка', canvas: 'Полотно', sheet: 'Виріб' }[target.scene.kind]}</Caption>
            <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
              {target.facts.map(([k, v]) => (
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
            <PrintList d={d} />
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

/** a cup from three sides, a canvas on the wall */
function Turned({ g, d, settings }: { g: SideGeometry; d: DesignerState; settings: DesignSettings }) {
  const sheet = useSheet(g, d.sides[g.key] ?? NOTHING, d.edges, settings, 700)
  return (
    <div className="flex justify-center gap-10 px-6 pb-6">
      {viewsOf(g)
        .filter((v) => g.cup || v.solid)
        .map((v) => (
          <figure key={v.id} className="m-0 flex flex-col items-center gap-1 text-[13px] text-muted-foreground">
            <SolidThumb g={g} sheet={sheet} yaw={v.yaw} size={150} />
            <figcaption>{v.title}</figcaption>
          </figure>
        ))}
    </div>
  )
}
const NOTHING: DesignObject[] = []
