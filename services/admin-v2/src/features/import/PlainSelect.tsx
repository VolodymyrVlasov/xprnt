import { Select, SelectContent, SelectItem, SelectTrigger } from '@/components/ui/select'
import { cn } from '@/lib/utils'

const NONE = '__none'

/** a select inside a table cell: its name is the header of the column */
export function PlainSelect({ label, value, options, none, invalid, disabled, onChange }: { label: string; value: string | null; options: { value: string; label: string }[]; none?: string; invalid?: boolean; disabled?: boolean; onChange: (v: string | null) => void }) {
  const cur = options.find((o) => o.value === value)
  return (
    <Select value={cur ? cur.value : none ? NONE : ''} onValueChange={(v) => v && onChange(v === NONE ? null : v)} disabled={disabled}>
      <SelectTrigger aria-label={label} aria-invalid={invalid || undefined} className={cn('w-full min-w-0 data-[size=default]:h-9', !cur && 'text-muted-foreground')}>
        <span className="truncate">{cur?.label ?? none ?? '—'}</span>
      </SelectTrigger>
      <SelectContent position="popper" align="start" className="max-h-[360px]">
        {none && <SelectItem value={NONE}>{none}</SelectItem>}
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
