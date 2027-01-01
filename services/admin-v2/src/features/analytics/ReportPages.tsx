import { format, startOfMonth } from 'date-fns'
import { uk } from 'date-fns/locale'
import { ArrowRight, ChevronRight, CircleAlert, ClipboardList, CreditCard, Globe, Mail, MessageSquare, Receipt, Send, Settings, Store, TrendingDown, TrendingUp } from 'lucide-react'
import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { Bar, BarChart, Cell, ReferenceLine, XAxis, YAxis } from 'recharts'

import { Segmented } from '@/components/shared/Segmented'
import { StateBlock } from '@/components/shared/StateBlock'
import { Button } from '@/components/ui/button'
import { ChartContainer, type ChartConfig, ChartTooltip } from '@/components/ui/chart'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { useCurrentUser } from '@/features/auth/authStore'
import { chosenBranch, ALL_BRANCHES } from '@/features/branches/scope'
import { type CategoryMetric, useCategories, useCategoryProducts, useChannels, useChannelWeeks, useFinance, useFinanceMonths, useMonthToDate, useRevenueDaily, useRevenuePlan } from '@/features/dashboard/api'
import { customPeriod, lastYear, type Period, parseYmd, presetPeriod, prevRange } from '@/features/dashboard/period'
import { DISTRIBUTION, monthProgress, planColor, planLine as lineOf, planPct } from '@/features/dashboard/plan'
import { PlanSheet } from '@/features/dashboard/PlanSheet'
import { PeriodControl } from '@/features/dashboard/widgets/PeriodControl'
import { NoSales } from '@/features/dashboard/widgets/WidgetCard'
import { FinanceTabs } from '@/features/distribution/parts'
import { type JournalFilters, openReported } from '@/features/orders/filters'
import { ApiError } from '@/lib/api'
import { now } from '@/lib/clock'
import { formatCompact, formatInt, formatMoney, formatPercent, formatRange } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { SalesChannel } from '@/types'

import { categorySheets, channelSheets, financeSheets, revenueSheets } from './exportData'
import { ExportRail } from './ExportRail'

const COLORS = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-5)']
const range = (p: Period) => `${format(parseYmd(p.from), 'dd.MM.yyyy')} – ${format(parseYmd(p.to), 'dd.MM.yyyy')}`
const average = (revenue: number, orders: number) => (orders ? formatMoney(revenue / orders, 0) : '—')
const share = (part: number, whole: number) => (whole > 0 ? formatPercent((part / whole) * 100) : '—')

/** opens «Замовлення» with the orders the number was counted from */
function useOpenOrders() {
  const navigate = useNavigate()
  const user = useCurrentUser()
  return (f: Pick<JournalFilters, 'paid'> & Partial<JournalFilters>) => {
    // the money belongs to the branch that accepts
    const branch = chosenBranch()
    openReported(`${user.id}:${user.role.role}`, { branch: branch && branch !== ALL_BRANCHES ? branch : null, ...f })
    void navigate('/orders')
  }
}

