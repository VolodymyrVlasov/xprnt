import { ArrowRight, Ban, Check, CircleAlert, ChevronDown, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Clock4, CornerDownLeft, History, Landmark, Layers, Receipt, Repeat, Truck } from 'lucide-react'
import { useState } from 'react'
import { useNavigate, useParams } from 'react-router'

import { StateBlock } from '@/components/shared/StateBlock'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { formatDateTime, formatInt, formatMoney, plural } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { RelatedDoc, RelatedType } from '@/types/orderDoc'

import { useRelated } from './api'

const TITLE: Record<RelatedType, string> = {
  baf: 'Замовлення BAF',
  merged: 'Зведене замовлення',
  payment: 'Надходження на рахунок',
  refund: 'Повернення платежу',
  fiscal: 'Фіскальний чек',
  fiscal_return: 'Чек на повернення',
  repeat: 'Повтор замовлення',
  reprint: 'Передрук (брак)',
  ttn: 'ТТН',
}
const ICON: Record<RelatedType, typeof Landmark> = { baf: History, merged: Layers, payment: Landmark, refund: CornerDownLeft, fiscal: Receipt, fiscal_return: CornerDownLeft, repeat: Repeat, reprint: Repeat, ttn: Truck }

/**
 * «Повʼязані документи» (/orders/:id/documents, Order-Related): documents created ON THE BASIS of the order
 * as a treegrid (payment → refund, fiscal check → return), summary above; ↑/↓ rows, →/← expand, Enter open.
 */
