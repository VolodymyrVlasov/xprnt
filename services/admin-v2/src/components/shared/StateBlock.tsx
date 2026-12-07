import { cn } from '@/lib/utils'

/** Centered empty / error / forbidden state (xprnt .state) */
export function StateBlock({
  icon,
  tone = 'muted',
  code,
  title,
  text,
  children,
  className,
  titleAs: Title = 'h2',
  titleClassName,
}: {
  icon: React.ReactNode
  tone?: 'muted' | 'error'
  code?: string
  title: React.ReactNode
  text?: React.ReactNode
  children?: React.ReactNode
  className?: string
  titleAs?: 'h1' | 'h2' | 'h3'
  titleClassName?: string
}) {
  return (
    <div className={cn('flex flex-col items-center justify-center gap-3 px-6 py-12 text-center', className)}>
      <div
        className={cn(
          'grid size-12 place-items-center rounded-xl [&_svg]:size-6',
          tone === 'error' ? 'bg-destructive-soft text-destructive' : 'bg-muted text-muted-foreground',
        )}
      >
        {icon}
      </div>
      {code && <span className="mono text-xs text-muted-foreground">{code}</span>}
      <Title className={cn('m-0 text-base leading-6 font-semibold', titleClassName)}>{title}</Title>
      {text && <p className="m-0 max-w-[420px] text-muted-foreground">{text}</p>}
      {children}
    </div>
  )
}
