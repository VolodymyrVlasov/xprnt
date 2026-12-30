/** The right column of the site editor: properties of the selected object and the two effects of an image. */
import { AlignCenter, AlignLeft, AlignRight, Check, Copy, Eraser, Grip, LoaderCircle, SlidersHorizontal, Sparkles, Trash2, TriangleAlert, Undo2 } from 'lucide-react'

import { Segmented } from '@/components/shared/Segmented'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Select, SelectContent, SelectItem, SelectTrigger } from '@/components/ui/select'
import { limitText } from '@/features/constructor/model/places'
import { ParamFields } from '@/features/modules/ParamFields'
import { BACKGROUND_ID, type DesignEffect, HALFTONE_ID, type ModuleValues } from '@/features/modules/types'
import { inputClass } from '@/lib/fieldStyles'
import { cn } from '@/lib/utils'

import { ColorField, IconButton, NumField, QuickButtons, SizeFields } from './fields'
import { squared, STICKER_RADIUS, type Sticker, isSticker } from './model/blank'
import type { SideGeometry } from './model/garment'
import { topLabel } from './model/labels'
import { activeSnap, boundsOf, dpiOf, objectName, offsets, placeBounds, resizeObject, type DesignIssue, snapLabel, snapsOf, snapTo } from './model/objects'
import { comfortCircle, fontOf, MAX_BEND, retext, type TextPatch } from './model/text'
import type { CanvasEdges, DesignObject, DesignSettings, Halftone, ImageObject, TextAlign, TextObject } from './types'

interface PanelProps<T extends DesignObject> {
  o: T
  g: SideGeometry
  settings: DesignSettings
  onChange: (o: DesignObject, key: string) => void
}

export function ObjectHead({ o, title, onCopy, onRemove }: { o: DesignObject; title?: string | null; onCopy?: () => void; onRemove?: () => void }) {
  return (
    <div className="flex items-center gap-0.5">
      <b className="min-w-0 flex-1 truncate font-semibold">{title ?? (o.type === 'text' ? 'Текст' : objectName(o))}</b>
      {onCopy && (
        <IconButton label="Копіювати" onClick={onCopy}>
          <Copy />
        </IconButton>
      )}
      {onRemove && (
        <IconButton label="Видалити" onClick={onRemove}>
          <Trash2 />
        </IconButton>
      )}
    </div>
  )
}

/** size, distances and angle: the same value as dragging */
export function GeometryFields({ o, g, onChange, angle = true }: Omit<PanelProps<DesignObject>, 'settings'> & { angle?: boolean }) {
  const off = offsets(boundsOf(o), g)
  const locked = o.type === 'text' || (o.type === 'image' && o.keepRatio)
  return (
    <>
      <SizeFields w={o.w} h={o.h} locked={locked} onLock={o.type === 'image' ? () => onChange({ ...o, keepRatio: !o.keepRatio }, 'lock') : undefined} onChange={(p) => onChange(resizeObject(o, p), `size-${o.id}`)} />
      <div className="grid grid-cols-2 gap-2">
        {g.kind === 'sleeve' ? (
          <NumField label="Від низу рукава" value={off.bottom} onChange={(v) => onChange(placeBounds(o, { top: g.bottomMm - v - boundsOf(o).h }), `top-${o.id}`)} />
        ) : (
          <NumField label={topLabel(g)} value={off.top} onChange={(top) => onChange(placeBounds(o, { top }), `top-${o.id}`)} />
        )}
        {g.measured && <NumField label="Від лівого краю" value={off.left} onChange={(v) => onChange(placeBounds(o, { left: v - g.widthMm / 2 }), `left-${o.id}`)} />}
      </div>
      {angle && (
        <div className="grid grid-cols-2 gap-2">
          <AngleField o={o} onChange={onChange} />
        </div>
      )}
    </>
  )
}

const AngleField = ({ o, onChange }: { o: DesignObject; onChange: (o: DesignObject, key: string) => void }) => <NumField label="Кут" unit="°" min={-360} max={360} value={o.rot} onChange={(rot) => onChange({ ...o, rot }, `rot-${o.id}`)} />

