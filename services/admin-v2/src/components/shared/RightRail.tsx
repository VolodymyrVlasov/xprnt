import { ChevronLeft, type LucideIcon, SlidersHorizontal } from 'lucide-react'

import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { Button } from '@/components/ui/button'
import { HeaderSlot } from '@/components/shared/HeaderExtra'
import { usePhone } from '@/lib/usePhone'
import { notImplemented } from '@/lib/notImplemented'
import { cn } from '@/lib/utils'

export interface RailTab {
  label: string
  icon?: LucideIcon
  badge?: number
  disabled?: boolean
  /** tooltip shown on a disabled tab */
  disabledHint?: string
  onClick: () => void
}

/** Vertical tabs at the right edge that open the page's right panels (logic/02 «Права панель»). */
export function RailStack({ tabs }: { tabs: RailTab[] }) {
  const phone = usePhone()
  // no room at the edge of a phone: the same panels open from the header
  if (phone)
    return (
      <HeaderSlot id="header-rail">
        {tabs
          .filter((t) => !t.disabled)
          .map((t) => {
            const Icon = t.icon ?? SlidersHorizontal
            return (
              <Button key={t.label} variant="ghost" size="icon" className="relative" aria-label={t.label} onClick={t.onClick}>
                <Icon />
                {t.badge ? <span className="num absolute top-0.5 right-0 h-4 min-w-4 rounded-lg bg-primary px-1 text-center text-[10px] leading-4 font-semibold text-primary-foreground">{t.badge}</span> : null}
              </Button>
            )
          })}
      </HeaderSlot>
    )
  return (
    <div className="absolute top-[140px] right-0 z-[3] flex flex-col gap-2">
      {tabs.map((t) => {
        const Icon = t.icon ?? ChevronLeft
        const btn = (
          <button
            key={t.label}
            type="button"
            title={t.disabled ? undefined : t.label}
            aria-disabled={t.disabled || undefined}
            onClick={t.disabled ? undefined : t.onClick}
            className={cn(
              'flex w-[30px] flex-col items-center gap-2 rounded-l-lg border border-r-0 bg-card py-2.5 text-xs font-medium text-foreground shadow-xs',
              t.disabled ? 'cursor-default text-muted-foreground opacity-55' : 'cursor-pointer hover:bg-accent',
            )}
          >
            <Icon className="size-4" />
            <span className="rotate-180 whitespace-nowrap [writing-mode:vertical-rl]">{t.label}</span>
            {t.badge ? <span className="num inline-flex h-[18px] items-center rounded-sm bg-primary px-[5px] text-primary-foreground">{t.badge}</span> : null}
          </button>
        )
        return t.disabled && t.disabledHint ? (
          <Tooltip key={t.label}>
            <TooltipTrigger asChild>{btn}</TooltipTrigger>
            <TooltipContent side="left">{t.disabledHint}</TooltipContent>
          </Tooltip>
        ) : (
          btn
        )
      })}
    </div>
  )
}

/** Single «Фільтри й налаштування» tab (pages whose panel is a later stage). */
export function RightRail({ label = 'Фільтри й налаштування', onClick }: { label?: string; onClick?: () => void }) {
  return <RailStack tabs={[{ label, onClick: onClick ?? (() => notImplemented('Права панель «Фільтри й налаштування»')) }]} />
}
