import { DateInput } from '@/components/shared/DateInput'
import { TimeInput } from '@/components/shared/TimeInput'
import { Field } from '@/components/ui/field'

import type { useWhen } from './useWhen'

export function WhenFields({ w, label = 'Дата' }: { w: ReturnType<typeof useWhen>; label?: string }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_88px] gap-3">
      <Field label={label} error={w.future && 'Ще не настала'}>
        <DateInput className="h-10" ariaLabel={label} value={w.date} onChange={w.setDate} invalid={!w.date || w.future} />
      </Field>
      <Field label="Час">
        <TimeInput value={w.time} onChange={w.setTime} aria-label="Час" />
      </Field>
    </div>
  )
}
