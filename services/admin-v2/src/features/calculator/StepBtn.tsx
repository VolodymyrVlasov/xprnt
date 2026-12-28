import { Check, Lock } from 'lucide-react'

import { cn } from '@/lib/utils'

export function StepBtn({ n, label, sub, state, onClick, disabled, locked }: { n: number; label: string; sub: string; state: 'cur' | 'done' | 'next'; onClick: () => void; disabled?: boolean; locked?: boolean }) {
  return (
    <button
      type="button"
      disabled={disabled}
      aria-current={state === 'cur' ? 'step' : undefined}
      onClick={onClick}
      aria-label={label}
      className={cn('flex min-w-0 flex-none cursor-pointer items-center gap-2.5 rounded-lg border-none bg-transparent px-2.5 py-1.5 text-left text-foreground hover:bg-accent disabled:cursor-default disabled:hover:bg-transparent phone:px-1.5', state === 'cur' && 'phone:flex-1')}
    >
      <span
        className={cn(
          'grid size-6 flex-none place-items-center rounded-full border-2 bg-background text-xs font-semibold text-muted-foreground',
          state === 'done' && 'border-primary bg-primary text-primary-foreground',
          state === 'cur' && 'border-primary text-primary shadow-[0_0_0_4px_color-mix(in_oklab,var(--primary)_18%,transparent)]',
        )}
      >
        {state === 'done' ? <Check className="size-3.5" /> : n}
      </span>
      <span className={cn('flex min-w-0 flex-col', state !== 'cur' && 'phone:hidden')}>
        <span className={cn('inline-flex items-center gap-1 text-[13px] font-semibold', state === 'next' && 'font-medium text-muted-foreground')}>
          {label}
          {locked && <Lock className="size-3" />}
        </span>
        <span className="num max-w-[300px] truncate phone:max-w-full text-xs text-muted-foreground">{sub}</span>
      </span>
    </button>
  )
}
