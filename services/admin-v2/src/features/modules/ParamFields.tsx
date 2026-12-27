import { Segmented } from '@/components/shared/Segmented'
import { Field } from '@/components/ui/field'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { ColorField, NumField } from '@/features/designer/fields'

import type { ModuleParam, ModuleValues } from './types'

const FEW = 3
/** fields built from the description of a module: a new program needs no code here */
export function ParamFields({ params, values, colors, onChange, disabled }: { params: ModuleParam[]; values: ModuleValues; colors: string[]; onChange: (v: ModuleValues) => void; disabled?: boolean }) {
  const set = (key: string, v: ModuleValues[string]) => onChange({ ...values, [key]: v })
  return (
    <div className="grid grid-cols-2 gap-x-2 gap-y-3">
      {params.map((p) => {
        const value = values[p.key] ?? p.default
        if (p.type === 'number') return <NumField key={p.key} label={p.label} unit={p.unit} digits={2} min={p.min} max={p.max} disabled={disabled} value={Number(value)} onChange={(v) => set(p.key, v)} />
        if (p.type === 'switch')
          return (
            <label key={p.key} className="col-span-2 flex cursor-pointer items-center justify-between gap-3 text-sm">
              {p.label}
              <Switch checked={value === true} disabled={disabled} onCheckedChange={(v) => set(p.key, v)} />
            </label>
          )
        if (p.type === 'color')
          return (
            <Field key={p.key} plain label={p.label} className="col-span-2">
              <ColorField colors={colors} value={String(value)} onChange={(v) => set(p.key, v)} />
            </Field>
          )
        return p.options.length <= FEW ? (
          <Field key={p.key} plain label={p.label} className="col-span-2">
            <Segmented ariaLabel={p.label} className="flex w-full [&>button]:flex-1 [&>button]:justify-center" value={String(value)} onChange={(v) => !disabled && set(p.key, v)} options={p.options} />
          </Field>
        ) : (
          <Field key={p.key} label={p.label} className="col-span-2">
            <Select value={String(value)} disabled={disabled} onValueChange={(v) => set(p.key, v)}>
              <SelectTrigger aria-label={p.label} className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper" align="start">
                {p.options.map((o) => (
                  <SelectItem key={o.value} value={o.value}>
                    {o.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        )
      })}
    </div>
  )
}
export const defaultsOf = (params: ModuleParam[]): ModuleValues => Object.fromEntries(params.map((p) => [p.key, p.default]))
