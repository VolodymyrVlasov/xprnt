import { Plus, X } from 'lucide-react'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'

import { addAttribute, colorValues, removeAttribute, setColors, toggleColors, type Attributed, type WithValues } from './attributes'
import { KV } from './parts'

/** one colour — a dot, two — halves, more — a wheel (as in the calculators) */
function Dot({ colors }: { colors: string[] }) {
  const part = 100 / colors.length
  const fill = colors.length === 1 ? colors[0] : `conic-gradient(${colors.map((c, i) => `${c} ${i * part}% ${(i + 1) * part}%`).join(', ')})`
  return <span className="inline-block size-4 flex-none rounded-full border" style={{ background: fill }} />
}

export function GroupAttributesView({ value, items }: { value: Attributed; items: WithValues[] }) {
  return (
    <>
      {value.attributes.map((k) => (
        <KV key={k} label={k}>
          <span className="flex flex-wrap gap-x-3 gap-y-1">
            {colorValues(value, items, k).map((v) => (
              <span key={v} className="inline-flex items-center gap-1.5">
                {value.swatches[k]?.[v] && <Dot colors={value.swatches[k][v]} />}
                {v}
              </span>
            ))}
            {colorValues(value, items, k).length === 0 && '—'}
          </span>
        </KV>
      ))}
    </>
  )
}

/** «Характеристики» of a group: what its items differ by (model, colour, size). The values are written in the items. */
export function GroupAttributesEdit({ value, items, onChange }: { value: Attributed; items: WithValues[]; onChange: (v: Attributed) => void }) {
  const [name, setName] = useState('')
  const next = addAttribute(value, name)
  const add = () => {
    if (!next) return
    onChange(next)
    setName('')
  }
  return (
    <>
      {value.attributes.map((k) => {
        const colors = value.swatches[k]
        return (
          <div key={k} className="flex flex-col gap-2 rounded-md border px-3 py-2.5">
            <div className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">{k}</span>
              <label className="flex items-center gap-2.5 text-[13px]">
                Кольори
                <Switch checked={Boolean(colors)} onCheckedChange={(on) => onChange(toggleColors(value, items, k, on))} />
              </label>
              <Button variant="ghost" size="icon-sm" aria-label={`Прибрати характеристику «${k}»`} onClick={() => onChange(removeAttribute(value, k))}>
                <X />
              </Button>
            </div>
            {colors && (
              <div className="flex flex-col">
                {colorValues(value, items, k).map((v) => {
                  const list = colors[v] ?? []
                  const set = (c: string[]) => onChange(setColors(value, k, v, c))
                  return (
                    <div key={v} className="flex min-h-9 items-center gap-2 border-b text-[13px] last:border-b-0">
                      <span className="min-w-0 flex-1 truncate">{v}</span>
                      {list.map((c, i) => (
                        <input key={i} type="color" aria-label={`Колір «${v}» ${i + 1}`} value={c} onChange={(e) => set(list.map((x, j) => (j === i ? e.target.value : x)))} className="h-7 w-9 cursor-pointer rounded-md border bg-background p-0.5" />
                      ))}
                      <Button variant="ghost" size="icon-sm" aria-label={`Додати колір «${v}»`} disabled={list.length >= 12} onClick={() => set([...list, '#ffffff'])}>
                        <Plus />
                      </Button>
                      <Button variant="ghost" size="icon-sm" aria-label={`Прибрати колір «${v}»`} disabled={!list.length} onClick={() => set(list.slice(0, -1))}>
                        <X />
                      </Button>
                    </div>
                  )
                })}
                {colorValues(value, items, k).length === 0 && <span className="py-1 text-[13px] text-muted-foreground">У позицій ще немає значень</span>}
              </div>
            )}
          </div>
        )
      })}
      <div className="flex items-center gap-2">
        <Input
          value={name}
          maxLength={60}
          placeholder="Наприклад, Розмір"
          aria-label="Нова характеристика"
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return
            e.preventDefault()
            add()
          }}
        />
        <Button variant="ghost" className="font-medium text-primary hover:text-primary" disabled={!next} onClick={add}>
          <Plus />
          Характеристика
        </Button>
      </div>
    </>
  )
}
