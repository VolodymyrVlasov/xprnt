import { format, getDaysInMonth } from 'date-fns'
import { uk } from 'date-fns/locale'
import { Settings } from 'lucide-react'
import { Bar, BarChart, Cell, ReferenceLine, XAxis, YAxis } from 'recharts'

import { Button } from '@/components/ui/button'
import { ChartContainer, type ChartConfig, ChartTooltip } from '@/components/ui/chart'
import { useCurrentUser } from '@/features/auth/authStore'
import { now } from '@/lib/clock'
import { formatCompact, formatMoney, formatPercent } from '@/lib/format'
import { notImplemented } from '@/lib/notImplemented'
import { CAPABILITIES } from '@/lib/permissions'
import type { RevenuePlan, RevenuePoint } from '@/types'

import { useMonthToDate, useRevenueDaily, useRevenuePlan } from '../api'
import { defaultRevenuePeriod, parseYmd, type Period, usePeriodStore } from '../period'
import { WIDGETS } from '../widgetRegistry'
import { PeriodControl } from './PeriodControl'
import type { WidgetProps } from './types'
import { Legend, Swatch, WidgetCard, WidgetError, WidgetSkeleton } from './WidgetCard'

const CHART_H = 204
const X_AXIS_H = 24

const chartConfig = { revenue: { label: 'Дохід', color: 'var(--chart-1)' } } satisfies ChartConfig

type Group = 'hour' | 'day' | 'month'

/** 'yyyy-MM-dd' is a local calendar date (avoid the UTC shift of new Date('2026-11-01')). */
const toDate = (s: string) => (s.length === 10 ? parseYmd(s) : new Date(s))

function groupOf(p: Period): Group {
  if (p.preset === 'today') return 'hour'
  if (p.preset === 'year') return 'month'
  return 'day'
}

/** Plan for one bar: month plan / days (even), / 9 working hours, or the whole month for «Рік». */
function planFor(point: RevenuePoint, group: Group, plan: RevenuePlan): number {
  const d = toDate(point.date)
  if (group === 'month') return plan.amount
  const day = plan.amount / getDaysInMonth(d)
  return group === 'hour' ? day / 9 : day
}

/** ≥100 % of the day plan — chart-1, 80–99 % — chart-3, <80 % — chart-5 */
function colorFor(pct: number) {
  if (pct >= 100) return 'var(--chart-1)'
  if (pct >= 80) return 'var(--chart-3)'
  return 'var(--chart-5)'
}

function barLabel(point: RevenuePoint, group: Group) {
  const d = toDate(point.date)
  if (group === 'hour') return format(d, 'HH:mm')
  if (group === 'month') return format(d, 'LLL', { locale: uk })
  return format(d, 'dd.MM')
}

function niceMax(v: number) {
  const step = v > 300_000 ? 500_000 : v > 30_000 ? 30_000 : v > 3000 ? 3000 : 300
  return Math.max(step, Math.ceil((v * 1.05) / step) * step)
}

/** Widget-Revenue: month plan progress + bars by day coloured by % of the day plan. */
export function RevenueWidget({ w, edit }: WidgetProps) {
  const user = useCurrentUser()
  const stored = usePeriodStore((s) => s.revenue[user.id])
  const setStored = usePeriodStore((s) => s.setRevenue)
  const period = stored ?? defaultRevenuePeriod()
  const group = groupOf(period)

  const n = now()
  const monthStart = format(new Date(n.getFullYear(), n.getMonth(), 1), 'yyyy-MM-dd')
  const today = format(n, 'yyyy-MM-dd')
  const plan = useRevenuePlan(today.slice(0, 7))
  const mtd = useMonthToDate(monthStart, today)
  const series = useRevenueDaily(period, group)
  const canPlan = CAPABILITIES[user.role.role].canEditPlan

  const error = plan.error ?? mtd.error ?? series.error
  const ready = plan.data && mtd.data && series.data

  return (
    <WidgetCard
      w={w}
      edit={edit}
      icon={WIDGETS.revenue.icon}
      title="Дохід по днях"
      titleId="w-rev"
      controls={
        <>
          <PeriodControl value={period} onChange={(p) => setStored(user.id, p)} />
          {canPlan && (
            <Button variant="ghost" size="icon-sm" aria-label="Задати план доходу" title="План доходу" onClick={() => notImplemented('Sheet «План доходу»')}>
              <Settings />
            </Button>
          )}
        </>
      }
    >
      {error ? (
        <WidgetError
          error={error}
          onRetry={() => {
            void plan.refetch()
            void mtd.refetch()
            void series.refetch()
          }}
        />
      ) : !ready ? (
        <WidgetSkeleton rows={5} height={34} />
      ) : (
        <RevenueBody plan={plan.data} mtd={mtd.data} series={series.data} group={group} />
      )}
    </WidgetCard>
  )
}

