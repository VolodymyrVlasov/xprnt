import { Field } from '@/components/ui/field'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'

/** a select of fixed options; `bare` — in a table, without the label in the border */
export function Pick<T extends string>({ label, value, options, bare, disabled, onPick }: { label: string; value: T | ''; options: Array<{ value: T; label: string }>; bare?: boolean; disabled?: boolean; onPick: (v: T) => void }) {
  const select = (
    <Select value={value} disabled={disabled} onValueChange={(v) => onPick(v as T)}>
      <SelectTrigger className="w-full" aria-label={label}>
        <SelectValue placeholder="Не вибрано" />
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
  return bare ? select : <Field label={label}>{select}</Field>
}
