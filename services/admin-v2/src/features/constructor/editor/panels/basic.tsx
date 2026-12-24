import { Plus, X } from 'lucide-react'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { DefaultMark } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { formatInt } from '@/lib/format'
import { cn } from '@/lib/utils'

import { SIZE_LABEL } from '../../model/params'
import type { QuantityParam, SetsParam, SizeKey, SizeParam } from '../../types'
import { presetLabel } from '../summary'
import { NumInput, Pad, RangeFields, Section, SwitchRow, VarTag } from './chrome'
import { parseNum } from './num'

const SIZE_KEYS: SizeKey[] = ['width', 'height', 'diameter', 'radius']

/** Cnst-P-Size: four fields of Size, common sizes, «Довільний розмір». */
export function SizePanel({ value, onChange }: { value: SizeParam; onChange: (v: SizeParam) => void }) {
  const f = value.fields
  const round = f.diameter.enabled
  const toggle = (k: SizeKey, on: boolean) => {
    const fields = { ...f, [k]: { ...f[k], enabled: on } }
    // Діаметр and Ширина / Висота do not work together: turning one on turns the other off
    if (on && k === 'diameter') fields.width = { ...f.width, enabled: false }
    if (on && k === 'diameter') fields.height = { ...f.height, enabled: false }
    if (on && (k === 'width' || k === 'height')) fields.diameter = { ...f.diameter, enabled: false }
    onChange({ ...value, fields })
  }
  const [name, setName] = useState('')
  const [a, setA] = useState('')
  const [b, setB] = useState('')
  const w = parseNum(a)
  const h = parseNum(b)
  const inRange = (k: SizeKey, x: number | null) => x !== null && x >= f[k].min && x <= f[k].max
  const ok = round ? inRange('diameter', w) : inRange('width', w) && inRange('height', h)
  const typed = a !== '' || (!round && b !== '')
  const add = () => {
    if (!ok || w === null) return
    onChange({ ...value, presets: [...value.presets, { name: name.trim(), width: round ? 0 : w, height: round ? 0 : (h ?? 0), diameter: round ? w : 0, radius: 0 }], defaultPreset: value.defaultPreset ?? 0 })
    setName('')
    setA('')
    setB('')
  }
  const remove = (i: number) => {
    const presets = value.presets.filter((_, k) => k !== i)
    const d = value.defaultPreset
    onChange({ ...value, presets, defaultPreset: !presets.length ? null : d === null ? null : d === i ? 0 : d > i ? d - 1 : d })
  }
  const outside = (p: SizeParam['presets'][number]) => (p.diameter > 0 ? !inRange('diameter', p.diameter) : !inRange('width', p.width) || !inRange('height', p.height))

  return (
    <>
      <Section title="Поля">
        {SIZE_KEYS.map((k) => (
          <div key={k} className="flex flex-col gap-3 border-b px-5 py-3 last:border-b-0">
            <label className="flex cursor-pointer items-center gap-2 text-sm">
              <span className={cn(!f[k].enabled && 'text-muted-foreground')}>{SIZE_LABEL[k]}</span>
              <VarTag name={k} />
              <Switch className="ml-auto" checked={f[k].enabled} onCheckedChange={(v) => toggle(k, v)} aria-label={SIZE_LABEL[k]} />
            </label>
            {f[k].enabled && <RangeFields unit="мм" value={f[k]} onChange={(r) => onChange({ ...value, fields: { ...f, [k]: { ...f[k], ...r } } })} />}
            {k === 'radius' && f[k].enabled && <span className="-mt-1 text-xs text-muted-foreground">Лише заокруглення кутів прямокутника; 0 — без заокруглення</span>}
          </div>
        ))}
      </Section>
      <Section title="Часті розміри">
        <Pad>
          {value.presets.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {value.presets.map((p, i) => (
                <span key={i} className={cn('inline-flex h-6 items-center gap-1 rounded-md bg-muted pr-1 pl-2 text-xs', outside(p) && 'bg-destructive/10 text-destructive')} title={outside(p) ? 'Поза межами мін / макс' : undefined}>
                  <button type="button" onClick={() => onChange({ ...value, defaultPreset: i })} className="inline-flex cursor-pointer items-center gap-1 border-none bg-transparent p-0 text-inherit" aria-label={`Зробити типовим: ${presetLabel(p)}`}>
                    {presetLabel(p)}
                    {value.defaultPreset === i && <DefaultMark />}
                  </button>
                  <button type="button" onClick={() => remove(i)} className="grid size-4 cursor-pointer place-items-center rounded-sm border-none bg-transparent p-0 text-muted-foreground hover:text-foreground" aria-label={`Прибрати ${presetLabel(p)}`}>
                    <X className="size-3" />
                  </button>
                </span>
              ))}
            </div>
          )}
          <div className={cn('grid gap-2', round ? 'grid-cols-[1fr_1fr_auto]' : 'grid-cols-[1fr_1fr_1fr_auto]')}>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Назва" aria-label="Назва розміру" />
            <Input value={a} onChange={(e) => setA(e.target.value)} placeholder={round ? 'Діаметр, мм' : 'Ширина, мм'} aria-label={round ? 'Діаметр' : 'Ширина'} inputMode="decimal" aria-invalid={(typed && !ok) || undefined} />
            {!round && <Input value={b} onChange={(e) => setB(e.target.value)} placeholder="Висота, мм" aria-label="Висота" inputMode="decimal" aria-invalid={(typed && !ok) || undefined} />}
            <Button variant="outline" onClick={add} disabled={!ok}>
              <Plus />
              Додати
            </Button>
          </div>
          {typed && !ok && <span className="text-xs text-destructive">Розмір має бути в межах мін / макс полів</span>}
        </Pad>
      </Section>
      <Section title="У калькуляторі">
        <Pad>
          <SwitchRow label="Довільний розмір" hint={value.allowCustom ? undefined : 'Менеджер вибирає лише з частих розмірів'} checked={value.allowCustom} onChange={(allowCustom) => onChange({ ...value, allowCustom })} />
        </Pad>
      </Section>
    </>
  )
}

