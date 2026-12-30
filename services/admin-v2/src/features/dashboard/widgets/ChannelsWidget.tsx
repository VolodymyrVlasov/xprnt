import { Globe, Mail, MessageSquare, Send, Store } from 'lucide-react'

import { formatInt, formatMoney, formatPercent } from '@/lib/format'
import type { ChannelStat } from '@/types'

import { useChannels } from '../api'
import { WIDGETS } from '../widgetRegistry'
import type { WidgetProps } from './types'
import { Swatch, WidgetCard, WidgetError, WidgetSkeleton } from './WidgetCard'

/** Fixed channel order and colours chart-1…4 (not by ranking). */
const CHANNELS: Array<{ id: ChannelStat['channel']; label: string; icon: typeof Globe; color: string }> = [
  { id: 'site', label: 'Сайт', icon: Globe, color: 'var(--chart-1)' },
  { id: 'telegram', label: 'Telegram', icon: Send, color: 'var(--chart-2)' },
  { id: 'viber', label: 'Viber', icon: MessageSquare, color: 'var(--chart-3)' },
  { id: 'email', label: 'E-mail', icon: Mail, color: 'var(--chart-4)' },
]
/** orders made in the office: a row only when there are some, else the shares would hide them */
const OFFICE = { id: 'offline', label: 'Офлайн', icon: Store, color: 'var(--chart-5)' } as const

/** Widget-Channels: bar = share of orders; row: share %, orders, revenue. */
export function ChannelsWidget({ w, edit, period }: WidgetProps) {
  const q = useChannels(period)
  const shown = q.data?.some((c) => c.channel === 'offline' && (c.orders || c.revenue)) ? [...CHANNELS, OFFICE] : CHANNELS
  const total = q.data?.reduce((s, c) => s + c.orders, 0) ?? 0

  return (
    <WidgetCard w={w} edit={edit} icon={WIDGETS.channels.icon} title="Канали продажу" titleId="w-ch">
      {q.isError ? (
        <WidgetError error={q.error} onRetry={() => q.refetch()} />
      ) : !q.data ? (
        <WidgetSkeleton rows={5} />
      ) : (
        <>
          <div className="flex h-3 gap-0.5 overflow-hidden rounded-md" role="img" aria-label="Частка замовлень за каналами">
            {shown.map((c) => {
              const s = q.data.find((d) => d.channel === c.id)
              return <div key={c.id} className="h-full" style={{ width: `${total ? ((s?.orders ?? 0) / total) * 100 : 0}%`, background: c.color }} />
            })}
          </div>
          <div className="flex flex-col gap-2.5">
            {shown.map((c) => {
              const s = q.data.find((d) => d.channel === c.id) ?? { orders: 0, revenue: 0 }
              const Icon = c.icon
              return (
                <div key={c.id} className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2">
                    <Swatch style={{ background: c.color }} />
                    <Icon className="size-4" />
                    {c.label}
                  </span>
                  <span className="num text-right">
                    <b className="font-semibold">{formatPercent(total ? (s.orders / total) * 100 : 0)}</b>{' '}
                    <span className="text-muted-foreground">
                      · {formatInt(s.orders)} зам. · {formatMoney(s.revenue, 0)}
                    </span>
                  </span>
                </div>
              )
            })}
          </div>
        </>
      )}
    </WidgetCard>
  )
}