export function RelatedPage() {
  const { id = '' } = useParams()
  const ref = decodeURIComponent(id)
  const navigate = useNavigate()
  const q = useRelated(ref)
  const [collapsed, setCollapsed] = useState<string[]>([])
  const rows: Array<{ doc: RelatedDoc; level: number; parent?: string }> = []
  for (const d of q.data?.tree ?? []) {
    rows.push({ doc: d, level: 0 })
    if (!collapsed.includes(d.id)) for (const c of d.children) rows.push({ doc: c, level: 1, parent: d.id })
  }
  const total = (q.data?.tree ?? []).reduce((n, d) => n + 1 + d.children.length, 0)
  const s = q.data?.summary
  if (q.isError)
    return (
      <section className="flex flex-1 rounded-lg border bg-card">
        <StateBlock className="flex-1" tone="error" icon={<CircleAlert />} title={`Замовлення ${ref} не знайдено`} />
      </section>
    )
  const open = (d: RelatedDoc) => navigate(d.url)
  const toggle = (id: string, v?: boolean) => setCollapsed((c) => ((v ?? !c.includes(id)) ? [...new Set([...c, id])] : c.filter((x) => x !== id)))

  return (
    <>
      <div className="flex min-h-9 flex-none items-center gap-2">
        <Button variant="ghost" onClick={() => navigate(`/orders/${ref}`)}>
          <ChevronLeft />
          {ref}
        </Button>
        <div className="ml-auto flex gap-1">
          <Button variant="ghost" size="icon" aria-label="Розгорнути все" title="Розгорнути все" onClick={() => setCollapsed([])}>
            <ChevronsRight className="rotate-90" />
          </Button>
          <Button variant="ghost" size="icon" aria-label="Згорнути все" title="Згорнути все" onClick={() => setCollapsed((q.data?.tree ?? []).filter((d) => d.children.length).map((d) => d.id))}>
            <ChevronsLeft className="rotate-90" />
          </Button>
        </div>
      </div>

      <section className="grid flex-none grid-cols-4 gap-6 phone:grid-cols-2 phone:gap-3 phone:px-3 rounded-lg border bg-card px-5 py-4">
        {s ? (
          <>
            <Stat label="Надійшло" value={formatMoney(s.received)} />
            <Stat label="Повернуто" value={s.refunded ? `−${formatMoney(s.refunded)}` : formatMoney(0)} />
            <Stat label="Залишок оплати" value={formatMoney(s.balance)} />
            <div className="flex flex-col gap-0.5">
              <span className="text-xs leading-4 text-muted-foreground">Фіскалізовано</span>
              <span className="flex items-center gap-2">
                <span className="num text-[17px] font-semibold">{formatMoney(s.fiscalized)}</span>
                {Math.round((s.fiscalized + s.carried - s.balance) * 100) === 0 ? (
                  <span className="flex items-center gap-1 text-[13px] text-success">
                    <Check className="size-4" />
                    збігається
                  </span>
                ) : (
                  <span className="text-[13px] text-warning">≠ залишку оплати</span>
                )}
              </span>
            </div>
          </>
        ) : (
          Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-10" />)
        )}
      </section>

      <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border bg-card">
        <div className="min-h-0 flex-1 overflow-auto">
          <table role="treegrid" aria-label="Повʼязані документи" className="tbl num [--tbl-min:940px] w-full table-fixed border-collapse text-sm">
            <colgroup>
              <col />
              <col style={{ width: 150 }} />
              <col style={{ width: 130 }} />
              <col style={{ width: 200 }} />
              <col style={{ width: 170 }} />
              <col style={{ width: 48 }} />
            </colgroup>
            <thead>
              <tr className="[&>th]:sticky [&>th]:top-0 [&>th]:h-10 [&>th]:border-b [&>th]:bg-muted [&>th]:px-3 [&>th]:text-left [&>th]:text-[13px] [&>th]:font-medium [&>th]:text-muted-foreground">
                <th>Документ</th>
                <th>Дата й час</th>
                <th className="!text-right">Сума</th>
                <th>Стан</th>
                <th>Джерело</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map(({ doc: d, level }) => {
                const Icon = ICON[d.type]
                const hasKids = level === 0 && d.children.length > 0
                return (
                  <tr
                    key={d.id}
                    tabIndex={0}
                    aria-level={level + 1}
                    aria-expanded={hasKids ? !collapsed.includes(d.id) : undefined}
                    onClick={() => open(d)}
                    onKeyDown={(e) => {
                      const tr = e.currentTarget
                      if (e.key === 'ArrowDown') (tr.nextElementSibling as HTMLElement | null)?.focus()
                      else if (e.key === 'ArrowUp') (tr.previousElementSibling as HTMLElement | null)?.focus()
                      else if (e.key === 'ArrowRight' && hasKids) toggle(d.id, false)
                      else if (e.key === 'ArrowLeft' && hasKids) toggle(d.id, true)
                      else if (e.key === 'Enter') open(d)
                      else return
                      e.preventDefault()
                    }}
                    className="cursor-pointer outline-none hover:bg-accent/60 focus-visible:bg-accent [&>td]:border-b [&>td]:px-3 [&>td]:py-2.5"
                  >
                    <td>
                      <span className="flex items-center gap-2" style={{ paddingLeft: level * 24 }}>
                        {hasKids ? (
                          <button
                            type="button"
                            aria-label={collapsed.includes(d.id) ? 'Розгорнути' : 'Згорнути'}
                            onClick={(e) => (e.stopPropagation(), toggle(d.id))}
                            className="grid size-5 flex-none cursor-pointer place-items-center rounded-sm border-none bg-transparent p-0 text-muted-foreground hover:bg-accent"
                          >
                            {collapsed.includes(d.id) ? <ChevronRight className="size-4" /> : <ChevronDown className="size-4" />}
                          </button>
                        ) : (
                          <span className={cn('size-5 flex-none', level && 'border-b border-l border-input rounded-bl-md -mt-3 h-4')} />
                        )}
                        <Icon className="size-4 flex-none text-muted-foreground" />
                        <span className="flex min-w-0 flex-col">
                          <span className="truncate">
                            {TITLE[d.type]} · <span className="mono">{d.number}</span>
                          </span>
                          {d.note && <span className="truncate text-xs text-muted-foreground">{d.note}</span>}
                        </span>
                      </span>
                    </td>
                    <td>{formatDateTime(d.datetime)}</td>
                    <td className={cn('text-right', d.canceled && 'text-muted-foreground line-through')}>{d.amount === null ? '—' : formatMoney(d.amount)}</td>
                    <td>
                      <StateChip doc={d} />
                    </td>
                    <td className="truncate text-muted-foreground">{d.source}</td>
                    <td>
                      <ArrowRight className="size-4 text-muted-foreground" />
                    </td>
                  </tr>
                )
              })}
              {q.data && rows.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-3 py-10 text-center text-muted-foreground">
                    Документів на підставі цього замовлення ще немає
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <footer className="flex h-12 flex-none items-center justify-between border-t px-4 text-[13px] text-muted-foreground">
          <span className="num whitespace-nowrap">
            {formatInt(total)} {plural(total, ['документ', 'документи', 'документів'])}
          </span>
          <span className="phone:hidden">Друковані форми — у меню принтера в журналі й деталях замовлення</span>
        </footer>
      </section>
    </>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-xs leading-4 text-muted-foreground">{label}</span>
      <span className="num text-[17px] font-semibold">{value}</span>
    </div>
  )
}

function StateChip({ doc }: { doc: RelatedDoc }) {
  const bad = doc.canceled
  const wait = /Очікує|У дорозі/.test(doc.state)
  return (
    <span
      className={cn(
        'inline-flex h-6 items-center gap-1 rounded-sm px-2 text-xs font-medium',
        bad ? 'bg-destructive-soft text-destructive' : wait ? 'bg-warning-soft text-warning' : 'bg-success-soft text-success',
      )}
    >
      {bad ? <Ban className="size-3" /> : wait ? <Clock4 className="size-3" /> : <Check className="size-3" />}
      {doc.state}
    </span>
  )
}
