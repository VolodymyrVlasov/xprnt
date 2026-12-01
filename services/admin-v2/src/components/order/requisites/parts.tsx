import { Copy } from 'lucide-react'
import { toast } from 'sonner'

import { cn } from '@/lib/utils'

import { initials } from './helpers'

/** Icon tile of a mega-menu section (xprnt .ico-tile) */
export function IcoTile({ children, tone = 'muted', className }: { children: React.ReactNode; tone?: 'muted' | 'primary' | 'ok' | 'bad'; className?: string }) {
  return (
    <span
      className={cn(
        'grid size-7 flex-none place-items-center rounded-lg [&_svg]:size-4',
        tone === 'muted' && 'bg-muted text-muted-foreground',
        tone === 'primary' && 'bg-primary/12 text-primary',
        tone === 'ok' && 'bg-success/14 text-success',
        tone === 'bad' && 'bg-destructive/12 text-destructive',
        className,
      )}
    >
      {children}
    </span>
  )
}

export function Avatar({ name, size = 32, tone = 'neutral' }: { name: string; size?: 32 | 44; tone?: 'neutral' | 'primary' }) {
  return (
    <span
      className={cn(
        'grid flex-none place-items-center rounded-full font-semibold',
        size === 44 ? 'size-11 text-[15px]' : 'size-8 text-xs',
        tone === 'primary' ? 'bg-primary/14 text-primary' : 'bg-secondary text-secondary-foreground',
      )}
    >
      {initials(name)}
    </span>
  )
}

/** Mega-menu column header: icon tile + small caps */
export function SecHead({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="mb-1 flex items-center gap-2 text-xs font-semibold tracking-[0.04em] text-muted-foreground uppercase">
      <IcoTile>{icon}</IcoTile>
      {children}
    </div>
  )
}

/** One line with an icon and an optional copy button */
export function Line({ icon, children, copy }: { icon: React.ReactNode; children: React.ReactNode; copy?: string }) {
  return (
    <div className="flex min-h-6 items-center gap-2 text-[13px] [&>svg]:size-4 [&>svg]:flex-none [&>svg]:text-muted-foreground">
      {icon}
      <span className="min-w-0 truncate">{children}</span>
      {copy && (
        <button
          type="button"
          aria-label="Копіювати"
          onClick={() => {
            void navigator.clipboard?.writeText(copy)
            toast('Скопійовано', { id: 'copied', description: copy })
          }}
          className="grid size-[22px] flex-none cursor-pointer place-items-center rounded-sm border-none bg-transparent p-0 text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <Copy className="size-3.5" />
        </button>
      )}
    </div>
  )
}

/** Tracking / stages strip (ttn-track) */
export function Stages({ steps, done = 0 }: { steps: Array<{ label: string; time?: string }>; done?: number }) {
  return (
    <div className="mt-1.5 flex">
      {steps.map((s, i) => (
        <span
          key={s.label}
          className={cn(
            'relative flex flex-1 flex-col gap-1 text-[11px] whitespace-nowrap text-muted-foreground before:absolute before:top-1 before:right-0 before:left-0 before:h-0.5 before:bg-border',
            i < done && 'font-medium text-foreground',
          )}
        >
          <span className={cn('relative z-[1] size-2.5 rounded-full', i < done ? 'bg-success' : 'bg-border')} />
          {s.label}
          <span className="num min-h-3 text-[10px] font-normal text-muted-foreground">{s.time ?? ''}</span>
        </span>
      ))}
    </div>
  )
}
