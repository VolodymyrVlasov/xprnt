import { DateRangeButton } from '@/components/shared/DateRangeButton'

import { customPeriod, parseYmd, type Period, periodLabel, presetPeriod } from '../period'

const PRESETS = [
  { value: 'today', label: 'Сьогодні' },
  { value: 'week', label: 'Тиждень' },
  { value: 'year', label: 'Рік' },
] as const

/** «Сьогодні · Тиждень · Рік · 📅» (seg) */
export function PeriodControl({ value, onChange }: { value: Period; onChange: (p: Period) => void }) {
  return (
    <div role="radiogroup" aria-label="Період" className="inline-flex flex-none gap-0.5 rounded-md bg-muted p-0.5">
      {PRESETS.map((o) => {
        const on = value.preset === o.value
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(presetPeriod(o.value))}
            className={
              'inline-flex h-7 cursor-pointer items-center rounded-sm px-2.5 text-[13px] leading-[18px] font-medium whitespace-nowrap ' +
              (on ? 'bg-background text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground')
            }
          >
            {o.label}
          </button>
        )
      })}
      <DateRangeButton
        active={value.preset === 'custom'}
        from={parseYmd(value.from)}
        to={parseYmd(value.to)}
        label={periodLabel(value)}
        onChange={(from, to) => onChange(customPeriod(from, to))}
      />
    </div>
  )
}
