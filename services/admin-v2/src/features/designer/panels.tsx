/** The right column of the site editor: properties of the selected object and the two effects of an image. */
import { AlignCenter, AlignLeft, AlignRight, Check, Copy, Eraser, Grip, LoaderCircle, SlidersHorizontal, Trash2, TriangleAlert, Undo2 } from 'lucide-react'

import { Segmented } from '@/components/shared/Segmented'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Select, SelectContent, SelectItem, SelectTrigger } from '@/components/ui/select'
import { inputClass } from '@/lib/fieldStyles'
import { cn } from '@/lib/utils'

import { ColorField, IconButton, NumField, QuickButtons, SizeFields } from './fields'
import type { SideGeometry } from './model/garment'
import { activeSnap, boundsOf, dpiOf, objectName, offsets, placeBounds, resizeObject, type DesignIssue, SNAP_LABEL, snapsOf, snapTo } from './model/objects'
import { fontOf, retext } from './model/text'
import type { DesignObject, DesignSettings, Halftone, ImageObject, TextAlign, TextObject } from './types'

interface PanelProps<T extends DesignObject> {
  o: T
  g: SideGeometry
  settings: DesignSettings
  onChange: (o: DesignObject, key: string) => void
}

export function ObjectHead({ o, onCopy, onRemove }: { o: DesignObject; onCopy?: () => void; onRemove?: () => void }) {
  return (
    <div className="flex items-center gap-0.5">
      <b className="min-w-0 flex-1 truncate font-semibold">{o.type === 'text' ? 'Текст' : objectName(o)}</b>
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
export function GeometryFields({ o, g, onChange }: Omit<PanelProps<DesignObject>, 'settings'>) {
  const off = offsets(boundsOf(o), g)
  const locked = o.type === 'text' || (o.type === 'image' && o.keepRatio)
  return (
    <>
      <SizeFields w={o.w} h={o.h} locked={locked} onLock={o.type === 'image' ? () => onChange({ ...o, keepRatio: !o.keepRatio }, 'lock') : undefined} onChange={(p) => onChange(resizeObject(o, p), `size-${o.id}`)} />
      <div className="grid grid-cols-2 gap-2">
        {g.sleeve ? (
          <NumField label="Від низу рукава" value={off.bottom} onChange={(v) => onChange(placeBounds(o, { top: g.bottomMm - v - boundsOf(o).h }), `top-${o.id}`)} />
        ) : (
          <NumField label="Від горла" value={off.top} onChange={(top) => onChange(placeBounds(o, { top }), `top-${o.id}`)} />
        )}
        {g.measured && <NumField label="Від лівого краю" value={off.left} onChange={(v) => onChange(placeBounds(o, { left: v - g.widthMm / 2 }), `left-${o.id}`)} />}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <NumField label="Кут" unit="°" min={-360} max={360} value={o.rot} onChange={(rot) => onChange({ ...o, rot }, `rot-${o.id}`)} />
      </div>
    </>
  )
}

export function Snaps({ objects, g, onChange }: { objects: DesignObject[]; g: SideGeometry; onChange: (o: DesignObject[]) => void }) {
  return <QuickButtons label="Швидкі положення" items={snapsOf(g.key).map((value) => ({ value, label: SNAP_LABEL[value] }))} on={activeSnap(objects, g)} onPick={(k) => onChange(snapTo(objects, k, g))} />
}

export function Issues({ issues }: { issues: DesignIssue[] }) {
  return issues.map((i) => (
    <div key={i.kind} className="flex items-center gap-2 text-[13px]">
      <TriangleAlert className={cn('size-4 flex-none', i.blocking ? 'text-destructive' : 'text-warning')} />
      <span className="num">{i.kind === 'dpi' ? `Низька якість: ${i.dpi} dpi` : i.kind === 'outside' ? 'За межею друку, буде обрізано' : i.kind === 'contrast' ? 'Текст зливається з тканиною' : 'Замалий текст для друку'}</span>
    </div>
  ))
}

export function ImagePanel({ o, g, onChange, issues, busy, onCut, onDots }: Omit<PanelProps<ImageObject>, 'settings'> & { issues: DesignIssue[]; busy: boolean; onCut: () => void; onDots: () => void }) {
  const dpi = dpiOf(o)
  const good = dpi !== null && !o.halftone && !issues.some((i) => i.kind === 'dpi')
  const work = 'h-10 w-full justify-start px-3.5'
  return (
    <>
      <GeometryFields o={o} g={g} onChange={onChange} />
      <Snaps objects={[o]} g={g} onChange={([next]) => onChange(next, 'snap')} />
      {good && (
        <div className="flex items-center gap-2 text-[13px]">
          <Check className="size-4 flex-none text-success" />
          <span className="num">Якість добра: {dpi} dpi</span>
        </div>
      )}
      <Issues issues={issues} />
      <div className="flex flex-col gap-2">
        {o.cutUrl ? (
          <Button variant="outline" className={work} onClick={() => onChange({ ...o, cutUrl: null }, 'cut')}>
            <Undo2 />
            Повернути фон
          </Button>
        ) : (
          <Button variant="outline" className={work} disabled={busy} onClick={onCut}>
            {busy ? <LoaderCircle className="animate-spin" /> : <Eraser />}
            Видалити фон
          </Button>
        )}
        {o.halftone ? (
          <div className="flex gap-2">
            <Button variant="outline" className={cn(work, 'w-auto flex-1')} onClick={() => onChange({ ...o, halftone: null }, 'dots')}>
              <Undo2 />
              Прибрати растр
            </Button>
            <IconButton label="Параметри растру" variant="outline" className="size-10" onClick={onDots}>
              <SlidersHorizontal />
            </IconButton>
          </div>
        ) : (
          <Button variant="outline" className={work} disabled={busy} onClick={onDots}>
            <Grip />
            Напівтоновий растр
          </Button>
        )}
      </div>
    </>
  )
}

const ALIGN: { value: TextAlign; label: string; icon: typeof AlignLeft }[] = [
  { value: 'left', label: 'Ліворуч', icon: AlignLeft },
  { value: 'center', label: 'По центру', icon: AlignCenter },
  { value: 'right', label: 'Праворуч', icon: AlignRight },
]

export function TextPanel({ o, g, settings, onChange, issues, focus }: PanelProps<TextObject> & { issues: DesignIssue[]; focus: boolean }) {
  const { fonts } = settings
  const edit = (p: Parameters<typeof retext>[1], key: string) => onChange(retext(o, p, fonts), `${key}-${o.id}`)
  const font = fontOf(fonts, o.fontId)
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
            {fonts.map((f) => (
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
      <ColorField colors={settings.colors} value={o.color} onChange={(color) => edit({ color }, 'color')} />
      <GeometryFields o={o} g={g} onChange={onChange} />
      <Snaps objects={[o]} g={g} onChange={([next]) => onChange(next, 'snap')} />
      <Issues issues={issues} />
    </>
  )
}

function Mode({ icon, title, children, onApply, onCancel }: { icon: React.ReactNode; title: string; children?: React.ReactNode; onApply: () => void; onCancel: () => void }) {
  return (
    <>
      <div className="flex items-center gap-2 pt-1 [&_svg]:size-4">
        {icon}
        <b className="font-semibold">{title}</b>
      </div>
      {children}
      <div className="mt-1 grid grid-cols-2 gap-2">
        <Button className="h-10" onClick={onApply}>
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
  const seg = 'flex w-full [&>button]:flex-1 [&>button]:justify-center'
  return (
    <Mode icon={<Grip />} title="Напівтоновий растр" onApply={onApply} onCancel={onCancel}>
      <Field plain label="Форма точки">
        <Segmented
          ariaLabel="Форма точки"
          className={seg}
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
          className={seg}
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
