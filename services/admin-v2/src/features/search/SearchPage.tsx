import { ArrowRight, Building2, CircleAlert, ClipboardList, type LucideIcon, Package, SearchX, Truck, UserRound, Users, X } from 'lucide-react'
import { useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router'

import { Highlight } from '@/components/shared/Highlight'
import { JournalFooter } from '@/components/shared/JournalFooter'
import { Kbd } from '@/components/shared/Kbd'
import { StateBlock } from '@/components/shared/StateBlock'
import { CountBadge, StatusBadge } from '@/components/shared/StatusBadge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs } from '@/features/money/parts'
import { PAY_CLASS, PAY_ICON } from '@/features/orders/cells'
import { STATE_LABEL } from '@/features/shipments/model'
import { formatDate, formatInt, formatMoney, plural } from '@/lib/format'
import { PAYMENT_STATUS_LABEL } from '@/lib/status'
import { cn } from '@/lib/utils'
import type { PaymentStatus } from '@/types'

import { useSearch } from './api'
import { type ClientHit, MIN_CHARS, type OrderHit, type ProductHit, type SearchFrom, type SearchSection, type ShipmentHit } from './types'

const STEP = 50
/** rows of a section while all of them are shown together */
const SHORT = 5
const HITS: [string, string, string] = ['збіг', 'збіги', 'збігів']

const SECTIONS: Array<{ id: SearchSection; label: string; icon: LucideIcon; forms: [string, string, string] }> = [
  { id: 'clients', label: 'Клієнти', icon: Users, forms: ['клієнт', 'клієнти', 'клієнтів'] },
  { id: 'orders', label: 'Замовлення', icon: ClipboardList, forms: ['замовлення', 'замовлення', 'замовлень'] },
  { id: 'shipments', label: 'ТТН', icon: Truck, forms: ['ТТН', 'ТТН', 'ТТН'] },
  { id: 'products', label: 'Вироби', icon: Package, forms: ['виріб', 'вироби', 'виробів'] },
]
const TAB_ORDER: SearchSection[] = ['orders', 'clients', 'shipments', 'products']

/** /search?q=: results of the global search instead of the page it was opened from (Command-Search) */
export function SearchPage() {
  const [params] = useSearchParams()
  const q = (params.get('q') ?? '').trim()
  return <Results key={q} q={q} />
}

function Results({ q }: { q: string }) {
  const navigate = useNavigate()
  const from = useLocation().state as SearchFrom | null
  const [tab, setTab] = useState<'all' | SearchSection>('all')
  const [limit, setLimit] = useState(STEP)
  const query = useSearch(q, limit)
  const r = query.data
  const found = r ? SECTIONS.filter((s) => r[s.id].total > 0) : []
  const total = found.reduce((n, s) => n + r![s.id].total, 0)
  const all = tab === 'all'
  return (
    <>
      <section className="flex items-center gap-4 rounded-lg border bg-card py-3.5 pr-4 pl-5 phone:gap-2 phone:py-2.5 phone:pr-2 phone:pl-3">
        <div className="min-w-0 flex-1">
          <div className="num truncate text-base font-semibold">
            «{q}»{r && ` — ${formatInt(total)} ${plural(total, HITS)}${found.length ? ` у ${found.length} ${plural(found.length, ['розділі', 'розділах', 'розділах'])}` : ''}`}
          </div>
          {from && <div className="truncate text-sm text-muted-foreground">Результати замінили екран «{from.title}»</div>}
        </div>
        <Button variant="outline" aria-label="Завершити пошук" onClick={() => (from ? navigate(-1) : navigate('/dashboard', { replace: true }))}>
          <X />
          <span className="phone:hidden">Завершити пошук</span>
          <span className="phone:hidden">
            <Kbd>Esc</Kbd>
          </span>
        </Button>
      </section>
      {r && total > 0 && (
        <Tabs
          label="Розділи результатів"
          value={tab}
          onChange={setTab}
          items={[{ id: 'all', label: 'Усі', count: total }, ...TAB_ORDER.map((id) => ({ id, label: SECTIONS.find((s) => s.id === id)!.label, count: r[id].total }))]}
        />
      )}
      {query.isError ? (
        <StateBlock tone="error" icon={<CircleAlert />} title="Пошук не виконано">
          <Button variant="outline" onClick={() => void query.refetch()}>
            Повторити
          </Button>
        </StateBlock>
      ) : q.length < MIN_CHARS || (r && !total) ? (
        <StateBlock icon={<SearchX />} title="Нічого не знайдено" />
      ) : !r ? (
        <Skeleton className="h-80" />
      ) : (
        SECTIONS.filter((s) => (all ? r[s.id].total > 0 : s.id === tab)).map(({ id, label, icon: Icon, forms }) => {
          const n = all ? SHORT : limit
          return (
            <section key={id} aria-label={label} className="flex flex-col gap-2.5">
              <div className="flex min-h-7 items-center gap-2">
                <Icon className="size-4 text-muted-foreground" />
                <h2 className="text-base leading-6 font-semibold">{label}</h2>
                <CountBadge>{formatInt(r[id].total)}</CountBadge>
                {all && r[id].total > SHORT && (
                  <Button variant="ghost" size="sm" className="ml-auto" onClick={() => setTab(id)}>
                    Показати всі
                    <ArrowRight />
                  </Button>
                )}
              </div>
              {id === 'clients' && <Clients rows={r.clients.items.slice(0, all ? SHORT - 1 : n)} q={q} />}
              {id === 'orders' && <Orders rows={r.orders.items.slice(0, n)} q={q} />}
              {id === 'shipments' && <Shipments rows={r.shipments.items.slice(0, n)} q={q} />}
              {id === 'products' && <Products rows={r.products.items.slice(0, n)} q={q} />}
              {!all && r[id].items.length < r[id].total && <JournalFooter total={r[id].total} forms={forms} hasMore fetchingMore={query.isFetching} onMore={() => setLimit(limit + STEP)} />}
            </section>
          )
        })
      )}
    </>
  )
}

function Clients({ rows, q }: { rows: ClientHit[]; q: string }) {
  return (
    <div className="grid grid-cols-2 gap-4 phone:grid-cols-1 phone:gap-2">
      {rows.map((c) => {
        const Icon = c.kind === 'companies' ? Building2 : UserRound
        const to = `/clients/${c.kind}/${c.id}`
        return (
          <article key={c.id} className="flex items-start gap-3 rounded-lg border bg-card p-4">
            <span className="grid size-8 flex-none place-items-center rounded-full bg-muted">
              <Icon className="size-4" />
            </span>
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <Link to={to} className="truncate font-semibold text-foreground no-underline hover:underline">
                <Highlight text={c.name} q={q} />
              </Link>
              {c.sub && (
                <span className="num truncate text-xs text-muted-foreground">
                  <Highlight text={c.sub} q={q} />
                </span>
              )}
              <span className="num truncate text-[13px] text-muted-foreground">
                {[`${formatInt(c.orders)} ${plural(c.orders, ['замовлення', 'замовлення', 'замовлень'])}`, c.lastOrderAt && `останнє ${formatDate(c.lastOrderAt)}`, c.sum !== null && formatMoney(c.sum, 0)].filter(Boolean).join(' · ')}
              </span>
            </div>
            <Button asChild variant="ghost" size="sm">
              <Link to={to} className="text-foreground! no-underline">
                Відкрити
                <ArrowRight />
              </Link>
            </Button>
          </article>
        )
      })}
    </div>
  )
}

const TH = '[&>th]:h-10 [&>th]:border-b [&>th]:bg-muted [&>th]:px-3 [&>th]:text-left [&>th]:text-[13px] [&>th]:font-medium [&>th]:text-muted-foreground'
const TR = 'h-[52px] cursor-pointer hover:bg-accent [&>td]:border-b [&>td]:px-3 [&:last-child>td]:border-b-0'

function Table({ head, children }: { head: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="overflow-x-auto rounded-lg border bg-card">
      <table className="mob-list num w-full table-fixed border-collapse text-sm">
        <thead>
          <tr className={TH}>{head}</tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  )
}

function Open({ to, label }: { to: string; label: string }) {
  return (
    <Button asChild variant="ghost" size="icon-sm" aria-label={label} title="Відкрити">
      <Link to={to} className="text-foreground!" onClick={(e) => e.stopPropagation()}>
        <ArrowRight />
      </Link>
    </Button>
  )
}

function Paid({ status }: { status: PaymentStatus }) {
  const Icon = PAY_ICON[status]
  return (
    <span className={cn('inline-flex h-[22px] items-center gap-1.5 rounded-sm px-2 text-xs font-medium whitespace-nowrap', PAY_CLASS[status])}>
      <Icon className="size-3" />
      {PAYMENT_STATUS_LABEL[status]}
    </span>
  )
}

function Orders({ rows, q }: { rows: OrderHit[]; q: string }) {
  const navigate = useNavigate()
  const prices = rows.some((o) => o.total !== null)
  return (
    <Table
      head={
        <>
          <th className="w-32">Номер</th>
          <th>Клієнт · виріб</th>
          {prices && <th className="w-32 text-right!">Сума</th>}
          <th className="w-40">Статус</th>
          <th className="w-40">Оплата</th>
          <th className="w-28">Дедлайн</th>
          <th className="w-14" />
        </>
      }
    >
      {rows.map((o) => {
        const to = o.status ? `/orders/${o.number}` : `/orders/baf/${o.id}`
        return (
          <tr key={o.id} className={TR} onClick={() => navigate(to)}>
            <td className="m-l1 m-one">
              <span className="mono block truncate text-primary phone:inline">
                <Highlight text={o.number} q={q} />
              </span>
              <span className="block text-xs text-muted-foreground phone:ml-1.5 phone:inline">{formatDate(o.date)}</span>
            </td>
            <td className="m-l2">
              <span className="block truncate font-medium">
                <Highlight text={o.client} q={q} />
              </span>
              <span className="block truncate text-xs text-muted-foreground">{o.summary}</span>
            </td>
            {prices && <td className="m-r2 text-right whitespace-nowrap">{o.total !== null && formatMoney(o.total)}</td>}
            <td className="m-r1 truncate">
              {o.status ? <StatusBadge status={o.status} /> : <span className="inline-flex h-[22px] items-center rounded-sm bg-muted px-2 text-xs font-medium whitespace-nowrap text-muted-foreground">{`BAF${o.state && ` · ${o.state}`}`}</span>}
            </td>
            <td>{o.payment && <Paid status={o.payment} />}</td>
            <td>{o.deadline && formatDate(o.deadline)}</td>
            <td>
              <Open to={to} label={`Відкрити ${o.number}`} />
            </td>
          </tr>
        )
      })}
    </Table>
  )
}

function Shipments({ rows, q }: { rows: ShipmentHit[]; q: string }) {
  const navigate = useNavigate()
  return (
    <Table
      head={
        <>
          <th className="w-48">ТТН</th>
          <th className="w-36">Замовлення</th>
          <th>Отримувач</th>
          <th className="w-52">Стан</th>
          <th className="w-14" />
        </>
      }
    >
      {rows.map((s) => (
        <tr key={s.ttn + s.order} className={TR} onClick={() => navigate(`/orders/${s.order}`)}>
          <td className="mono m-l1 truncate">
            <Highlight text={s.ttn} q={q} />
          </td>
          <td className="mono m-r1 truncate text-primary">
            <Highlight text={s.order} q={q} />
          </td>
          <td className="m-l2">
            <span className="block truncate">
              <Highlight text={s.recipient} q={q} />
            </span>
            <span className="block truncate text-xs text-muted-foreground">{s.place}</span>
          </td>
          <td className="m-r2 truncate text-muted-foreground">{STATE_LABEL[s.state]}</td>
          <td>
            <Open to={`/orders/${s.order}`} label={`Відкрити ${s.order}`} />
          </td>
        </tr>
      ))}
    </Table>
  )
}

function Products({ rows, q }: { rows: ProductHit[]; q: string }) {
  const navigate = useNavigate()
  return (
    <Table
      head={
        <>
          <th>Назва</th>
          <th className="w-14" />
        </>
      }
    >
      {rows.map((p) => (
        <tr key={p.id} className={TR} onClick={() => navigate(`/catalog/products/${p.id}`)}>
          <td className="m-l1 truncate font-medium">
            <Highlight text={p.name} q={q} />
          </td>
          <td>
            <Open to={`/catalog/products/${p.id}`} label={`Відкрити ${p.name}`} />
          </td>
        </tr>
      ))}
    </Table>
  )
}
