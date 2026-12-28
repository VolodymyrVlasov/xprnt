import { cn } from '@/lib/utils'

export function Kbd({ className, ...props }: React.ComponentProps<'kbd'>) {
  return (
    <kbd
      className={cn(
        'inline-flex h-5 items-center rounded-sm border bg-muted px-1.5 font-mono text-xs font-normal text-muted-foreground phone:hidden',
        className,
      )}
      {...props}
    />
  )
}
