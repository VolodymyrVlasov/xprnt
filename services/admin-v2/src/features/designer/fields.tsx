/** Small fields of the editor: millimetres, colours, quick positions, icon buttons. */
import { Link2, Plus, Unlink2 } from 'lucide-react'
import { useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Field, InputWithUnit } from '@/components/ui/field'
import { parseNum, showNum } from '@/features/constructor/editor/panels/num'
import { cn } from '@/lib/utils'

/** the typed text stays while the field is in focus; a wrong number changes nothing */
export function NumField({ label, value, unit = 'мм', min = -Infinity, max = Infinity, digits = 0, disabled, onChange }: { label: string; value: number; unit?: string; min?: number; max?: number; digits?: number; disabled?: boolean; onChange: (v: number) => void }) {
  const [text, setText] = useState<string | null>(null)
  const typed = text === null ? null : parseNum(text)
  const wrong = text !== null && (typed === null || typed < min || typed > max)
  return (
    <Field label={label}>
      <InputWithUnit
        unit={unit}
        aria-label={label}
        aria-invalid={wrong || undefined}
        disabled={disabled}
        className="text-left disabled:bg-background"
        value={text ?? showNum(Math.round(value * 10 ** digits) / 10 ** digits)}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => {
          setText(e.target.value)
          const v = parseNum(e.target.value)
          if (v !== null && v >= min && v <= max) onChange(v)
        }}
        onBlur={() => setText(null)}
      />
    </Field>
  )
}

/** width and height with the lock of the proportions; `onLock` is absent when they cannot be unlocked */
export function SizeFields({ w, h, locked, onLock, onChange }: { w: number; h: number; locked: boolean; onLock?: () => void; onChange: (p: { w?: number; h?: number }) => void }) {
  const title = locked ? 'Пропорції замкнено' : 'Пропорції вільні'
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_28px_minmax(0,1fr)] items-end gap-1">
      <NumField label="Ширина" min={1} value={w} onChange={(v) => onChange({ w: v })} />
      <Button type="button" variant="ghost" size="icon" className="h-10 w-7 text-primary hover:text-primary disabled:opacity-100" aria-label={title} title={title} aria-pressed={locked} disabled={!onLock} onClick={onLock}>
        {locked ? <Link2 /> : <Unlink2 className="text-muted-foreground" />}
      </Button>
      <NumField label="Висота" min={1} value={h} onChange={(v) => onChange({ h: v })} />
    </div>
  )
}

export function QuickButtons<T extends string>({ items, on, onPick, label }: { items: { value: T; label: string }[]; on: T | null; onPick: (v: T) => void; label: string }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-x-4 gap-y-1">
      {items.map((i) => (
        <button key={i.value} type="button" aria-pressed={i.value === on} onClick={() => onPick(i.value)} className={cn('cursor-pointer border-none bg-transparent px-0 py-1 text-[13px] leading-4 font-medium', i.value === on ? 'text-primary' : 'text-muted-foreground hover:text-foreground')}>
          {i.label}
        </button>
      ))}
    </div>
  )
}

export function ColorField({ colors, value, onChange, any = true }: { colors: string[]; value: string; onChange: (hex: string) => void; /** «+»: a colour that is not in the list */ any?: boolean }) {
  const input = useRef<HTMLInputElement>(null)
  const own = !colors.includes(value)
  const ring = 'outline-2 outline-offset-2 outline-primary'
  return (
    <div role="group" aria-label="Колір" className="flex flex-wrap gap-2 py-0.5">
      {colors.map((c) => (
        <button key={c} type="button" aria-label={`Колір ${c}`} aria-pressed={c === value} onClick={() => onChange(c)} className={cn('size-7 cursor-pointer rounded-full border border-input p-0', c === value && ring)} style={{ background: c }} />
      ))}
      {(any || own) && (
      <button type="button" aria-label="Інший колір" title="Інший колір" aria-pressed={own} disabled={!any} onClick={() => input.current?.click()} className={cn('relative grid size-7 cursor-pointer place-items-center rounded-full border border-input bg-background p-0', own && ring)} style={own ? { background: value } : undefined}>
        {!own && <Plus className="size-3.5" />}
        <input ref={input} type="color" tabIndex={-1} aria-hidden="true" value={value} onChange={(e) => onChange(e.target.value)} className="pointer-events-none absolute inset-0 opacity-0" />
      </button>
      )}
    </div>
  )
}

export function IconButton({ label, className, ...props }: React.ComponentProps<typeof Button> & { label: string }) {
  return <Button type="button" variant="ghost" size="icon" aria-label={label} title={label} className={className} {...props} />
}

export const Caption = ({ children }: { children: React.ReactNode }) => <h2 className="m-0 mb-2 text-sm leading-5 font-semibold">{children}</h2>
