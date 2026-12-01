import { cn } from '@/lib/utils'

/** xprnt logo tile + word mark (sb-logo / login) */
export function Logo({ size = 'sm', showWord = true, className }: { size?: 'sm' | 'lg'; showWord?: boolean; className?: string }) {
  const lg = size === 'lg'
  return (
    <span className={cn('inline-flex items-center', lg ? 'gap-2.5' : 'gap-2', className)}>
      <span
        aria-hidden="true"
        className={cn(
          'grid flex-none place-items-center bg-sidebar-primary leading-none font-bold tracking-[-0.04em] text-sidebar-primary-foreground',
          lg ? 'size-8 rounded-lg text-[18px]' : 'size-6 rounded-md text-sm',
        )}
      >
        x
      </span>
      {showWord && (
        <span className={cn('font-bold tracking-[-0.04em]', lg ? 'text-2xl text-foreground' : 'text-lg text-sidebar-accent-foreground')}>
          xprnt
        </span>
      )}
    </span>
  )
}