function RevenueBody({ plan, mtd, series, group }: { plan: RevenuePlan; mtd: RevenuePoint[]; series: RevenuePoint[]; group: Group }) {
  const n = now()
  const days = getDaysInMonth(n)
  const fact = mtd.reduce((s, p) => s + p.revenue, 0)
  const expected = (plan.amount * n.getDate()) / days
  const pct = (fact / plan.amount) * 100
  const markerPct = (expected / plan.amount) * 100
  const monthName = format(n, 'MMMM', { locale: uk })

  const data = series.map((p) => {
    const planBar = planFor(p, group, plan)
    const pctOfPlan = planBar ? (p.revenue / planBar) * 100 : 0
    return { ...p, label: barLabel(p, group), plan: planBar, pct: pctOfPlan }
  })
  const planLine = data[0]?.plan ?? 0
  const yMax = niceMax(Math.max(planLine, ...data.map((d) => d.revenue)))
  const ticks = [0, yMax / 3, (yMax * 2) / 3, yMax]
  const xEvery = data.length > 14 ? 5 : 1

  return (
    <>
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between">
          <span>
            <span className="text-muted-foreground">План {monthName}</span> <b className="num">{formatMoney(plan.amount, 0)}</b>
          </span>
          <span className="num">
            <b>{formatPercent(pct)}</b> <span className="text-muted-foreground">· {formatMoney(fact, 0)}</span>
          </span>
        </div>
        <div className="relative h-2 rounded-sm bg-muted">
          <div className="h-full rounded-sm bg-chart-1" style={{ width: `${Math.min(100, pct)}%` }} />
          <div
            title={`Очікувано на ${format(n, 'dd.MM')}`}
            className="absolute -top-[3px] -bottom-[3px] w-0.5 bg-foreground"
            style={{ left: `${markerPct}%` }}
          />
        </div>
        <span className="text-xs leading-4 text-muted-foreground">
          Темп {formatPercent((fact / expected) * 100)} від очікуваного на сьогодні (позначка — {formatMoney(Math.round(expected), 0)})
        </span>
      </div>

      <div className="relative">
      {/* plan label on a card-coloured chip so it never sits on top of the bars */}
      <span
        className="num pointer-events-none absolute right-0 z-[1] bg-card px-1 text-xs leading-4 text-muted-foreground"
        style={{ bottom: X_AXIS_H + (planLine / yMax) * (CHART_H - 4 - X_AXIS_H) + 4 }}
      >
        план {formatMoney(Math.round(planLine), 0)}
      </span>
      <ChartContainer config={chartConfig} className="aspect-auto w-full" style={{ height: CHART_H }}>
        <BarChart data={data} margin={{ top: 4, right: 0, bottom: 0, left: 0 }} barCategoryGap={2}>
          <YAxis
            width={44}
            axisLine={false}
            tickLine={false}
            domain={[0, yMax]}
            ticks={ticks}
            tickFormatter={(v: number) => formatCompact(v)}
            tick={{ fontSize: 12 }}
          />
          <XAxis
            height={X_AXIS_H}
            dataKey="label"
            axisLine={false}
            tickLine={false}
            interval={0}
            tick={{ fontSize: 12 }}
            tickFormatter={(v: string, i: number) => (i % xEvery === 0 || i === data.length - 1 ? v : '')}
          />
          <ChartTooltip
            cursor={{ fill: 'var(--muted)' }}
            content={({ active, payload }) => {
              const p = payload?.[0]?.payload as (typeof data)[number] | undefined
              if (!active || !p) return null
              return (
                <div className="rounded-lg border bg-popover px-2.5 py-1.5 text-xs text-popover-foreground shadow-md">
                  <span className="num">
                    {p.label}: {formatMoney(p.revenue, 0)} · {Math.round(p.pct)} % плану
                  </span>
                </div>
              )
            }}
          />
          <ReferenceLine
            y={planLine}
            stroke="var(--foreground)"
            strokeOpacity={0.55}
            strokeWidth={2}
            strokeDasharray="6 4"
            ifOverflow="extendDomain"
          />
          <Bar dataKey="revenue" radius={[3, 3, 0, 0]} isAnimationActive={false}>
            {data.map((d) => (
              <Cell key={d.date} fill={colorFor(d.pct)} />
            ))}
          </Bar>
        </BarChart>
      </ChartContainer>
      </div>

      <Legend
        items={[
          { swatch: <Swatch className="bg-chart-1" />, label: 'план виконано' },
          { swatch: <Swatch className="bg-chart-3" />, label: '80–99 %' },
          { swatch: <Swatch className="bg-chart-5" />, label: 'менше 80 %' },
          {
            swatch: <span className="w-3.5 border-t-2 border-dashed border-foreground opacity-55" />,
            label: group === 'month' ? 'план на місяць' : group === 'hour' ? 'план на годину' : 'план на день',
          },
        ]}
      />
    </>
  )
}
