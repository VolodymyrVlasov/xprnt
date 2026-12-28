import { Field } from '@/components/ui/field'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'

/** «Філія» in a card or a dialog; the caller hides it while there is one branch. */
export function BranchField({ value, branches, onChange, label = 'Філія', disabled, error, className }: { value: string; branches: { id: string; name: string }[]; onChange: (id: string) => void; label?: string; disabled?: boolean; error?: string; className?: string }) {
  return (
    <Field label={label} error={error} className={className}>
      <Select value={value} disabled={disabled} onValueChange={onChange}>
        <SelectTrigger className="w-full" aria-label={label} aria-invalid={error ? true : undefined}>
          <SelectValue placeholder="Виберіть філію" />
        </SelectTrigger>
        <SelectContent>
          {branches.map((b) => (
            <SelectItem key={b.id} value={b.id}>
              {b.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  )
}
