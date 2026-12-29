import { cn } from '@/lib/utils'

/** «Про програму» has a version the user has not looked at yet */
export const NewDot = ({ className }: { className: string }) => (
  <span className={cn('size-2 flex-none rounded-full bg-primary', className)}>
    <span className="sr-only">Є нове</span>
  </span>
)
