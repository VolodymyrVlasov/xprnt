import * as React from 'react'
import { Check } from 'lucide-react'

import { inputClass } from '@/lib/fieldStyles'
import { cn } from '@/lib/utils'

/**
 * Outlined field of the theme (Каркас · «Поля вводу й селекти»): the label sits in the gap of the
 * top border (left 9 px, 12 px / 500, lighter than body text), no icon. The control inside keeps
 * the 40 px / 14 px input style from `Input` / `SelectTrigger`. `plain` puts the label above the
 * control in the same font — for segments, chips and switches.
 * The label background follows `--field-bg` (card by default; popover inside dialogs, sheets, menus).
 */
function Field({
  label,
  hint,
  error,
  plain,
  htmlFor,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<'div'>, 'children'> & {
  label: React.ReactNode
  hint?: React.ReactNode
  error?: React.ReactNode
  plain?: boolean
  htmlFor?: string
  children: React.ReactNode
}) {
  const Lbl = htmlFor ? 'label' : 'span'
  return (
    <div data-slot="field" data-plain={plain || undefined} className={cn('relative flex min-w-0 flex-col', plain ? 'gap-1.5' : 'gap-1 pt-2', className)} {...props}>
      <Lbl
        htmlFor={htmlFor}
        data-slot="field-label"
        className={cn(
          'max-w-[calc(100%-20px)] truncate text-xs leading-4 font-medium text-field-label',
          !plain && 'pointer-events-none absolute top-0 left-[9px] z-[1] bg-(--field-bg) px-[5px]',
        )}
      >
        {label}
      </Lbl>
      {children}
      {error ? (
        <p role="alert" className="text-xs leading-4 text-destructive">
          {error}
        </p>
      ) : hint ? (
        <p className="text-xs leading-4 text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  )
}

/** Numeric input with its unit inside, on the right (Каркас: «числові поля з одиницею»). */
function InputWithUnit({ unit, className, wrapClassName, ...props }: React.ComponentProps<'input'> & { unit: React.ReactNode; wrapClassName?: string }) {
  return (
    <div className={cn('relative w-full', wrapClassName)}>
      <input
        data-slot="input"
        inputMode={props.inputMode ?? 'decimal'}
        className={cn(inputClass, 'num pr-12 text-right', className)}
        {...props}
      />
      <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-xs text-muted-foreground">{unit}</span>
    </div>
  )
}

/** Default value marker: a grey ✓ with a tooltip, instead of the «за замовч.» text. */
function DefaultMark({ className, title = 'За замовчуванням' }: { className?: string; title?: string }) {
  return (
    <span title={title} aria-label={title} role="img" className={cn('inline-flex shrink-0 text-muted-foreground', className)}>
      <Check className="size-3.5" strokeWidth={2.4} aria-hidden />
    </span>
  )
}

export { DefaultMark, Field, InputWithUnit }