export function Snaps({ objects, g, onChange }: { objects: DesignObject[]; g: SideGeometry; onChange: (o: DesignObject[]) => void }) {
  const keys = snapsOf(g, objects.every((o) => o.type === 'text'))
  return <QuickButtons label="Швидкі положення" items={keys.map((value) => ({ value, label: snapLabel(value, g) }))} on={activeSnap(objects, g)} onPick={(k) => onChange(snapTo(objects, k, g))} />
}

/** what can be put right with one press */
export interface Fixes {
  inside?: () => void
  shrink?: () => void
  widen?: (diameterMm: number) => void
  cover?: () => void
  mirror?: () => void
}
const issueText = (i: DesignIssue): string =>
  ({
    dpi: `${i.fair ? 'Середня' : 'Низька'} якість: ${i.dpi} dpi`,
    outside: 'За межею поля друку',
    size: `Не вміщується на ${i.sizes?.join(', ')}`,
    tooBig: i.limit ? `Більше за одне нанесення: найбільше ${limitText(i.limit)}` : '',
    crowded: i.diameterMm ? 'Напис не вміщується в коло' : 'Напис не вміщується на дузі',
    contrast: 'Текст зливається з тканиною',
    smallText: 'Замалий текст для друку',
    face: 'Лишаються білі краї',
    folds: 'Зображення не закриває підворот',
    bleed: 'Фон не доходить до краю вильотів',
    safe: 'Текст за безпечним полем',
    gap: i.gap ? `Замалий проміжок: ${i.gap.now} мм. До «${i.gap.with}» потрібно щонайменше ${i.gap.min} мм` : '',
    margin: 'Наліпка надто близько до краю аркуша',
  })[i.kind]

export function Issues({ issues, fixes = {} }: { issues: DesignIssue[]; fixes?: Fixes }) {
  return issues.map((i) => {
    const fix: [string, () => void] | null =
      i.kind === 'outside' && fixes.inside
        ? ['Повернути в поле', fixes.inside]
        : i.kind === 'tooBig' && fixes.shrink
        ? ['Зменшити', fixes.shrink]
        : i.kind === 'crowded' && i.diameterMm && fixes.widen
          ? [`Діаметр ${i.diameterMm} мм`, () => fixes.widen!(i.diameterMm!)]
          : (i.kind === 'face' || i.kind === 'bleed') && fixes.cover
            ? ['Заповнити', fixes.cover]
            : i.kind === 'folds' && fixes.mirror
              ? ['Віддзеркалити краї', fixes.mirror]
              : null
    return (
      <div key={i.kind} className="flex items-start gap-2 text-[13px]">
        <TriangleAlert className={cn('mt-0.5 size-4 flex-none', i.blocking ? 'text-destructive' : 'text-warning')} />
        <span className="num">
          {issueText(i)}
          {fix && (
            <button type="button" className="ml-2 cursor-pointer border-none bg-transparent p-0 font-medium text-primary" onClick={fix[1]}>
              {fix[0]}
            </button>
          )}
        </span>
      </div>
    )
  })
}

/** the contour, the size and the place of one sticker of a pack */
function StickerFields({ o, g, onChange }: Omit<PanelProps<Sticker>, 'settings'>) {
  const off = offsets(boundsOf(o), g)
  const circle = o.cut.shape === 'circle'
  const set = (next: Sticker, key: string) => onChange(next, `${key}-${o.id}`)
  return (
    <>
      <Field plain label="Контур">
        <Segmented
          ariaLabel="Контур"
          className={SEG}
          value={o.cut.shape}
          onChange={(shape) => set(squared({ ...o, cut: { ...o.cut, shape } }), 'shape')}
          options={[
            { value: 'rect', label: 'Прямий' },
            { value: 'round', label: 'Заокругл.' },
            { value: 'circle', label: 'Круг' },
          ]}
        />
      </Field>
      <div className="grid grid-cols-2 gap-2">
        {circle ? (
          <NumField label="Діаметр" min={5} max={2000} value={o.w} onChange={(d) => set({ ...o, w: d, h: d }, 'size')} />
        ) : (
          <>
            <NumField label="Ширина" min={5} max={2000} value={o.w} onChange={(w) => set({ ...o, w }, 'size')} />
            <NumField label="Висота" min={5} max={2000} value={o.h} onChange={(h) => set({ ...o, h }, 'size')} />
          </>
        )}
        {o.cut.shape === 'round' && <NumField label="Радіус" min={0.5} max={1000} digits={1} value={o.cut.radius || STICKER_RADIUS} onChange={(radius) => set({ ...o, cut: { ...o.cut, radius } }, 'radius')} />}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <NumField label="Від лівого краю" value={off.left} onChange={(v) => set(placeBounds(o, { left: v - g.widthMm / 2 }), 'left')} />
        <NumField label="Від верху" value={off.top} onChange={(top) => set(placeBounds(o, { top }), 'top')} />
      </div>
    </>
  )
}

