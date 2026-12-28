import { useQuery, useQueryClient } from '@tanstack/react-query'
import { addDays, format } from 'date-fns'
import { Calculator, History, Lock, Plus } from 'lucide-react'
import { useState } from 'react'
import { useParams } from 'react-router'
import { toast } from 'sonner'

import { ForbiddenPage } from '@/components/shared/ForbiddenPage'
import { Segmented } from '@/components/shared/Segmented'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { useCurrentUser } from '@/features/auth/authStore'
import { api, ApiError } from '@/lib/api'
import { now } from '@/lib/clock'
import { formatMoney } from '@/lib/format'
import { notImplemented } from '@/lib/notImplemented'
import { usePageTitle } from '@/lib/usePageTitle'
import { cn } from '@/lib/utils'
import type { PriceSheet, ProductPricing } from '@/types/pricing'

const num = (n: number, d = 2) => n.toLocaleString('uk-UA', { minimumFractionDigits: d, maximumFractionDigits: d })
const priceOf = (s: Pick<PriceSheet, 'cost' | 'rate' | 'rounding'>, m: number) => Math.round((s.cost * s.rate * m) / (s.rounding || 1)) * (s.rounding || 1)
const fmtDate = (d: string) => format(new Date(d), 'dd.MM.yyyy')

/** Ready product → «Ціна» (Price, Price-NewSheet; PNG only): cost, rate, multiplier tiers, price history. Admin only. */
export function PricePage() {
  const role = useCurrentUser().role.role
  if (role !== 'admin') return <ForbiddenPage />
  return <Price />
}

