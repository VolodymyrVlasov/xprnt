import { useQuery } from '@tanstack/react-query'
import { addDays, format, getDaysInMonth, startOfMonth } from 'date-fns'
import { uk } from 'date-fns/locale'
import { ArrowRight, ChevronLeft, ChevronRight, ClipboardList, CreditCard, Globe, Mail, MessageSquare, Plus, Receipt, Send, Settings, TrendingDown, TrendingUp } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { Bar, BarChart, Cell, ReferenceLine, XAxis, YAxis } from 'recharts'

import { Segmented } from '@/components/shared/Segmented'
import { Button } from '@/components/ui/button'
import { ChartContainer, type ChartConfig, ChartTooltip } from '@/components/ui/chart'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { useCategoryProducts, useChannels, useFinance, useMonthToDate, useRevenueDaily, useRevenuePlan, useSchedule } from '@/features/dashboard/api'
import { customPeriod, type Period, presetPeriod } from '@/features/dashboard/period'
import { PeriodControl } from '@/features/dashboard/widgets/PeriodControl'
import { DayGrid, WeekGrid } from '@/features/dashboard/widgets/ScheduleWidget'
import { api } from '@/lib/api'
import { now } from '@/lib/clock'
import { formatCompact, formatInt, formatMoney, formatPercent } from '@/lib/format'
import { notImplemented } from '@/lib/notImplemented'
import { cn } from '@/lib/utils'
import type { TopCategory } from '@/types'

const COLORS = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-5)']
const range = (p: Period) => `${format(new Date(p.from), 'dd.MM.yyyy')} – ${format(new Date(p.to), 'dd.MM.yyyy')}`
const monthPeriod = () => customPeriod(startOfMonth(now()), now())

function Card({ title, sub, right, children, className }: { title?: React.ReactNode; sub?: React.ReactNode; right?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn('flex flex-col overflow-hidden rounded-lg border bg-card', className)}>
      {title && (
        <header className="card-head justify-between gap-4">
          <div className="flex min-w-0 items-baseline gap-2.5">
            <span className="flex-none">{title}</span>
            {sub && <span className="truncate text-xs font-normal text-muted-foreground">{sub}</span>}
          </div>
          {right && <div className="flex-none font-normal">{right}</div>}
        </header>
      )}
      {children}
    </section>
  )
}

function Delta({ cur, prev, vs }: { cur: number; prev: number; vs: string }) {
  const pct = prev ? ((cur - prev) / prev) * 100 : 0
  const up = pct >= 0
  return (
    <span className="flex items-center gap-1 text-[13px]">
      <span className={cn('flex items-center gap-0.5', up ? 'text-success' : 'text-destructive')}>
        {up ? <TrendingUp className="size-4" /> : <TrendingDown className="size-4" />}
        {up ? '+' : ''}
        {formatPercent(pct)}
      </span>
      <span className="text-muted-foreground">{vs}</span>
    </span>
  )
}

function Kpi({ label, icon: Icon, value, children }: { label: string; icon: typeof Receipt; value: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5 rounded-lg border bg-card p-4">
      <span className="flex items-center justify-between text-[13px] text-muted-foreground">
        {label}
        <Icon className="size-4" />
      </span>
      <span className="num text-[26px] leading-8 font-semibold">{value}</span>
      {children}
    </div>
  )
}

function TableHead({ cols }: { cols: Array<[string, 'left' | 'right']> }) {
  return (
    <thead>
      <tr className="[&>th]:h-10 [&>th]:border-b [&>th]:bg-muted [&>th]:px-3 [&>th]:text-[13px] [&>th]:font-medium [&>th]:text-muted-foreground">
        {cols.map(([l, a]) => (
          <th key={l} className={a === 'right' ? 'text-right' : 'text-left'}>
            {l}
          </th>
        ))}
      </tr>
    </thead>
  )
}

// ---------------------------------------------------------------- Фінанси