/** «Краї» of a stretched canvas */
export function EdgesField({ value, colors, any, onChange }: { value: CanvasEdges | undefined; colors: string[]; any: boolean; onChange: (e: CanvasEdges) => void }) {
  const mode = value?.mode ?? 'image'
  return (
    <div className="flex flex-col gap-2">
      <Field plain label="Краї">
        <Segmented
          ariaLabel="Краї"
          className={SEG}
          value={mode}
          onChange={(m) => onChange(m === 'color' ? { mode: m, color: colors[0] } : { mode: m })}
          options={[
            { value: 'image', label: 'Малюнок' },
            { value: 'mirror', label: 'Дзеркало' },
            { value: 'color', label: 'Колір' },
          ]}
        />
      </Field>
      {value?.mode === 'color' && <ColorField colors={colors} any={any} value={value.color} onChange={(color) => onChange({ mode: 'color', color })} />}
    </div>
  )
}
const SEG = 'flex w-full [&>button]:flex-1 [&>button]:justify-center'

export function ImagePanel({ o, g, settings, onChange, issues, fixes, busy, onCut, onDots, onModule }: PanelProps<ImageObject> & { issues: DesignIssue[]; fixes: Fixes; busy: string | null; onCut: () => void; onDots: () => void; onModule: (e: DesignEffect) => void }) {
  const dpi = dpiOf(o)
  const good = dpi !== null && !o.halftone && !issues.some((i) => i.kind === 'dpi')
  const work = 'h-10 w-full justify-start px-3.5'
  const back = (label: string, p: Partial<ImageObject>, key: string) => (
    <Button variant="outline" className={cn(work, 'w-auto min-w-0 flex-1')} onClick={() => onChange({ ...o, ...p }, key)}>
      <Undo2 />
      <span className="truncate">{label}</span>
    </Button>
  )
  const setUp = (label: string, onClick: () => void) => (
    <IconButton label={label} variant="outline" className="size-10" onClick={onClick}>
      <SlidersHorizontal />
    </IconButton>
  )
  const button = (e: DesignEffect) => {
    if (e.id === BACKGROUND_ID)
      return o.cutUrl ? (
        back('Повернути фон', { cutUrl: null }, 'cut')
      ) : (
        <Button variant="outline" className={work} disabled={busy !== null} onClick={onCut}>
          {busy === e.id ? <LoaderCircle className="animate-spin" /> : <Eraser />}
          {e.name}
        </Button>
      )
    if (e.id === HALFTONE_ID)
      return o.halftone ? (
        <>
          {back('Прибрати растр', { halftone: null }, 'dots')}
          {setUp('Параметри растру', onDots)}
        </>
      ) : (
        <Button variant="outline" className={work} disabled={busy !== null} onClick={onDots}>
          <Grip />
          {e.name}
        </Button>
      )
    return o.made?.moduleId === e.id ? (
      <>
        {back(`Прибрати: ${e.name.toLowerCase()}`, { made: null }, 'module')}
        {e.params.length > 0 && setUp(`Параметри: ${e.name.toLowerCase()}`, () => onModule(e))}
      </>
    ) : (
      <Button variant="outline" className={work} disabled={busy !== null} onClick={() => onModule(e)}>
        {busy === e.id ? <LoaderCircle className="animate-spin" /> : <Sparkles />}
        <span className="truncate">{e.name}</span>
      </Button>
    )
  }
  return (
    <>
      {isSticker(o) ? (
        <StickerFields o={o} g={g} onChange={onChange} />
      ) : (
        <>
          <GeometryFields o={o} g={g} onChange={onChange} />
          <Snaps objects={[o]} g={g} onChange={([next]) => onChange(next, 'snap')} />
        </>
      )}
      {good && (
        <div className="flex items-center gap-2 text-[13px]">
          <Check className="size-4 flex-none text-success" />
          <span className="num">Якість добра: {dpi} dpi</span>
        </div>
      )}
      <Issues issues={issues} fixes={fixes} />
      <div className="flex flex-col gap-2">
        {settings.effects.map((e) => (
          <div key={e.id} className="flex gap-2">
            {button(e)}
          </div>
        ))}
      </div>
    </>
  )
}

