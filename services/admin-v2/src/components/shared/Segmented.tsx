import { useEffect, useRef } from 'react'

import { cn } from '@/lib/utils'

export interface SegmentedOption<T extends string> {
  value: T
  label: React.ReactNode
  ariaLabel?: string
}

/** Segmented control (xprnt .seg): muted track, active segment raised. */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  ariaLabel,
  className,
}: {
  value: T | null
  onChange: (v: T) => void
  options: SegmentedOption<T>[]
  ariaLabel: string
  className?: string
}) {
  // a row wider than a phone scrolls; the chosen one stays in sight
  const row = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = row.current
    const on = el?.querySelector<HTMLElement>('[aria-checked="true"]')
    if (el && on && el.scrollWidth > el.clientWidth) el.scrollLeft = on.offsetLeft - el.offsetLeft - (el.clientWidth - on.offsetWidth) / 2
  }, [value])
  return (
    <div ref={row} role="radiogroup" aria-label={ariaLabel} className={cn('inline-flex flex-none gap-0.5 rounded-md bg-muted p-0.5', className)}>
      {options.map((o) => {
        const on = o.value === value
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={o.ariaLabel}
            onClick={() => onChange(o.value)}
            className={cn(
              'inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-sm px-2.5 text-[13px] leading-[18px] font-medium whitespace-nowrap text-muted-foreground transition-colors [&_svg]:size-4',
              on ? 'bg-background text-foreground shadow-xs' : 'hover:text-foreground',
            )}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}