function Price() {
  const { sku = 'PS-A2-SAT200' } = useParams()
  const q = useQuery({ queryKey: ['pricing', sku], queryFn: () => api.get<ProductPricing>(`/prices/${encodeURIComponent(sku)}`) })
  const [tab, setTab] = useState('price')
  const [sheet, setSheet] = useState(false)
  usePageTitle(q.data?.name ?? null)
  const p = q.data
  const cur = p?.sheets[0]
  return (
    <div className="flex flex-col gap-5 pb-6">
      <div className="flex items-start justify-between gap-4">
        <div className="flex flex-col gap-1.5">
          <span className="inline-flex w-fit items-center gap-1 rounded-sm bg-muted px-2 py-0.5 text-xs font-medium">
            <Lock className="size-3" />
            Фінансові дані · лише admin
          </span>
          {p && (
            <span className="text-[13px] text-muted-foreground">
              Артикул <span className="mono">{p.article}</span> · SKU <span className="mono">{p.code}</span> · {p.category}
            </span>
          )}
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => notImplemented('Історія змін виробу')}>
            <History />
            Історія змін
          </Button>
          <Button onClick={() => setSheet(true)} disabled={!p}>
            <Plus />
            Нова ціна
          </Button>
        </div>
      </div>
      <Segmented
        ariaLabel="Розділи виробу"
        value={tab}
        onChange={(v) => (v === 'price' ? setTab(v) : notImplemented('Основне, опції та зображення виробу'))}
        className="w-full"
        options={[
          { value: 'main', label: 'Основне' },
          { value: 'price', label: 'Ціна' },
          { value: 'options', label: 'Опції' },
          { value: 'images', label: 'Зображення' },
        ]}
      />
      {!p || !cur ? (
        <Skeleton className="h-[480px]" />
      ) : (
        <>
          <div className="grid grid-cols-4 phone:grid-cols-2 gap-4">
            <Kpi label="Собівартість" value={`${num(cur.cost)} €`} sub={p.cost_note} icon />
            <Kpi label="Курс EUR/UAH" value={num(cur.rate)} sub={`встановлено вручну ${fmtDate(cur.from)}`} />
            <Kpi label="Собівартість у гривні" value={`${num(cur.cost * cur.rate)} ₴`} sub={`${num(cur.cost)} € × ${num(cur.rate)}`} />
            <Kpi label="Базовий множник" value={`× ${num(cur.multipliers[0])}`} sub={`округлення до ${cur.rounding} ₴`} />
          </div>
          <div className="grid grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] phone:grid-cols-1 items-start gap-4">
            <section className="overflow-hidden rounded-lg border bg-card">
              <header className="card-head gap-2.5">
                <span className="flex-none">Цінові пороги</span>
                <span className="truncate text-xs font-normal text-muted-foreground">Ціна за одиницю залежно від кількості в замовленні</span>
              </header>
              <table className="tbl tbl-sub num w-full border-collapse text-sm">
                <thead>
                  <tr className="[&>th]:h-10 [&>th]:border-b [&>th]:bg-muted [&>th]:px-3 [&>th]:text-[13px] [&>th]:font-medium [&>th]:text-muted-foreground">
                    <th className="text-left">Поріг</th>
                    <th className="text-right">Множник</th>
                    <th className="text-right">Розрахунок</th>
                    <th className="text-right">Ціна за од.</th>
                    <th className="text-right">Знижка від 1+</th>
                  </tr>
                </thead>
                <tbody>
                  {p.tiers.map((t, i) => {
                    const price = priceOf(cur, cur.multipliers[i])
                    const first = priceOf(cur, cur.multipliers[0])
                    return (
                      <tr key={t} className="[&>td]:h-11 [&>td]:border-b [&>td]:px-3">
                        <td>
                          <span className="rounded-sm border px-1.5 py-0.5 text-xs">{t}+</span>
                        </td>
                        <td className="text-right">× {num(cur.multipliers[i])}</td>
                        <td className="text-right text-muted-foreground">{formatMoney(cur.cost * cur.rate * cur.multipliers[i])}</td>
                        <td className="text-right font-semibold">{formatMoney(price)}</td>
                        <td className="text-right text-muted-foreground">{i === 0 ? '—' : `−${num(((first - price) / first) * 100, 1)} %`}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </section>
            <section className="overflow-hidden rounded-lg border bg-card">
              <header className="card-head justify-between">
                <span>Історія цін</span>
                <span className="text-xs font-normal text-muted-foreground">{p.sheets.length} періоди</span>
              </header>
              <ol className="m-0 flex list-none flex-col gap-4 p-4">
                {p.sheets.map((s, i) => (
                  <li key={s.id} className="relative flex gap-3 pl-1">
                    <span className={cn('mt-1.5 size-2.5 flex-none rounded-full', i === 0 ? 'bg-primary shadow-[0_0_0_3px_color-mix(in_oklab,var(--primary)_20%,transparent)]' : 'bg-muted-foreground')} />
                    <div className="flex flex-col gap-0.5 text-[13px]">
                      <span className="flex items-center gap-2">
                        <span className={cn('rounded-sm px-1.5 py-0.5 text-xs font-medium', i === 0 ? 'bg-primary text-primary-foreground' : 'bg-muted')}>{i === 0 ? 'Активна' : 'Архів'}</span>
                        <span className="num font-medium">{s.to ? `${fmtDate(s.from)} – ${fmtDate(s.to)}` : `з ${fmtDate(s.from)}`}</span>
                      </span>
                      <span className="num text-muted-foreground">
                        {s.by} · собівартість {num(s.cost)} € · курс {num(s.rate)} · 1+ = {formatMoney(s.first_price)}
                      </span>
                      {s.comment && <span className="text-xs text-muted-foreground">«{s.comment}»</span>}
                    </div>
                  </li>
                ))}
              </ol>
            </section>
          </div>
        </>
      )}
      {p && cur && sheet && <NewPriceSheet p={p} cur={cur} onClose={() => setSheet(false)} />}
    </div>
  )
}

function Kpi({ label, value, sub, icon }: { label: string; value: string; sub: string; icon?: boolean }) {
  return (
    <div className="flex flex-col gap-1.5 rounded-lg border bg-card p-4">
      <span className="flex items-center justify-between text-[13px] text-muted-foreground">
        {label}
        {icon && <Calculator className="size-4" />}
      </span>
      <span className="num text-[26px] leading-8 font-semibold">{value}</span>
      <span className="text-xs text-muted-foreground">{sub}</span>
    </div>
  )
}

/** «Нова ціна» (Price-NewSheet): effective date, rounding, cost, rate, multipliers with a live preview. */
function NewPriceSheet({ p, cur, onClose }: { p: ProductPricing; cur: PriceSheet; onClose: () => void }) {
  const qc = useQueryClient()
  const start = format(addDays(now(), 6), 'yyyy-MM-dd')
  const [from, setFrom] = useState(start)
  const [rounding, setRounding] = useState(String(cur.rounding))
  const [cost, setCost] = useState(num(cur.cost))
  const [rate, setRate] = useState(num(cur.rate))
  const [mult, setMult] = useState(cur.multipliers.map((m) => num(m)))
  const [comment, setComment] = useState('')
  const [busy, setBusy] = useState(false)
  const n = (s: string) => Number(s.replace(/\s/g, '').replace(',', '.')) || 0
  const draft = { cost: n(cost), rate: n(rate), rounding: Number(rounding) }
  const valid = draft.cost > 0 && draft.rate > 0 && from && mult.every((m) => n(m) > 0)
  return (
    <Sheet open onOpenChange={(v) => !v && onClose()}>
      <SheetContent side="right" className="w-[640px] gap-0 overflow-auto p-0 sm:max-w-[640px]">
        <SheetHeader className="border-b px-6 py-4">
          <SheetTitle className="text-lg">Нова ціна</SheetTitle>
          <SheetDescription>
            {p.name} · <span className="mono">{p.article}</span>
          </SheetDescription>
        </SheetHeader>
        <div className="flex flex-col gap-4 p-4">
          <div className="grid grid-cols-2 gap-4">
            <Field label="Діє з" hint={`Поточна ціна діятиме до ${format(addDays(new Date(from), -1), 'dd.MM.yyyy')} включно`}>
              <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="Діє з" />
            </Field>
            <Field label="Округлення">
              <Select value={rounding} onValueChange={setRounding}>
                <SelectTrigger className="w-full" aria-label="Округлення">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {['1', '5', '10'].map((r) => (
                    <SelectItem key={r} value={r}>
                      До {r} ₴
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Собівартість, €" hint={`Було ${num(cur.cost)} € · ${draft.cost ? `${draft.cost >= cur.cost ? '+' : ''}${num(((draft.cost - cur.cost) / cur.cost) * 100, 1)} %` : ''}`}>
              <Input className="num" value={cost} onChange={(e) => setCost(e.target.value)} aria-label="Собівартість" />
            </Field>
            <Field label="Курс EUR/UAH" hint={`= ${num(draft.cost * draft.rate)} ₴ собівартість у гривні`}>
              <Input className="num" value={rate} onChange={(e) => setRate(e.target.value)} aria-label="Курс" />
            </Field>
          </div>
          <div className="flex items-center justify-between">
            <span className="font-semibold">Попередній розрахунок</span>
            <span className="text-xs text-muted-foreground">оновлюється під час введення</span>
          </div>
          <table className="tbl tbl-sub num w-full border-collapse overflow-hidden rounded-md border text-sm">
            <thead>
              <tr className="[&>th]:h-9 [&>th]:border-b [&>th]:bg-muted [&>th]:px-3 [&>th]:text-[13px] [&>th]:font-medium [&>th]:text-muted-foreground">
                <th className="text-left">Поріг</th>
                <th className="text-left">Множник</th>
                <th className="text-right">Розрахунок</th>
                <th className="text-right">Нова ціна</th>
                <th className="text-right">Зараз</th>
                <th className="text-right">Різниця</th>
              </tr>
            </thead>
            <tbody>
              {p.tiers.map((t, i) => {
                const nw = priceOf(draft, n(mult[i]))
                const old = priceOf(cur, cur.multipliers[i])
                const d = nw - old
                return (
                  <tr key={t} className="[&>td]:h-12 [&>td]:border-b [&>td]:px-3">
                    <td>
                      <span className="rounded-sm border px-1.5 py-0.5 text-xs">{t}+</span>
                    </td>
                    <td>
                      <Input className="num h-9 w-[84px] text-right" value={mult[i]} onChange={(e) => setMult((m) => m.map((x, j) => (j === i ? e.target.value : x)))} aria-label={`Множник ${t}+`} />
                    </td>
                    <td className="text-right text-muted-foreground">{formatMoney(draft.cost * draft.rate * n(mult[i]))}</td>
                    <td className="text-right font-semibold">{formatMoney(nw)}</td>
                    <td className="text-right text-muted-foreground">{formatMoney(old)}</td>
                    <td className={cn('text-right', d > 0 ? 'text-warning' : d < 0 ? 'text-success' : 'text-muted-foreground')}>{d ? `${d > 0 ? '+' : '−'}${Math.abs(d)} ₴` : 'без змін'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <Field label="Коментар до зміни">
            <textarea value={comment} onChange={(e) => setComment(e.target.value)} aria-label="Коментар" className="min-h-[64px] w-full resize-y rounded-md border border-input-soft bg-background px-3.5 py-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50" />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={onClose}>
              Скасувати
            </Button>
            <Button
              disabled={!valid || busy}
              onClick={async () => {
                setBusy(true)
                try {
                  await api.post(`/prices/${encodeURIComponent(p.sku)}`, { from, cost: draft.cost, rate: draft.rate, rounding: draft.rounding, multipliers: mult.map(n), comment })
                  await qc.invalidateQueries({ queryKey: ['pricing'] })
                  toast.success('Нову ціну збережено', { description: `Діє з ${fmtDate(from)}` })
                  onClose()
                } catch (e) {
                  toast.error('Ціну не збережено', { description: e instanceof ApiError ? e.detail : undefined })
                } finally {
                  setBusy(false)
                }
              }}
            >
              Зберегти ціну
            </Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  )
}
