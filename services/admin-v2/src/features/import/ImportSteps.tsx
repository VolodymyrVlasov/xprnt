import { Check } from 'lucide-react'
import { Fragment } from 'react'

import { cn } from '@/lib/utils'

export const IMPORT_STEPS = ['Файл', 'Колонки', 'Перевірка', 'Звіт']

/** the steps of any import, at the right of the action row; `step` 4 — everything is done */
export function ImportSteps({ step }: { step: number }) {
  return (
    <ol aria-label="Кроки імпорту" className="m-0 ml-auto flex w-[440px] list-none items-center p-0 text-xs font-medium phone:w-full phone:[&_.gap-2]:gap-1">
      {IMPORT_STEPS.map((name, i) => (
        <Fragment key={name}>
          {i > 0 && <li aria-hidden className={cn('mx-2 h-0.5 min-w-3 phone:mx-1 phone:min-w-1 flex-1', i <= step ? 'bg-primary' : 'bg-border')} />}
          <li aria-current={i === step ? 'step' : undefined} className={cn('flex items-center gap-2', i === step ? 'font-semibold text-primary' : i > step && 'font-normal text-muted-foreground')}>
            <span className={cn('num grid size-[22px] place-items-center rounded-full border-2 text-[11px] font-semibold', i < step ? 'border-primary bg-primary text-primary-foreground' : i === step ? 'border-primary ring-4 ring-primary/18' : 'border-border')}>{i < step ? <Check className="size-3" strokeWidth={3} /> : i + 1}</span>
            {name}
          </li>
        </Fragment>
      ))}
    </ol>
  )
}