/** Cnst-P-Qty / Cnst-P-Sets. «Комплекти» has only the default; the booklet «Тираж» has the full panel. */
export function QuantityPanel({ value, onChange, setsOnly }: { value: QuantityParam | SetsParam; onChange: (v: QuantityParam | SetsParam) => void; setsOnly?: boolean }) {
  const [add, setAdd] = useState('')
  const n = parseNum(add)
  const fits = (x: number) => x >= value.min && x <= value.max && Math.abs(Math.round((x - value.min) / value.step) * value.step + value.min - x) < 1e-9
  const canAdd = n !== null && fits(n) && !value.multiRun.presets.includes(n)
  const badDefault = !fits(value.default)
  if (setsOnly)
    return (
      <Section title="Комплекти">
        <Pad>
          <NumInput label="За замовчуванням" unit="шт" value={value.default} min={1} onChange={(d) => onChange({ ...value, default: Math.max(1, Math.round(d)) })} className="max-w-[240px]" />
          <span className="text-xs text-muted-foreground">Кількість різних макетів. Верхньої межі немає, крок — 1. Разом виробів = кількість × комплекти.</span>
        </Pad>
      </Section>
    )
  return (
    <>
      <Section title="Введення">
        <Pad className="grid grid-cols-2 gap-3">
          <NumInput label="Мін" unit="шт" value={value.min} onChange={(min) => onChange({ ...value, min })} invalid={value.min > value.max} />
          <NumInput label="Макс" unit="шт" value={value.max} onChange={(max) => onChange({ ...value, max })} invalid={value.min > value.max} />
          <NumInput label="Крок" unit="шт" value={value.step} onChange={(step) => onChange({ ...value, step })} invalid={value.step <= 0} />
          <NumInput label="За замовчуванням" unit="шт" value={value.default} onChange={(d) => onChange({ ...value, default: d })} invalid={badDefault} />
        </Pad>
        {badDefault && <p className="m-0 -mt-2 px-5 pb-3 text-xs text-destructive">Має бути в межах і кратне кроку</p>}
      </Section>
      <Section title="Комерційна пропозиція">
        <Pad>
          <SwitchRow label="Кілька тиражів" checked={value.multiRun.enabled} onChange={(enabled) => onChange({ ...value, multiRun: { ...value.multiRun, enabled } })} />
          {value.multiRun.enabled && (
            <>
              {value.multiRun.presets.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {value.multiRun.presets.map((p) => (
                    <span key={p} className={cn('num inline-flex h-6 items-center gap-1 rounded-md bg-muted pr-1 pl-2 text-xs', !fits(p) && 'bg-destructive/10 text-destructive')}>
                      {formatInt(p)}
                      <button type="button" onClick={() => onChange({ ...value, multiRun: { ...value.multiRun, presets: value.multiRun.presets.filter((x) => x !== p) } })} className="grid size-4 cursor-pointer place-items-center rounded-sm border-none bg-transparent p-0 text-muted-foreground hover:text-foreground" aria-label={`Прибрати ${p}`}>
                        <X className="size-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
              <div className="grid grid-cols-[1fr_auto] gap-2">
                <Input value={add} onChange={(e) => setAdd(e.target.value)} placeholder="Кількість, шт" aria-label="Типова кількість" inputMode="decimal" aria-invalid={(add !== '' && !canAdd) || undefined} />
                <Button
                  variant="outline"
                  disabled={!canAdd}
                  onClick={() => {
                    onChange({ ...value, multiRun: { ...value.multiRun, presets: [...value.multiRun.presets, n!].sort((x, y) => x - y) } })
                    setAdd('')
                  }}
                >
                  <Plus />
                  Додати
                </Button>
              </div>
              {add !== '' && !canAdd && <span className="text-xs text-destructive">У межах і кратна кроку, без повторів</span>}
            </>
          )}
        </Pad>
      </Section>
    </>
  )
}
