import { useNavigate } from 'react-router'
import { ArrowRight, ChartNoAxesColumn, CircleAlert, Columns3, EyeOff, GripVertical, type LucideIcon } from 'lucide-react'

import { StateBlock } from '@/components/shared/StateBlock'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { ApiError } from '@/lib/api'
import { notImplemented } from '@/lib/notImplemented'
import { cn } from '@/lib/utils'
import type { WidgetWidth } from '@/types'

const SPAN: Record<WidgetWidth, string> = { 1: 'col-span-1', 2: 'col-span-2 phone:col-span-1', 3: 'col-span-3 phone:col-span-1' }

export interface EditProps {
  editing: boolean
  onHide?: () => void
  onCycleWidth?: () => void
  dragHandlers?: Pick<React.HTMLAttributes<HTMLElement>, 'onDragStart' | 'onDragOver' | 'onDrop' | 'onDragEnd'>
  dragging?: boolean
}

/** «Відкрити звіт» → the report page of the widget */
const REPORT_ROUTE: Record<string, string> = { Фінанси: '/analytics/finance', 'Дохід по днях': '/analytics/revenue', 'Топ-5 категорій': '/analytics/categories', 'Канали продажу': '/analytics/channels', 'Графік виробництва': '/production/schedule' }

/** Widget = compact report: header (icon · title · controls · «Відкрити звіт») + body (xprnt .wg). */
export function WidgetCard({
  w,
  icon: Icon,
  title,
  titleId,
  controls,
  action = 'Відкрити звіт',
  onAction,
  badge,
  children,
  edit,
  bodyClassName,
}: {
  w: WidgetWidth
  icon: LucideIcon
  title: string
  titleId: string
  controls?: React.ReactNode
  action?: string | null
  onAction?: () => void
  badge?: React.ReactNode
  children: React.ReactNode
  edit?: EditProps
  bodyClassName?: string
}) {
  const editing = edit?.editing
  const navigate = useNavigate()
  const openReport = onAction ?? (() => (REPORT_ROUTE[title] ? navigate(REPORT_ROUTE[title]) : notImplemented(`Сторінка звіту «${title}»`)))
  return (
    <section
      aria-labelledby={titleId}
      draggable={editing || undefined}
      {...(editing ? edit?.dragHandlers : {})}
      className={cn(
        'flex min-w-0 flex-col overflow-hidden rounded-lg border bg-card text-card-foreground',
        SPAN[w],
        editing && 'outline-2 outline-offset-4 outline-input outline-dashed',
        edit?.dragging && 'opacity-50',
      )}
    >
      <div className="card-head flex-wrap">
        {editing && (
          <span className="grid cursor-grab place-items-center text-muted-foreground" title="Перетягнути">
            <GripVertical className="size-4" />
          </span>
        )}
        <Icon className="size-4 flex-none" />
        <h2 id={titleId} className="m-0 min-w-0 flex-1 text-sm leading-5 font-semibold whitespace-nowrap">
          <button type="button" className="cursor-pointer border-none bg-transparent p-0 text-inherit hover:underline" onClick={openReport}>
            {title}
          </button>
        </h2>
        {badge}
        {controls && <div className="contents phone:order-last phone:flex phone:basis-full phone:items-center phone:gap-1 phone:overflow-x-auto">{controls}</div>}
        {editing ? (
          <span className="flex items-center gap-0.5">
            <Button variant="ghost" size="icon-sm" aria-label="Сховати віджет" title="Сховати віджет" onClick={edit?.onHide}>
              <EyeOff />
            </Button>
            <Button variant="ghost" size="icon-sm" aria-label="Ширина віджета" title={`Ширина: ${w}/3`} onClick={edit?.onCycleWidth}>
              <Columns3 />
            </Button>
          </span>
        ) : (
          action && (
            <Button variant="ghost" size="icon-sm" aria-label={action} title={action} onClick={openReport}>
              <ArrowRight />
            </Button>
          )
        )}
      </div>
      <div className={cn('flex flex-1 flex-col gap-3.5 p-4', bodyClassName)}>{children}</div>
    </section>
  )
}

export function WidgetError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return (
    <StateBlock
      className="py-8"
      tone="error"
      icon={<CircleAlert />}
      title="Не вдалося завантажити"
      text={error instanceof ApiError ? error.detail : 'Спробуйте ще раз.'}
    >
      <Button variant="outline" size="sm" onClick={onRetry}>
        Повторити
      </Button>
    </StateBlock>
  )
}

export function WidgetSkeleton({ rows = 4, height = 20 }: { rows?: number; height?: number }) {
  return (
    <div className="flex flex-col gap-3" aria-busy="true" aria-label="Завантаження">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} style={{ height }} className="w-full" />
      ))}
    </div>
  )
}

/** the period has no money yet */
export function NoSales() {
  return <StateBlock className="py-8" icon={<ChartNoAxesColumn />} title="За цей період оплат немає" />
}

/** Legend swatch 10×10 */
export function Swatch({ className, style }: { className?: string; style?: React.CSSProperties }) {
  return <span className={cn('size-2.5 flex-none rounded-[2px]', className)} style={style} />
}

export function Legend({ items }: { items: Array<{ swatch: React.ReactNode; label: string }> }) {
  return (
    <div className="flex flex-wrap items-center gap-3.5">
      {items.map((i) => (
        <span key={i.label} className="flex items-center gap-1.5">
          {i.swatch}
          <span className="text-xs leading-4 text-muted-foreground">{i.label}</span>
        </span>
      ))}
    </div>
  )
}