type Query = { isError: boolean; error: unknown; refetch: () => unknown }
/** the answers on the page belong to the chosen period and can go into a file */
const ready = (...of: { isError: boolean; isPlaceholderData: boolean }[]) => of.every((x) => !x.isError && !x.isPlaceholderData)
/** the first failed request of a report instead of its body */
function Failed({ of }: { of: Query[] }) {
  const q = of.find((x) => x.isError)
  if (!q) return null
  return (
    <section className="rounded-lg border bg-card">
      <StateBlock className="min-h-[360px]" tone="error" icon={<CircleAlert />} title="Не вдалося завантажити звіт" text={q.error instanceof ApiError ? q.error.detail : undefined}>
        <Button variant="outline" onClick={() => of.filter((x) => x.isError).forEach((x) => x.refetch())}>
          Повторити
        </Button>
      </StateBlock>
    </section>
  )
}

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
  // nothing to compare with
  if (prev <= 0) return <span className="text-[13px] text-muted-foreground">— {vs}</span>
  const pct = ((cur - prev) / prev) * 100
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
      <span className="num text-[26px] leading-8 font-semibold whitespace-nowrap phone:text-[20px]">{value}</span>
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
  const openOrders = useOpenOrders()
  const was = lastYear(period)
  const q = useFinance(period, was)
  const monthly = useFinanceMonths(period)
  const f = q.data
  const companies = f?.by_company ?? []
  const shown = company === 'all' ? companies : companies.filter((c) => c.company_id === company)
  const total = company === 'all' ? f?.total : shown[0]
  const prev = company === 'all' ? f?.prev : shown[0]?.prev
  const vs = `до ${was.from.getFullYear()} р.`
  const unpaid = (id: string) => monthly.data?.unpaid[id] ?? 0
  const data = (monthly.data?.months ?? []).map((m) => ({ label: format(parseYmd(`${m.month}-01`), 'LLL', { locale: uk }).replace('.', '').replace(/^./, (x) => x.toUpperCase()).slice(0, 3), ...Object.fromEntries(m.by_company.map((c) => [c.company_id, Math.round(c.revenue / 1000)])) }))
  const config = Object.fromEntries(companies.map((c, i) => [c.company_id, { label: c.name, color: COLORS[i % COLORS.length] }])) satisfies ChartConfig

  return (
    <div className="flex flex-col gap-6 pb-6">
      <div className="flex flex-wrap items-center gap-3">
        <FinanceTabs value="report" />
        <span className="text-[13px] text-muted-foreground">{range(period)} · порівняння з тим самим періодом {was.from.getFullYear()} р.</span>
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
      <Failed of={[q, monthly]} />
      <ExportRail
        report="Фінанси"
        period={period}
        extra={[['Компанія', company === 'all' ? 'Усі компанії' : (shown[0]?.name ?? '—')]]}
        sheets={f && monthly.data && ready(q, monthly) ? () => financeSheets(f, monthly.data, company, `${was.from.getFullYear()} р.`) : null}
      />
      <div className="grid grid-cols-4 phone:grid-cols-2 gap-4">
        {f && total && prev ? (
          <>
            <Kpi label="Виручка" icon={CreditCard} value={formatMoney(total.revenue, 0)}>
              <Delta cur={total.revenue} prev={prev.revenue} vs={vs} />
            </Kpi>
            <Kpi label="Замовлення" icon={ClipboardList} value={formatInt(total.orders)}>
              <Delta cur={total.orders} prev={prev.orders} vs={vs} />
            </Kpi>
            <Kpi label="Середній чек" icon={Receipt} value={average(total.revenue, total.orders)}>
              <Delta cur={total.avg_check} prev={prev.avg_check} vs={vs} />
            </Kpi>
            <Kpi label="Запити на розрахунок" icon={MessageSquare} value={formatInt(total.quote_requests)}>
              <span className="flex items-center gap-2 text-[13px]">
                <Delta cur={total.quote_requests} prev={prev.quote_requests} vs="" />
                <span className="text-muted-foreground">конверсія в замовлення {total.orders + total.quote_requests ? `${Math.round((total.orders / (total.orders + total.quote_requests)) * 100)} %` : '—'}</span>
              </span>
            </Kpi>
          </>
        ) : (
          Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-[132px]" />)
        )}
      </div>
      <Card
        title="Виручка по місяцях за компаніями"
        sub={`${period.to.slice(0, 4)} рік, тис. ₴`}
        right={
          <span className="flex gap-4 text-xs text-muted-foreground">
            {shown.map((c) => (
              <span key={c.company_id} className="flex items-center gap-1.5">
                <span className="size-2.5 rounded-[2px]" style={{ background: COLORS[companies.indexOf(c) % COLORS.length] }} />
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
            {shown.map((c) => (
              <tr key={c.company_id} title="Відкрити замовлення компанії" onClick={() => openOrders({ paid: { from: period.from, to: period.to }, seller: { id: c.company_id, name: c.name } })} className="cursor-pointer hover:bg-accent/60 [&>td]:h-12 [&>td]:border-b [&>td]:px-3">
                <td className="font-medium">{c.name}</td>
                <td className="text-right">{formatMoney(c.revenue, 0)}</td>
                <td className="text-right">{share(c.revenue, f!.total.revenue)}</td>
                <td className="text-right">{formatInt(c.orders)}</td>
                <td className="text-right">{average(c.revenue, c.orders)}</td>
                <td className="text-right">{formatInt(c.quote_requests)}</td>
                <td className="text-right">{formatMoney(unpaid(c.company_id), 0)}</td>
                <td className="text-right">
                  <ArrowRight className="ml-auto size-4 text-muted-foreground" />
                </td>
              </tr>
            ))}
            {f && company === 'all' && (
              <tr className="font-semibold [&>td]:h-12 [&>td]:px-3">
                <td>Разом</td>
                <td className="text-right">{formatMoney(f.total.revenue, 0)}</td>
                <td className="text-right">{share(f.total.revenue, f.total.revenue)}</td>
                <td className="text-right">{formatInt(f.total.orders)}</td>
                <td className="text-right">{average(f.total.revenue, f.total.orders)}</td>
                <td className="text-right">{formatInt(f.total.quote_requests)}</td>
                <td className="text-right">{formatMoney(companies.reduce((a, c) => a + unpaid(c.company_id), 0), 0)}</td>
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

/** «Дохід по днях» report (Report-Revenue): daily bars against the plan, plan card, last 10 days. */
export function ReportRevenue() {
  const openOrders = useOpenOrders()
  const [planning, setPlanning] = useState(false)
  const [period, setPeriod] = useState<Period>(monthPeriod)
  const n = now()
  const plan = useRevenuePlan(format(n, 'yyyy-MM'))
  const series = useRevenueDaily(period, 'day')
  const mtd = useMonthToDate(format(startOfMonth(n), 'yyyy-MM-dd'), format(n, 'yyyy-MM-dd'))
  const line = lineOf(series.data ?? [])
  const data = (series.data ?? []).map((p) => ({ ...p, label: format(parseYmd(p.date), 'dd.MM'), pct: planPct(p) }))
  const month = monthProgress(mtd.data ?? [])
  const { fact, expected, best } = month
  const amount = plan.data?.amount ?? null
  const yMax = Math.ceil(Math.max(line, ...data.map((d) => d.revenue)) / 30_000) * 30_000 || 90_000

  return (
    <div className="flex flex-col gap-6 pb-6">
      <div className="flex items-center">
        <span className="text-[13px] text-muted-foreground">{range(period)}</span>
        <div className="ml-auto">
          <PeriodControl value={period} onChange={setPeriod} />
        </div>
      </div>
      <Failed of={[series, plan, mtd]} />
      <ExportRail report="Дохід по днях" period={period} sheets={series.data && ready(series) ? () => revenueSheets(series.data) : null} />
      <div className="grid grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] phone:grid-cols-1 items-start gap-4">
        <Card
          title="Дохід по днях"
          right={
            line > 0 && <span className="flex gap-3 text-xs text-muted-foreground">
              <span className="flex items-center gap-1"><span className="size-2.5 rounded-[2px] bg-chart-1" />план виконано</span>
              <span className="flex items-center gap-1"><span className="size-2.5 rounded-[2px] bg-chart-3" />80–99 %</span>
              <span className="flex items-center gap-1"><span className="size-2.5 rounded-[2px] bg-chart-5" />менше 80 %</span>
            </span>
          }
        >
          <div className="p-4">
            <ChartContainer config={{ revenue: { label: 'Дохід' } }} className="aspect-auto h-[270px] w-full">
              <BarChart data={data} barCategoryGap={3}>
                <YAxis width={40} axisLine={false} tickLine={false} domain={[Math.min(0, ...data.map((d) => d.revenue)), yMax]} ticks={[0, yMax / 3, (2 * yMax) / 3, yMax]} tickFormatter={(v: number) => formatCompact(v)} tick={{ fontSize: 12 }} />
                <XAxis dataKey="label" axisLine={false} tickLine={false} interval={data.length > 10 ? Math.ceil(data.length / 7) : 0} tick={{ fontSize: 12 }} />
                <ChartTooltip cursor={{ fill: 'var(--muted)' }} />
                {line > 0 && <ReferenceLine y={line} stroke="var(--foreground)" strokeOpacity={0.55} strokeWidth={2} strokeDasharray="6 4" />}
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
            <Button variant="outline" size="sm" onClick={() => setPlanning(true)}>
              <Settings />
              {amount === null ? 'Задати план' : 'Змінити план'}
            </Button>
          }
        >
          <PlanSheet open={planning} onClose={() => setPlanning(false)} />
          {plan.data && amount === null && (
            <span className="flex justify-between p-4 text-[13px]">
              <span className="text-muted-foreground">План {format(n, 'LLLL', { locale: uk })} не задано</span>
              <b className="num">{formatMoney(fact, 0)}</b>
            </span>
          )}
          {plan.data && amount !== null && (
            <div className="flex flex-col gap-3 p-4">
              <span className="flex justify-between text-[13px]">
                <span>
                  План {format(n, 'LLLL', { locale: uk })} <b className="num">{formatMoney(amount, 0)}</b>
                </span>
                <span className="num">
                  <b>{formatPercent((fact / amount) * 100)}</b> · {formatMoney(fact, 0)}
                </span>
              </span>
              <div className="relative h-2 rounded-sm bg-muted">
                <div className="h-full rounded-sm bg-chart-1" style={{ width: `${Math.min(100, (fact / amount) * 100)}%` }} />
                <div className="absolute -top-[3px] -bottom-[3px] w-0.5 bg-foreground" style={{ left: `${(expected / amount) * 100}%` }} />
              </div>
              <span className="text-xs text-muted-foreground">
                Темп {expected ? formatPercent((fact / expected) * 100) : '—'} від очікуваного на сьогодні (позначка — {formatMoney(Math.round(expected), 0)})
              </span>
              <div className="grid grid-cols-3 phone:grid-cols-2 gap-3 text-[13px]">
                <div className="flex flex-col">
                  <span className="text-xs text-muted-foreground">План на день</span>
                  <b className="num">{formatMoney(Math.round(lineOf(mtd.data ?? [])), 0)} · {DISTRIBUTION[plan.data.distribution]}</b>
                </div>
                <div className="flex flex-col">
                  <span className="text-xs text-muted-foreground">Днів з виконанням</span>
                  <b className="num">
                    {month.done} з {month.days}
                  </b>
                </div>
                <div className="flex flex-col">
                  <span className="text-xs text-muted-foreground">Найкращий день</span>
                  <b className="num">{best ? `${format(parseYmd(best.date), 'dd.MM')} · ${formatMoney(best.revenue, 0)}` : '—'}</b>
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
              <tr key={d.date} onClick={() => openOrders({ paid: { from: d.date, to: d.date } })} className="cursor-pointer hover:bg-accent/60 [&>td]:h-11 [&>td]:border-b [&>td]:px-3">
                <td>{format(parseYmd(d.date), 'dd.MM.yyyy')}</td>
                <td>{format(parseYmd(d.date), 'EEEEEE', { locale: uk }).replace(/^./, (x) => x.toUpperCase())}</td>
                <td className="text-right">{formatMoney(d.revenue, 0)}</td>
                <td className="text-right text-muted-foreground">{d.plan === null ? '—' : formatMoney(Math.round(d.plan), 0)}</td>
                <td>
                  {d.pct === null || !d.plan ? '—' : <span className="flex items-center gap-3">
                    <span className="h-1.5 w-[120px] rounded-sm bg-muted">
                      <span className="block h-full rounded-sm" style={{ width: `${Math.max(0, Math.min(100, d.pct))}%`, background: planColor(d.pct) }} />
                    </span>
                    {Math.round(d.pct)} %
                  </span>}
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
  const [metric, setMetric] = useState<CategoryMetric>('revenue')
  const cats = useCategories(period, metric)
  const [params, setParams] = useSearchParams()
  const picked = params.get('category')
  const setPicked = (id: string | null) => setParams(id ? { category: id } : {}, { replace: true })
  const pieces = metric === 'qty'
  const cat = cats.data?.find((c) => c.id === picked) ?? cats.data?.[0]
  const products = useCategoryProducts(period, cat && cat.id !== 'other' ? cat.id : null, metric, 10)
  const total = (cats.data ?? []).reduce((s, c) => s + c.revenue, 0)
  const value = (x: { revenue: number; qty: number; pieces: number }) => (metric === 'revenue' ? x.revenue : pieces ? x.pieces : x.qty)
  const leader = Math.max(1, ...(products.data ?? []).map(value))
  return (
    <div className="flex flex-col gap-6 pb-6">
      <div className="flex items-center">
        <span className="text-[13px] text-muted-foreground">Рейтинг за {range(period)}</span>
        <div className="ml-auto">
          <PeriodControl value={period} onChange={setPeriod} />
        </div>
      </div>
      <Failed of={[cats, products]} />
      <ExportRail
        report="Категорії й товари"
        period={period}
        sheets={
          cats.data && ready(cats) && (!cat || cat.id === 'other' || (products.data && ready(products)))
            ? () => categorySheets(cats.data, cat && cat.id !== 'other' && products.data ? { name: cat.name, products: products.data } : null)
            : null
        }
      />
      <div className="grid grid-cols-2 phone:grid-cols-1 items-start gap-4">
        <Card
          title="Категорії"
          right={<Segmented ariaLabel="Метрика" value={metric} onChange={setMetric} options={[{ value: 'revenue', label: 'Виручка' }, { value: 'qty', label: 'К-сть' }, { value: 'orders', label: 'Замовлення' }]} />}
        >
          <table className="tbl tbl-sub num w-full border-collapse text-sm">
            <TableHead cols={[['#', 'left'], ['Категорія', 'left'], ['Виручка', 'right'], [pieces ? 'К-сть' : 'Замовлень', 'right'], ['Частка', 'right'], ['', 'right']]} />
            <tbody>
              {(cats.data ?? []).map((c, i) => (
                <tr key={c.id} onClick={() => setPicked(c.id)} className={cn('cursor-pointer [&>td]:h-11 [&>td]:border-b [&>td]:px-3', cat?.id === c.id ? 'bg-accent [&>td:first-child]:shadow-[inset_3px_0_0_var(--primary)]' : 'hover:bg-accent/60')}>
                  <td className="text-muted-foreground">{i + 1}</td>
                  <td className="font-medium">{c.name}</td>
                  <td className="text-right">{formatMoney(c.revenue, 0)}</td>
                  <td className="text-right">{formatInt(pieces ? c.pieces : c.qty)}</td>
                  <td className="text-right">{share(c.revenue, total)}</td>
                  <td className="text-right">
                    <ChevronRight className="ml-auto size-4 text-muted-foreground" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {cats.data?.length === 0 && <NoSales />}
        </Card>
        {cat && cat.id !== 'other' && (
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
              <TableHead cols={[['#', 'left'], ['Товар', 'left'], ['Виручка', 'right'], [pieces ? 'К-сть' : 'Замовлень', 'right'], ['Від лідера', 'left']]} />
              <tbody>
                {(products.data ?? []).map((p, i) => (
                  <tr key={p.id} className="[&>td]:h-12 [&>td]:border-b [&>td]:px-3">
                    <td className="text-muted-foreground">{i + 1}</td>
                    <td className="font-medium">{p.name}</td>
                    <td className="text-right">{formatMoney(p.revenue, 0)}</td>
                    <td className="text-right">{formatInt(pieces ? p.pieces : p.qty)}</td>
                    <td>
                      <span className="block h-1.5 w-full rounded-sm bg-muted">
                        <span className="block h-full rounded-sm bg-chart-1" style={{ width: `${(Math.max(0, value(p)) / leader) * 100}%` }} />
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <span className="p-4 text-xs text-muted-foreground">
              {cat.name} — {formatMoney(cat.revenue, 0)}, {share(cat.revenue, total)} виручки періоду · середній чек {average(cat.revenue, cat.qty)}
            </span>
          </Card>
        )}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- Канали продажу

const CHANNEL = { site: { label: 'Сайт', icon: Globe }, telegram: { label: 'Telegram', icon: Send }, viber: { label: 'Viber', icon: MessageSquare }, email: { label: 'E-mail', icon: Mail }, offline: { label: 'Офлайн', icon: Store } } as const
type Ch = SalesChannel

/** «Канали продажу» (Report-Channels): share cards, weekly orders by channel, comparison table. */
export function ReportChannels() {
  const [period, setPeriod] = useState<Period>(monthPeriod)
  const q = useChannels(period)
  const weekly = useChannelWeeks(period)
  const openOrders = useOpenOrders()
  const prev = prevRange(period)
  // orders made in the office: shown only when there are some
  const office = q.data?.some((c) => c.channel === 'offline' && (c.orders || c.revenue)) || weekly.data?.weeks.some((w) => w.offline)
  const keys = (Object.keys(CHANNEL) as Ch[]).filter((k) => k !== 'offline' || office)
  const rows = q.data ?? []
  const totalOrders = rows.reduce((s, r) => s + r.orders, 0)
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
      <Failed of={[q, weekly]} />
      <ExportRail
        report="Канали продажу"
        period={period}
        sheets={q.data && weekly.data && ready(q, weekly) ? () => channelSheets(keys, (k) => CHANNEL[k].label, q.data, weekly.data, formatRange(prev.from, prev.to)) : null}
      />
      <div className={cn('grid phone:grid-cols-2 gap-4', office ? 'grid-cols-5' : 'grid-cols-4')}>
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
              <span className="num text-[26px] leading-8 font-semibold whitespace-nowrap phone:text-[20px]">{r ? share(r.orders, totalOrders) : '—'}</span>
              <span className="num text-xs text-muted-foreground">{r ? `${formatInt(r.orders)} замовлень · ${formatMoney(r.revenue, 0)}` : ''}</span>
            </div>
          )
        })}
      </div>
      <Card title="Замовлення по тижнях за каналами" right={<span className="text-xs text-muted-foreground">останні 8 тижнів · поточний тиждень неповний</span>}>
        <div className="p-4">
          <ChartContainer config={config} className="aspect-auto h-[220px] w-full">
            <BarChart data={(weekly.data?.weeks ?? []).map((w) => ({ ...w, label: format(parseYmd(w.week), 'dd.MM') }))} barCategoryGap={40}>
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
          <TableHead cols={[['Канал', 'left'], ['Замовлень', 'right'], ['Виручка', 'right'], ['Середній чек', 'right'], ['Нових клієнтів', 'right'], ['Конверсія звернень', 'right'], [`До ${formatRange(prev.from, prev.to)}`, 'right']]} />
          <tbody>
            {keys.map((k, i) => {
              const r = rows.find((x) => x.channel === k)
              const x = weekly.data?.extra[k]
              return (
                <tr key={k} onClick={() => openOrders({ paid: { from: period.from, to: period.to }, channels: [k] })} className="cursor-pointer hover:bg-accent/60 [&>td]:h-11 [&>td]:border-b [&>td]:px-3">
                  <td>
                    <span className="flex items-center gap-2">
                      <span className="size-2.5 rounded-[2px]" style={{ background: COLORS[i] }} />
                      {CHANNEL[k].label}
                    </span>
                  </td>
                  <td className="text-right">{r ? formatInt(r.orders) : '—'}</td>
                  <td className="text-right">{r ? formatMoney(r.revenue, 0) : '—'}</td>
                  <td className="text-right">{r ? average(r.revenue, r.orders) : '—'}</td>
                  <td className="text-right">{x?.new_clients ?? '—'}</td>
                  <td className="text-right">{x?.conversion == null || k === 'site' ? '—' : `${x.conversion} %`}</td>
                  <td className={cn('text-right', x?.delta != null && (x.delta >= 0 ? 'text-success' : 'text-destructive'))}>{x?.delta != null ? `${x.delta >= 0 ? '+' : ''}${formatPercent(x.delta)}` : '—'}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </Card>
    </div>
  )
}
