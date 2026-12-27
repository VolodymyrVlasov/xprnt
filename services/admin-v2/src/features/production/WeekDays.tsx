import { cn } from '@/lib/utils'

const NAMES = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд']

/** Days of the week as toggles, 1 — Monday. */
export function WeekDays({ value, onChange, disabled }: { value: number[]; onChange: (days: number[]) => void; disabled?: boolean }) {
  return (
    <div role="group" aria-label="Робочі дні" className="flex gap-1">
      {NAMES.map((n, i) => {
        const on = value.includes(i + 1)
        return (
          <button
            key={n}
            type="button"
            aria-pressed={on}
            disabled={disabled}
            onClick={() => onChange(on ? value.filter((d) => d !== i + 1) : [...value, i + 1].sort())}
            className={cn('h-8 w-10 cursor-pointer rounded-md border text-[13px] font-medium disabled:cursor-default', on ? 'border-primary bg-primary text-primary-foreground' : 'bg-background text-muted-foreground hover:bg-accent')}
          >
            {n}
          </button>
        )
      })}
    </div>
  )
}