const ALIGN: { value: TextAlign; label: string; icon: typeof AlignLeft }[] = [
  { value: 'left', label: 'Ліворуч', icon: AlignLeft },
  { value: 'center', label: 'По центру', icon: AlignCenter },
  { value: 'right', label: 'Праворуч', icon: AlignRight },
]

export function TextPanel({ o, g, settings, onChange, issues, fixes, focus }: PanelProps<TextObject> & { issues: DesignIssue[]; fixes: Fixes; focus: boolean }) {
  const { fonts } = settings
  const edit = (p: TextPatch, key: string) => onChange(retext(o, p, fonts), `${key}-${o.id}`)
  const font = fontOf(fonts, o.fontId)
  // a font switched off stays only in the texts that have it
  const list = fonts.filter((f) => f.enabled || f.id === font.id)
  const form = o.curve?.kind ?? 'line'
  const setForm = (next: string) => next !== form && edit({ curve: next === 'arc' ? { kind: 'arc', bend: START_BEND } : next === 'circle' ? { kind: 'circle', diameterMm: comfortCircle(o, font) } : null }, 'form')
  const circle = o.curve?.kind === 'circle' ? o.curve : null
  const arc = o.curve?.kind === 'arc' ? o.curve : null
  return (
    <>
      <Field label="Текст">
        <textarea
          key={o.id}
          rows={2}
          aria-label="Текст"
          autoFocus={focus}
          onFocus={(e) => focus && e.currentTarget.select()}
          className={cn(inputClass, 'h-auto min-h-16 resize-y py-2')}
          value={o.text}
          onChange={(e) => edit({ text: e.target.value }, 'text')}
        />
      </Field>
      <Field label="Шрифт">
        <Select value={font.id} onValueChange={(fontId) => edit({ fontId }, 'font')}>
          <SelectTrigger aria-label="Шрифт" className="w-full">
            <span style={{ fontFamily: `"${font.family}"` }}>{font.name}</span>
          </SelectTrigger>
          <SelectContent position="popper" align="start">
            {list.map((f) => (
              <SelectItem key={f.id} value={f.id} className="text-[15px]" style={{ fontFamily: `"${f.family}"`, fontWeight: f.weight }}>
                {f.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <div className="grid grid-cols-2 items-end gap-2">
        <NumField label="Висота літер" digits={1} min={0.5} max={1000} value={o.capMm} onChange={(capMm) => edit({ capMm }, 'cap')} />
        <div role="group" aria-label="Вирівнювання" className="flex h-10 items-center gap-0.5">
          {ALIGN.map((a) => (
            <IconButton key={a.value} label={a.label} aria-pressed={o.align === a.value} className={cn(o.align === a.value && 'bg-accent')} onClick={() => edit({ align: a.value }, 'align')}>
              <a.icon />
            </IconButton>
          ))}
        </div>
      </div>
      <ColorField colors={settings.colors} any={settings.anyColor} value={o.color} onChange={(color) => edit({ color }, 'color')} />
      <Segmented
        ariaLabel="Форма напису"
        className={SEG}
        value={form}
        onChange={setForm}
        options={[
          { value: 'line', label: 'Рядок' },
          { value: 'arc', label: 'Дуга' },
          { value: 'circle', label: 'Коло' },
        ]}
      />
      <div className="grid grid-cols-2 gap-2">
        {arc && <NumField label="Вигин" unit="°" min={-MAX_BEND} max={MAX_BEND} value={arc.bend} onChange={(bend) => edit({ curve: { kind: 'arc', bend } }, 'bend')} />}
        {circle && <NumField label="Діаметр" min={5} max={2000} value={circle.diameterMm} onChange={(diameterMm) => edit({ curve: { kind: 'circle', diameterMm } }, 'bend')} />}
        <NumField label="Між літерами" unit="%" min={-30} max={300} value={o.tracking ?? 0} onChange={(tracking) => edit({ tracking }, 'tracking')} />
        {!o.curve && <AngleField o={o} onChange={onChange} />}
      </div>
      <GeometryFields o={o} g={g} onChange={onChange} angle={Boolean(o.curve)} />
      <Snaps objects={[o]} g={g} onChange={([next]) => onChange(next, 'snap')} />
      <Issues issues={issues} fixes={{ ...fixes, widen: (diameterMm) => edit({ curve: { kind: 'circle', diameterMm } }, 'bend') }} />
    </>
  )
}
const START_BEND = 90

function Mode({ icon, title, children, busy, onApply, onCancel }: { icon: React.ReactNode; title: string; children?: React.ReactNode; busy?: boolean; onApply: () => void; onCancel: () => void }) {
  return (
    <>
      <div className="flex items-center gap-2 pt-1 [&_svg]:size-4">
        {icon}
        <b className="font-semibold">{title}</b>
      </div>
      {children}
      <div className="mt-1 grid grid-cols-2 gap-2">
        <Button className="h-10" disabled={busy} onClick={onApply}>
          {busy && <LoaderCircle className="animate-spin" />}
          Застосувати
        </Button>
        <Button variant="outline" className="h-10" onClick={onCancel}>
          Скасувати
        </Button>
      </div>
    </>
  )
}

export const CutPanel = (p: { onApply: () => void; onCancel: () => void }) => <Mode icon={<Eraser />} title="Видалити фон" {...p} />

export function HalftonePanel({ value, settings, onChange, onApply, onCancel }: { value: Halftone; settings: DesignSettings; onChange: (h: Halftone) => void; onApply: () => void; onCancel: () => void }) {
  const h = settings.halftone
  return (
    <Mode icon={<Grip />} title="Напівтоновий растр" onApply={onApply} onCancel={onCancel}>
      <Field plain label="Форма точки">
        <Segmented
          ariaLabel="Форма точки"
          className={SEG}
          value={value.shape}
          onChange={(shape) => onChange({ ...value, shape })}
          options={[
            { value: 'circle', label: 'Круг' },
            { value: 'square', label: 'Квадрат' },
            { value: 'line', label: 'Лінія' },
          ]}
        />
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <NumField label="Крок точок" digits={1} min={h.minStepMm} max={h.maxStepMm} value={value.stepMm} onChange={(stepMm) => onChange({ ...value, stepMm })} />
        <NumField label="Кут сітки" unit="°" min={-180} max={180} value={value.angle} onChange={(angle) => onChange({ ...value, angle })} />
      </div>
      <Field plain label="Кольори">
        <Segmented
          ariaLabel="Кольори"
          className={SEG}
          value={value.color === null ? 'image' : 'one'}
          onChange={(v) => onChange({ ...value, color: v === 'one' ? (h.color ?? settings.colors[0]) : null })}
          options={[
            { value: 'one', label: 'Один колір' },
            { value: 'image', label: 'Кольори малюнка' },
          ]}
        />
      </Field>
      {value.color !== null && <ColorField colors={settings.colors} value={value.color} onChange={(color) => onChange({ ...value, color })} />}
    </Mode>
  )
}

/** a connected module: its parameters, then the module works on its own side */
export function ModulePanel({ effect, values, settings, busy, onChange, onApply, onCancel }: { effect: DesignEffect; values: ModuleValues; settings: DesignSettings; busy: boolean; onChange: (v: ModuleValues) => void; onApply: () => void; onCancel: () => void }) {
  return (
    <Mode icon={<Sparkles />} title={effect.name} busy={busy} onApply={onApply} onCancel={onCancel}>
      <ParamFields params={effect.params} values={values} colors={settings.colors} disabled={busy} onChange={onChange} />
    </Mode>
  )
}