/** «Фінанси» report (Report-Finance): KPIs vs the same period of last year, revenue by month and company, table. */
export function ReportFinance() {
  const [period, setPeriod] = useState<Period>(() => presetPeriod('year'))
  const [company, setCompany] = useState('all')
  const q = useFinance(period)
  const monthly = useQuery({ queryKey: ['analytics', 'finance', 'monthly'], queryFn: () => api.get<{ months: Array<{ month: string; by_company: Array<{ company_id: string; name: string; revenue: number }> }>; unpaid: Record<string, number> }>('/analytics/finance/monthly') })
  const f = q.data
  const companies = f?.by_company ?? []
  const shown = company === 'all' ? companies : companies.filter((c) => c.company_id === company)
  const total = company === 'all' ? f?.total : shown[0]
  const data = (monthly.data?.months ?? []).map((m) => ({ label: format(new Date(`${m.month}-01`), 'LLL', { locale: uk }).replace('.', '').replace(/^./, (x) => x.toUpperCase()).slice(0, 3), ...Object.fromEntries(m.by_company.map((c) => [c.company_id, Math.round(c.revenue / 1000)])) }))
  const config = Object.fromEntries(companies.map((c, i) => [c.company_id, { label: c.name, color: COLORS[i % COLORS.length] }])) satisfies ChartConfig

  return (
    <div className="flex flex-col gap-6 pb-6">
      <div className="flex items-center gap-3">
        <span className="text-[13px] text-muted-foreground">{range(period)} · порівняння з тим самим періодом {new Date(period.from).getFullYear() - 1} р.</span>
        <div className="ml-auto flex items-center gap-2">
          <PeriodControl value={period} onChange={setPeriod} />
          <Select value={company} onValueChange={setCompany}>
            <SelectTrigger className="w-48" aria-label="Компанія">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Усі компанії</SelectItem>
              {companies.map((c) => (
                <SelectItem key={c.company_id} value={c.company_id}>
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      <div className="grid grid-cols-4 gap-4">
        {f && total ? (
          <>
            <Kpi label="Виручка" icon={CreditCard} value={formatMoney(total.revenue, 0)}>
              <Delta cur={f.total.revenue} prev={f.prev.revenue} vs={`до ${new Date(period.from).getFullYear() - 1} р.`} />
            </Kpi>
            <Kpi label="Замовлення" icon={ClipboardList} value={formatInt(total.orders)}>
              <Delta cur={f.total.orders} prev={f.prev.orders} vs={`до ${new Date(period.from).getFullYear() - 1} р.`} />
            </Kpi>
            <Kpi label="Середній чек" icon={Receipt} value={formatMoney(total.avg_check, 0)}>
              <Delta cur={f.total.avg_check} prev={f.prev.avg_check} vs={`до ${new Date(period.from).getFullYear() - 1} р.`} />
            </Kpi>
            <Kpi label="Запити на розрахунок" icon={MessageSquare} value={formatInt(total.quote_requests)}>
              <span className="flex items-center gap-2 text-[13px]">
                <Delta cur={f.total.quote_requests} prev={f.prev.quote_requests} vs="" />
                <span className="text-muted-foreground">конверсія в замовлення {Math.round((f.total.orders / Math.max(1, f.total.orders + f.total.quote_requests)) * 100)} %</span>
              </span>
            </Kpi>
          </>
        ) : (
          Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-[132px]" />)
        )}
      </div>
      <Card
        title="Виручка по місяцях за компаніями"
        sub={`${new Date(period.to).getFullYear()} рік, тис. ₴`}
        right={
          <span className="flex gap-4 text-xs text-muted-foreground">
            {companies.map((c, i) => (
              <span key={c.company_id} className="flex items-center gap-1.5">
                <span className="size-2.5 rounded-[2px]" style={{ background: COLORS[i % COLORS.length] }} />
                {c.name}
              </span>
            ))}
          </span>
        }
      >
        <div className="p-4">
          <ChartContainer config={config} className="aspect-auto h-[240px] w-full">
            <BarChart data={data} barCategoryGap={14}>
              <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fontSize: 12 }} />
              <YAxis hide />
              <ChartTooltip cursor={{ fill: 'var(--muted)' }} />
              {shown.map((c) => (
                <Bar key={c.company_id} dataKey={c.company_id} stackId="a" fill={`var(--color-${c.company_id})`} isAnimationActive={false} />
              ))}
            </BarChart>
          </ChartContainer>
        </div>
      </Card>
      <Card title="За компаніями" right={<span className="text-xs text-muted-foreground">юрособи з Система → Компанії</span>}>
        <table className="tbl tbl-sub num w-full border-collapse text-sm">
          <TableHead cols={[['Компанія', 'left'], ['Виручка', 'right'], ['Частка', 'right'], ['Замовлення', 'right'], ['Середній чек', 'right'], ['Запити на розрахунок', 'right'], ['Неоплачено', 'right'], ['', 'right']]} />
          <tbody>
            {companies.map((c) => (
              <tr key={c.company_id} className="[&>td]:h-12 [&>td]:border-b [&>td]:px-3">
                <td className="font-medium">{c.name}</td>
                <td className="text-right">{formatMoney(c.revenue, 0)}</td>
                <td className="text-right">{formatPercent((c.revenue / Math.max(1, f!.total.revenue)) * 100)}</td>
                <td className="text-right">{formatInt(c.orders)}</td>
                <td className="text-right">{formatMoney(c.avg_check, 0)}</td>
                <td className="text-right">{formatInt(c.quote_requests)}</td>
                <td className="text-right">{formatMoney(monthly.data?.unpaid[c.company_id] ?? 0, 0)}</td>
                <td className="text-right">
                  <ArrowRight className="ml-auto size-4 text-muted-foreground" />
                </td>
              </tr>
            ))}
            {f && (
              <tr className="font-semibold [&>td]:h-12 [&>td]:px-3">
                <td>Разом</td>
                <td className="text-right">{formatMoney(f.total.revenue, 0)}</td>
                <td className="text-right">100 %</td>
                <td className="text-right">{formatInt(f.total.orders)}</td>
                <td className="text-right">{formatMoney(f.total.avg_check, 0)}</td>
                <td className="text-right">{formatInt(f.total.quote_requests)}</td>
                <td className="text-right">{formatMoney(Object.values(monthly.data?.unpaid ?? {}).reduce((a, b) => a + b, 0), 0)}</td>
                <td />
              </tr>
            )}
          </tbody>
        </table>
      </Card>
    </div>
  )
}

// ---------------------------------------------------------------- Дохід по днях

const planColor = (pct: number) => (pct >= 100 ? 'var(--chart-1)' : pct >= 80 ? 'var(--chart-3)' : 'var(--chart-5)')

/** «Дохід по днях» report (Report-Revenue): daily bars against the plan, plan card, last 10 days. */
export function ReportRevenue() {
  const navigate = useNavigate()
  const [period, setPeriod] = useState<Period>(monthPeriod)
  const n = now()
  const plan = useRevenuePlan(format(n, 'yyyy-MM'))
  const series = useRevenueDaily(period, 'day')
  const mtd = useMonthToDate(format(startOfMonth(n), 'yyyy-MM-dd'), format(n, 'yyyy-MM-dd'))
  const days = getDaysInMonth(n)
  const perDay = plan.data ? plan.data.amount / days : 0
  const data = (series.data ?? []).map((p) => ({ ...p, label: format(new Date(p.date), 'dd.MM'), pct: perDay ? (p.revenue / perDay) * 100 : 0 }))
  const fact = (mtd.data ?? []).reduce((s, p) => s + p.revenue, 0)
  const expected = plan.data ? (plan.data.amount * n.getDate()) / days : 1
  const best = [...(mtd.data ?? [])].sort((a, b) => b.revenue - a.revenue)[0]
  const yMax = Math.ceil(Math.max(perDay, ...data.map((d) => d.revenue)) / 30_000) * 30_000 || 90_000

  return (
    <div className="flex flex-col gap-6 pb-6">
      <div className="flex items-center">
        <span className="text-[13px] text-muted-foreground">{range(period)}</span>
        <div className="ml-auto">
          <PeriodControl value={period} onChange={setPeriod} />
        </div>
      </div>
      <div className="grid grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] items-start gap-4">
        <Card
          title="Дохід по днях"
          right={
            <span className="flex gap-3 text-xs text-muted-foreground">
              <span className="flex items-center gap-1"><span className="size-2.5 rounded-[2px] bg-chart-1" />план виконано</span>
              <span className="flex items-center gap-1"><span className="size-2.5 rounded-[2px] bg-chart-3" />80–99 %</span>
              <span className="flex items-center gap-1"><span className="size-2.5 rounded-[2px] bg-chart-5" />менше 80 %</span>
            </span>
          }
        >
          <div className="p-4">
            <ChartContainer config={{ revenue: { label: 'Дохід' } }} className="aspect-auto h-[270px] w-full">
              <BarChart data={data} barCategoryGap={3}>
                <YAxis width={40} axisLine={false} tickLine={false} domain={[0, yMax]} ticks={[0, yMax / 3, (2 * yMax) / 3, yMax]} tickFormatter={(v: number) => formatCompact(v)} tick={{ fontSize: 12 }} />
                <XAxis dataKey="label" axisLine={false} tickLine={false} interval={4} tick={{ fontSize: 12 }} />
                <ChartTooltip cursor={{ fill: 'var(--muted)' }} />
                <ReferenceLine y={perDay} stroke="var(--foreground)" strokeOpacity={0.55} strokeWidth={2} strokeDasharray="6 4" />
                <Bar dataKey="revenue" radius={[3, 3, 0, 0]} isAnimationActive={false}>
                  {data.map((d) => (
                    <Cell key={d.date} fill={planColor(d.pct)} />
                  ))}
                </Bar>
              </BarChart>
            </ChartContainer>
          </div>
        </Card>
        <Card
          title="План доходу"
          right={
            <Button variant="outline" size="sm" onClick={() => notImplemented('Sheet «План доходу»')}>
              <Settings />
              Змінити план
            </Button>
          }
        >
          {plan.data && (
            <div className="flex flex-col gap-3 p-4">
              <span className="flex justify-between text-[13px]">
                <span>
                  План {format(n, 'LLLL', { locale: uk })} <b className="num">{formatMoney(plan.data.amount, 0)}</b>
                </span>
                <span className="num">
                  <b>{formatPercent((fact / plan.data.amount) * 100)}</b> · {formatMoney(fact, 0)}
                </span>
              </span>
              <div className="relative h-2 rounded-sm bg-muted">
                <div className="h-full rounded-sm bg-chart-1" style={{ width: `${Math.min(100, (fact / plan.data.amount) * 100)}%` }} />
                <div className="absolute -top-[3px] -bottom-[3px] w-0.5 bg-foreground" style={{ left: `${(expected / plan.data.amount) * 100}%` }} />
              </div>
              <span className="text-xs text-muted-foreground">
                Темп {formatPercent((fact / expected) * 100)} від очікуваного на сьогодні (позначка — {formatMoney(Math.round(expected), 0)})
              </span>
              <div className="grid grid-cols-3 gap-3 text-[13px]">
                <div className="flex flex-col">
                  <span className="text-xs text-muted-foreground">План на день</span>
                  <b className="num">{formatMoney(Math.round(perDay), 0)} · рівномірно</b>
                </div>
                <div className="flex flex-col">
                  <span className="text-xs text-muted-foreground">Днів з виконанням</span>
                  <b className="num">
                    {(mtd.data ?? []).filter((p) => p.revenue >= perDay).length} з {n.getDate()}
                  </b>
                </div>
                <div className="flex flex-col">
                  <span className="text-xs text-muted-foreground">Найкращий день</span>
                  <b className="num">{best ? `${format(new Date(best.date), 'dd.MM')} · ${formatMoney(best.revenue, 0)}` : '—'}</b>
                </div>
              </div>
            </div>
          )}
        </Card>
      </div>
      <Card title="Останні 10 днів" right={<span className="text-xs text-muted-foreground">натисніть день, щоб відкрити замовлення за дату</span>}>
        <table className="tbl tbl-sub num w-full border-collapse text-sm">
          <TableHead cols={[['Дата', 'left'], ['День', 'left'], ['Дохід', 'right'], ['План', 'right'], ['Виконання', 'left'], ['Замовлень', 'right']]} />
          <tbody>
            {data.slice(-10).map((d) => (
              <tr key={d.date} onClick={() => navigate('/orders')} className="cursor-pointer hover:bg-accent/60 [&>td]:h-11 [&>td]:border-b [&>td]:px-3">
                <td>{format(new Date(d.date), 'dd.MM.yyyy')}</td>
                <td>{format(new Date(d.date), 'EEEEEE', { locale: uk }).replace(/^./, (x) => x.toUpperCase())}</td>
                <td className="text-right">{formatMoney(d.revenue, 0)}</td>
                <td className="text-right text-muted-foreground">{formatMoney(Math.round(perDay), 0)}</td>
                <td>
                  <span className="flex items-center gap-3">
                    <span className="h-1.5 w-[120px] rounded-sm bg-muted">
                      <span className="block h-full rounded-sm" style={{ width: `${Math.min(100, d.pct)}%`, background: planColor(d.pct) }} />
                    </span>
                    {Math.round(d.pct)} %
                  </span>
                </td>
                <td className="text-right">{formatInt(d.orders)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  )
}

// ---------------------------------------------------------------- Категорії й товари

/** «Категорії й товари» (Report-Categories): all categories by metric on the left, top products of the chosen one. */
export function ReportCategories() {
  const navigate = useNavigate()
  const [period, setPeriod] = useState<Period>(monthPeriod)
  const [metric, setMetric] = useState<'revenue' | 'qty' | 'orders'>('revenue')
  const cats = useQuery({
    queryKey: ['analytics', 'categories', 'all', period, metric],
    queryFn: () => api.get<TopCategory[]>('/analytics/categories/top', { from: period.from, to: period.to, metric: metric === 'revenue' ? 'revenue' : 'qty', limit: 10 }),
  })
  const [picked, setPicked] = useState<string | null>(null)
  const cat = cats.data?.find((c) => c.id === picked) ?? cats.data?.[0]
  const products = useCategoryProducts(period, cat && cat.id !== 'other' ? cat.id : null)
  const total = (cats.data ?? []).reduce((s, c) => s + c.revenue, 0)
  const leader = Math.max(1, ...(products.data ?? []).map((p) => p.revenue))
  return (
    <div className="flex flex-col gap-6 pb-6">
      <div className="flex items-center">
        <span className="text-[13px] text-muted-foreground">Рейтинг за {range(period)}</span>
        <div className="ml-auto">
          <PeriodControl value={period} onChange={setPeriod} />
        </div>
      </div>
      <div className="grid grid-cols-2 items-start gap-4">
        <Card
          title="Категорії"
          right={<Segmented ariaLabel="Метрика" value={metric} onChange={setMetric} options={[{ value: 'revenue', label: 'Виручка' }, { value: 'qty', label: 'К-сть' }, { value: 'orders', label: 'Замовлення' }]} />}
        >
          <table className="tbl tbl-sub num w-full border-collapse text-sm">
            <TableHead cols={[['#', 'left'], ['Категорія', 'left'], ['Виручка', 'right'], ['Замовлень', 'right'], ['Частка', 'right'], ['', 'right']]} />
            <tbody>
              {(cats.data ?? []).map((c, i) => (
                <tr key={c.id} onClick={() => setPicked(c.id)} className={cn('cursor-pointer [&>td]:h-11 [&>td]:border-b [&>td]:px-3', cat?.id === c.id ? 'bg-accent [&>td:first-child]:shadow-[inset_3px_0_0_var(--primary)]' : 'hover:bg-accent/60')}>
                  <td className="text-muted-foreground">{i + 1}</td>
                  <td className="font-medium">{c.name}</td>
                  <td className="text-right">{formatMoney(c.revenue, 0)}</td>
                  <td className="text-right">{formatInt(c.qty)}</td>
                  <td className="text-right">{formatPercent((c.revenue / Math.max(1, total)) * 100)}</td>
                  <td className="text-right">
                    <ChevronRight className="ml-auto size-4 text-muted-foreground" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
        {cat && (
          <Card
            title={
              <span className="flex flex-col">
                <span className="text-xs font-normal">
                  <button type="button" onClick={() => setPicked(null)} className="cursor-pointer border-none bg-transparent p-0 text-primary hover:underline">
                    Усі категорії
                  </button>{' '}
                  › {cat.name}
                </span>
                Топ товарів у категорії «{cat.name}»
              </span>
            }
            right={
              <Button variant="ghost" size="sm" onClick={() => navigate(`/catalog/products?q=${encodeURIComponent(cat.name)}`)}>
                Відкрити у Виробах
                <ArrowRight />
              </Button>
            }
          >
            <table className="tbl tbl-sub num w-full border-collapse text-sm">
              <TableHead cols={[['#', 'left'], ['Товар', 'left'], ['Виручка', 'right'], ['Замовлень', 'right'], ['Від лідера', 'left']]} />
              <tbody>
                {(products.data ?? []).map((p, i) => (
                  <tr key={p.name} className="[&>td]:h-12 [&>td]:border-b [&>td]:px-3">
                    <td className="text-muted-foreground">{i + 1}</td>
                    <td className="font-medium">{p.name}</td>
                    <td className="text-right">{formatMoney(p.revenue, 0)}</td>
                    <td className="text-right">{formatInt(p.qty)}</td>
                    <td>
                      <span className="block h-1.5 w-full rounded-sm bg-muted">
                        <span className="block h-full rounded-sm bg-chart-1" style={{ width: `${(p.revenue / leader) * 100}%` }} />
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <span className="p-4 text-xs text-muted-foreground">
              {cat.name} — {formatMoney(cat.revenue, 0)}, {formatPercent((cat.revenue / Math.max(1, total)) * 100)} виручки періоду · середній чек {formatMoney(Math.round(cat.revenue / Math.max(1, cat.qty)), 0)}
            </span>
          </Card>
        )}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- Канали продажу

const CHANNEL = { site: { label: 'Сайт', icon: Globe }, telegram: { label: 'Telegram', icon: Send }, viber: { label: 'Viber', icon: MessageSquare }, email: { label: 'E-mail', icon: Mail } } as const
type Ch = keyof typeof CHANNEL

/** «Канали продажу» (Report-Channels): share cards, weekly orders by channel, comparison table. */
export function ReportChannels() {
  const [period, setPeriod] = useState<Period>(monthPeriod)
  const q = useChannels(period)
  const weekly = useQuery({ queryKey: ['analytics', 'channels', 'weekly'], queryFn: () => api.get<{ weeks: Array<Record<Ch, number> & { week: string }>; extra: Record<Ch, { new_clients: number; conversion: number | null; delta: number }> }>('/analytics/channels/weekly') })
  const rows = (q.data ?? []).filter((c) => c.channel in CHANNEL) as Array<{ channel: Ch; orders: number; revenue: number }>
  const totalOrders = rows.reduce((s, r) => s + r.orders, 0)
  const keys = Object.keys(CHANNEL) as Ch[]
  const config = Object.fromEntries(keys.map((k, i) => [k, { label: CHANNEL[k].label, color: COLORS[i] }])) satisfies ChartConfig
  return (
    <div className="flex flex-col gap-6 pb-6">
      <div className="flex items-center">
        <span className="text-[13px] text-muted-foreground">
          {range(period)} · {formatInt(totalOrders)} замовлень
        </span>
        <div className="ml-auto">
          <PeriodControl value={period} onChange={setPeriod} />
        </div>
      </div>
      <div className="grid grid-cols-4 gap-4">
        {keys.map((k, i) => {
          const r = rows.find((x) => x.channel === k)
          const I = CHANNEL[k].icon
          return (
            <div key={k} className="flex flex-col gap-1.5 rounded-lg border bg-card p-4">
              <span className="flex items-center justify-between text-[13px] text-muted-foreground">
                <span className="flex items-center gap-1.5">
                  <span className="size-2.5 rounded-[2px]" style={{ background: COLORS[i] }} />
                  {CHANNEL[k].label}
                </span>
                <I className="size-4" />
              </span>
              <span className="num text-[26px] leading-8 font-semibold">{r ? formatPercent((r.orders / Math.max(1, totalOrders)) * 100) : '—'}</span>
              <span className="num text-xs text-muted-foreground">{r ? `${formatInt(r.orders)} замовлень · ${formatMoney(r.revenue, 0)}` : ''}</span>
            </div>
          )
        })}
      </div>
      <Card title="Замовлення по тижнях за каналами" right={<span className="text-xs text-muted-foreground">останні 8 тижнів · поточний тиждень неповний</span>}>
        <div className="p-4">
          <ChartContainer config={config} className="aspect-auto h-[220px] w-full">
            <BarChart data={(weekly.data?.weeks ?? []).map((w) => ({ ...w, label: format(new Date(w.week), 'dd.MM') }))} barCategoryGap={40}>
              <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fontSize: 12 }} />
              <YAxis hide />
              <ChartTooltip cursor={{ fill: 'var(--muted)' }} />
              {keys.map((k) => (
                <Bar key={k} dataKey={k} stackId="a" fill={`var(--color-${k})`} isAnimationActive={false} />
              ))}
            </BarChart>
          </ChartContainer>
        </div>
      </Card>
      <Card title="Порівняння каналів">
        <table className="tbl tbl-sub num w-full border-collapse text-sm">
          <TableHead cols={[['Канал', 'left'], ['Замовлень', 'right'], ['Виручка', 'right'], ['Середній чек', 'right'], ['Нових клієнтів', 'right'], ['Конверсія звернень', 'right'], ['До минулого місяця', 'right']]} />
          <tbody>
            {keys.map((k, i) => {
              const r = rows.find((x) => x.channel === k)
              const x = weekly.data?.extra[k]
              return (
                <tr key={k} className="[&>td]:h-11 [&>td]:border-b [&>td]:px-3">
                  <td>
                    <span className="flex items-center gap-2">
                      <span className="size-2.5 rounded-[2px]" style={{ background: COLORS[i] }} />
                      {CHANNEL[k].label}
                    </span>
                  </td>
                  <td className="text-right">{r ? formatInt(r.orders) : '—'}</td>
                  <td className="text-right">{r ? formatMoney(r.revenue, 0) : '—'}</td>
                  <td className="text-right">{r ? formatMoney(Math.round(r.revenue / Math.max(1, r.orders)), 0) : '—'}</td>
                  <td className="text-right">{x?.new_clients ?? '—'}</td>
                  <td className="text-right">{x?.conversion ? `${x.conversion} %` : '—'}</td>
                  <td className={cn('text-right', (x?.delta ?? 0) >= 0 ? 'text-success' : 'text-destructive')}>{x ? `${x.delta >= 0 ? '+' : ''}${formatPercent(x.delta)}` : '—'}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </Card>
    </div>
  )
}

// ---------------------------------------------------------------- Графік робіт

/** «Графік робіт» page (Report-Schedule): day grid with navigation, week overview, tasks of the day. */
export function ReportSchedule() {
  const navigate = useNavigate()
  const [scope, setScope] = useState<'day' | 'week'>('day')
  const [date, setDate] = useState(() => format(now(), 'yyyy-MM-dd'))
  const day = useSchedule(date, 'day')
  const week = useSchedule(date, 'week')
  const jobs = [...(day.data?.jobs ?? [])].filter((j) => j.start.startsWith(date)).sort((a, b) => a.start.localeCompare(b.start))
  const wd = day.data?.workday
  const shift = (d: number) => setDate(format(addDays(new Date(date), d), 'yyyy-MM-dd'))
  const hm = (iso: string, plus = 0) => format(new Date(new Date(iso).getTime() + plus * 60_000), 'HH:mm')
  return (
    <div className="flex flex-col gap-6 pb-6">
      <div className="flex items-center gap-3">
        <span className="text-[13px] text-muted-foreground">
          Філія «Поділ» · графік 5/2, {wd ? `${wd.start}–${wd.end}, обід ${wd.lunch_start}–${hm(`2026-01-01T${wd.lunch_start}`, wd.lunch_minutes)}` : ''} ·{' '}
          <button type="button" onClick={() => notImplemented('Налаштування робочого графіка')} className="cursor-pointer border-none bg-transparent p-0 text-primary hover:underline">
            змінити в Налаштуваннях
          </button>
        </span>
        <div className="ml-auto flex items-center gap-2">
          <Segmented ariaLabel="Масштаб" value={scope} onChange={setScope} options={[{ value: 'day', label: 'День' }, { value: 'week', label: 'Тиждень' }]} />
          <Select value="m1" onValueChange={() => undefined}>
            <SelectTrigger className="w-64" aria-label="Обладнання">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="m1">Цифрова друкарська машина №1</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>
      <div className={cn('grid items-start gap-4', scope === 'day' ? 'grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]' : 'grid-cols-1')}>
        {scope === 'day' && (
          <Card
            title={`День · ${format(new Date(date), 'EEEE dd.MM.yyyy', { locale: uk })}`}
            right={
              <div className="flex gap-1.5">
                <Button variant="outline" size="icon-sm" aria-label="Попередній день" onClick={() => shift(-1)}>
                  <ChevronLeft />
                </Button>
                <Button variant="outline" size="sm" onClick={() => setDate(format(now(), 'yyyy-MM-dd'))}>
                  Сьогодні
                </Button>
                <Button variant="outline" size="icon-sm" aria-label="Наступний день" onClick={() => shift(1)}>
                  <ChevronRight />
                </Button>
              </div>
            }
          >
            <div className="flex flex-col gap-3 p-4">
              {day.data ? <DayGrid data={day.data} date={date} onBusy={(n) => navigate(`/orders/${n}`)} /> : <Skeleton className="h-[300px]" />}
            </div>
          </Card>
        )}
        <div className="flex flex-col gap-4">
          <Card title={`Тиждень ${week.data ? '' : ''}${format(addDays(new Date(date), -((new Date(date).getDay() + 6) % 7)), 'dd')}–${format(addDays(new Date(date), 4 - ((new Date(date).getDay() + 6) % 7)), 'dd.MM.yyyy')}`} sub="години 10–19">
            <div className="p-4">{week.data ? <WeekGrid data={week.data} /> : <Skeleton className="h-[160px]" />}</div>
          </Card>
          {scope === 'day' && (
            <Card
              title={`Завдання на ${format(new Date(date), 'dd.MM')}`}
              right={
                <Button variant="outline" size="sm" onClick={() => notImplemented('Додати завдання в графік')}>
                  <Plus />
                  Додати завдання
                </Button>
              }
            >
              <table className="tbl tbl-sub num w-full border-collapse text-sm">
                <TableHead cols={[['Час', 'left'], ['Замовлення', 'left'], ['Операція', 'left'], ['Тривалість', 'right']]} />
                <tbody>
                  {jobs.map((j) => (
                    <tr key={`${j.order_number}-${j.start}`} className="[&>td]:h-12 [&>td]:border-b [&>td]:px-3">
                      <td>
                        {hm(j.start)}–{hm(j.start, j.duration)}
                      </td>
                      <td>
                        <button type="button" onClick={() => navigate(`/orders/${j.order_number}`)} className="mono cursor-pointer border-none bg-transparent p-0 text-primary hover:underline">
                          {j.order_number}
                        </button>
                      </td>
                      <td>{j.operation}</td>
                      <td className="text-right">{j.duration} хв</td>
                    </tr>
                  ))}
                  {day.data && jobs.length === 0 && (
                    <tr>
                      <td colSpan={4} className="px-3 py-8 text-center text-muted-foreground">
                        Завдань на цей день немає
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </Card>
          )}
        </div>
      </div>
    </div>
  )
}
