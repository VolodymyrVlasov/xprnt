import { ArrowLeft, Ban, Check, CircleAlert, ListChecks, Printer, RefreshCw, Search, X } from 'lucide-react'
import { Fragment, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { toast } from 'sonner'

import { StateBlock } from '@/components/shared/StateBlock'
import { Button } from '@/components/ui/button'
import { InputWithUnit } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { useCurrentUser } from '@/features/auth/authStore'
import { KeyValue } from '@/features/merged/parts'
import { showError } from '@/features/merged/showError'
import { attempt } from '@/features/money/form'
import { Card, Tabs } from '@/features/money/parts'
import { formatDateTime, formatInt, formatMoney, plural } from '@/lib/format'
import { usePageTitle } from '@/lib/usePageTitle'
import { cn } from '@/lib/utils'

import { useCount, useStockWrites } from './api'
import { byGroup, countSummary, parseFact, qtyText, sum, UNIT, validQty } from './model'
import { Dash, Diff, DocBadge, NameCell, Side, TableCard, td, Zero } from './parts'
import { printTable } from './print'
import { COUNT_REASONS, type CountReason, type CountRow, type CountView } from './types'

const cell = cn(td, 'text-right whitespace-nowrap')

/** «Переоблік» (/stock/counts/:id): counting (Count-Fill), then the differences (Count-Review) */
export function CountPage() {
  const { id = '' } = useParams()
  const q = useCount(id)
  const admin = useCurrentUser().role.role === 'admin'
  const [review, setReview] = useState(false)
  usePageTitle(`Переоблік ${q.data?.number ?? ''}`.trim())
  if (q.isError)
    return (
      <section className="mt-2 rounded-lg border bg-card">
        <StateBlock className="min-h-[420px]" tone="error" icon={<CircleAlert />} title="Переоблік не знайдено">
          <Button variant="outline" asChild>
            <Link to="/stock">
              <ArrowLeft />
              До складу
            </Link>
          </Button>
        </StateBlock>
      </section>
    )
  if (!q.data)
    return (
      <div className="flex flex-1 flex-col gap-4" aria-busy>
        <Skeleton className="h-9 w-96" />
        <Skeleton className="w-full flex-1" />
      </div>
    )
  const done = q.data.state === 'posted'
  return admin && (review || done) ? <Review doc={q.data} onBack={() => setReview(false)} /> : <Fill doc={q.data} onReview={admin ? () => setReview(true) : null} />
}

type Tab = 'all' | 'left' | 'diff'
const match: Record<Tab, (r: CountRow) => boolean> = { all: () => true, left: (r) => r.fact === null, diff: (r) => r.diff !== null && r.diff !== 0 }

function Fill({ doc, onReview }: { doc: CountView; onReview: (() => void) | null }) {
  const navigate = useNavigate()
  const { dropCount, setFact } = useStockWrites()
  const [tab, setTab] = useState<Tab>('all')
  const [q, setQ] = useState<string | null>(null)
  // a counted row must not leave the tab «Не пораховані» under the hands: the list is fixed until the tab changes
  const [kept, setKept] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const open = doc.state === 'counting'
  const book = doc.showBook
  const text = (q ?? '').trim().toLowerCase()
  const rows = doc.rows.filter((r) => (match[tab](r) || kept.includes(r.id)) && (!text || [r.name, r.roll ?? ''].some((x) => x.toLowerCase().includes(text))))
  const counted = doc.rows.filter((r) => r.fact !== null).length
  const save = async (r: CountRow, value: string) => {
    setKept((k) => [...k, r.id])
    await setFact(doc.id, r.id, { text: value })
  }
  const drop = async () => {
    setBusy(true)
    await attempt('Переоблік не скасовано')(dropCount(doc.id), () => {
      toast.success(`${doc.number} скасовано`)
      void navigate('/stock')
    })
    setBusy(false)
  }
  const print = () =>
    printTable(
      `Переоблік ${doc.number}`,
      `Почато ${formatDateTime(doc.startedAt)}`,
      [{ label: 'Позиція' }, { label: 'Розмір' }, ...(book ? [{ label: 'Має бути', right: true }] : []), { label: 'Факт', blank: true }],
      rows.map((r) => [[r.name, r.roll].filter(Boolean).join(' · '), r.size, ...(book ? [r.expected === null ? '' : `${qtyText(r.expected)} ${UNIT[r.unit]}`] : []), '']),
    )
  const head = [{ label: 'Позиція' }, ...(book ? ['Облік', 'У роботі', 'Має бути'].map((label) => ({ label, right: true })) : []), { label: 'Факт', right: true }, ...(book ? [{ label: 'Різниця', right: true }] : []), { label: 'Хто рахував' }]
  return (
    <>
      <div className="flex min-h-9 flex-none flex-wrap items-center gap-2">
        {open && onReview && (
          <Button size="main" disabled={!counted} onClick={onReview}>
            <ListChecks />
            Перевірити різницю
          </Button>
        )}
        {open ? (
          <Button variant="ghost" disabled={busy} onClick={() => void drop()}>
            Скасувати переоблік
          </Button>
        ) : (
          <Button variant="outline" onClick={() => void navigate('/stock')}>
            <ArrowLeft />
            До складу
          </Button>
        )}
        <Tabs<Tab>
          label="Рядки переобліку"
          value={tab}
          onChange={(t) => (setTab(t), setKept([]))}
          items={[{ id: 'all', label: 'Усі', count: doc.rows.length }, { id: 'left', label: 'Не пораховані', count: doc.rows.length - counted }, ...(book ? [{ id: 'diff' as const, label: 'З різницею', count: doc.rows.filter(match.diff).length }] : [])]}
        />
        <DocBadge state={doc.state} />
        <div className="ml-auto flex items-center gap-1">
          {q !== null && <Input autoFocus className="h-9 w-56" value={q} aria-label="Пошук позиції" onChange={(e) => setQ(e.target.value)} />}
          <Button variant="ghost" size="icon" aria-label={q === null ? 'Пошук' : 'Закрити пошук'} title={q === null ? 'Пошук' : 'Закрити пошук'} onClick={() => setQ(q === null ? '' : null)}>
            {q === null ? <Search /> : <X />}
          </Button>
          <Button variant="ghost" size="icon" aria-label="Друкувати бланк" title="Друкувати бланк" disabled={!rows.length} onClick={print}>
            <Printer />
          </Button>
        </div>
      </div>
      <TableCard widths={[null, ...(book ? [100, 96, 100] : []), 208, ...(book ? [96] : []), 168]} head={head} footer={`Пораховано ${formatInt(counted)} з ${formatInt(doc.rows.length)}`}>
        {byGroup(rows).map((g) => {
          const all = doc.rows.filter((r) => r.groupId === g.id)
          return (
            <Fragment key={g.id}>
              <tr>
                <td colSpan={head.length} className="h-9 border-b bg-muted/60 px-4 text-[13px]">
                  <b className="font-semibold">{g.name}</b>{' '}
                  <span className="text-muted-foreground">
                    {all.filter((r) => r.fact !== null).length} з {all.length}
                  </span>
                </td>
              </tr>
              {g.rows.map((r) => (
                <tr key={r.id} style={{ height: 56 }}>
                  <NameCell name={r.name} sub={[r.size, r.roll].filter(Boolean).join(' · ')} />
                  {book && (
                    <>
                      <td className={cell}>{r.book === null ? <Dash /> : <Zero n={r.book} />}</td>
                      <td className={cell}>{r.inWork === null ? <Dash /> : <Zero n={r.inWork} />}</td>
                      <td className={cell}>{r.expected === null ? <Dash /> : <Zero n={r.expected} />}</td>
                    </>
                  )}
                  <td className={cell}>
                    <FactInput row={r} disabled={!open} onSave={(v) => save(r, v)} />
                  </td>
                  {book && (
                    <td className={cell}>
                      <Diff n={r.diff} />
                    </td>
                  )}
                  <td className={cn(td, 'truncate text-[13px] text-muted-foreground')}>{r.who ?? '—'}</td>
                </tr>
              ))}
            </Fragment>
          )
        })}
        {!rows.length && (
          <tr>
            <td colSpan={head.length} className="h-40 text-center text-muted-foreground">
              {text ? 'Нічого не знайдено' : tab === 'left' ? 'Усе пораховано' : 'Різниці немає'}
            </td>
          </tr>
        )}
      </TableCard>
    </>
  )
}

/** saved when the field is left; Enter goes to the next one; a sum «3*250+120» is welcome */
function FactInput({ row, disabled, onSave }: { row: CountRow; disabled: boolean; onSave: (v: string) => Promise<void> }) {
  const [draft, setDraft] = useState<string | null>(null)
  const value = draft ?? row.text
  const fact = parseFact(value)
  const bad = Boolean(value.trim()) && (fact === null || !validQty(fact, row.unit))
  const commit = async () => {
    if (draft === null || bad) return
    if (draft.trim() !== row.text)
      try {
        await onSave(draft)
      } catch (e) {
        showError('Факт не збережено')(e)
        return
      }
    setDraft(null)
  }
  return (
    <InputWithUnit
      unit={UNIT[row.unit]}
      data-fact
      aria-label={`Факт: ${row.name} ${row.size} ${row.roll ?? ''}`.trim()}
      aria-invalid={bad || undefined}
      title={fact !== null && /[*+x×х]/i.test(value) ? `= ${qtyText(fact)}` : undefined}
      disabled={disabled}
      value={value}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => void commit()}
      onKeyDown={(e) => {
        if (e.key !== 'Enter') return
        const all = [...document.querySelectorAll<HTMLInputElement>('input[data-fact]')]
        const next = all[all.indexOf(e.currentTarget) + 1]
        if (next) next.focus()
        else e.currentTarget.blur()
      }}
    />
  )
}

const NO_REASON = 'none'
function Review({ doc, onBack }: { doc: CountView; onBack: () => void }) {
  const navigate = useNavigate()
  const { cancelDocument, postCount, setFact } = useStockWrites()
  const [busy, setBusy] = useState(false)
  const open = doc.state === 'counting'
  const rows = doc.rows.filter(match.diff)
  const s = useMemo(() => countSummary(doc.rows), [doc.rows])
  const people = new Set(doc.rows.flatMap((r) => r.who ?? [])).size
  const change = async (r: CountRow, b: { text?: string; reason?: CountReason | null }) => {
    setBusy(true)
    await attempt('Не збережено')(setFact(doc.id, r.id, b), () => undefined)
    setBusy(false)
  }
  const act = async (failed: string, p: Promise<unknown>, text: string) => {
    setBusy(true)
    await attempt(failed)(p, () => {
      toast.success(text)
      void navigate('/stock')
    })
    setBusy(false)
  }
  const money = (n: number) => `${n > 0 ? '+' : ''}${formatMoney(n).replace('-', '−')}`
  return (
    <>
      <div className="flex min-h-9 flex-none items-center gap-2">
        {open ? (
          <>
            <Button disabled={busy || !s.counted} onClick={() => void act('Переоблік не проведено', postCount(doc.id), `${doc.number} проведено`)}>
              <Check />
              Провести
            </Button>
            <Button variant="outline" onClick={onBack}>
              Повернутися до підрахунку
            </Button>
          </>
        ) : (
          <Button variant="outline" onClick={() => void navigate('/stock')}>
            <ArrowLeft />
            До складу
          </Button>
        )}
        <DocBadge state={doc.state} />
        {doc.state === 'posted' && (
          <Button variant="ghost" className="ml-auto" disabled={busy} onClick={() => void act('Проведення не скасовано', cancelDocument(doc.id), `${doc.number}: проведення скасовано`)}>
            <Ban />
            Скасувати проведення
          </Button>
        )}
      </div>
      <div className="flex min-h-0 flex-1 gap-4 phone:flex-none phone:flex-col phone:gap-3">
        <TableCard
          widths={[null, 92, 70, 88, 100, 180, 48]}
          head={[{ label: 'Позиція' }, { label: 'Має бути', right: true }, { label: 'Факт', right: true }, { label: 'Різниця', right: true }, { label: 'Сума, ₴', right: true }, { label: 'Причина' }, { label: '' }]}
          footer={`${rows.length} ${plural(rows.length, ['позиція', 'позиції', 'позицій'])} з різницею`}
        >
          {rows.map((r) => (
            <tr key={r.id} style={{ height: 60 }}>
              <NameCell name={r.name} sub={[r.size, r.roll].filter(Boolean).join(' · ')} />
              <td className={cell}>{qtyText(r.expected!)}</td>
              <td className={cell}>{qtyText(r.fact!)}</td>
              <td className={cell}>
                <Diff n={r.diff} />
              </td>
              <td className={cell}>{r.amount === null ? <Dash /> : `${r.amount > 0 ? '+' : ''}${sum(r.amount)}`}</td>
              <td className={td}>
                <Select value={r.reason ?? NO_REASON} disabled={!open || busy} onValueChange={(v) => void change(r, { reason: v === NO_REASON ? null : (v as CountReason) })}>
                  <SelectTrigger className={cn('w-full', !r.reason && 'text-muted-foreground')} aria-label={`Причина: ${r.name}`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NO_REASON}>Не вказано</SelectItem>
                    {COUNT_REASONS.map((x) => (
                      <SelectItem key={x} value={x}>
                        {x}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </td>
              <td className={cn(td, 'px-1 text-center')}>
                {open && (
                  <Button variant="ghost" size="icon-sm" aria-label={`Перерахувати ${r.name}`} title="Перерахувати" disabled={busy} onClick={() => void change(r, { text: '' })}>
                    <RefreshCw />
                  </Button>
                )}
              </td>
            </tr>
          ))}
          {!rows.length && (
            <tr>
              <td colSpan={7} className="h-40 text-center text-muted-foreground">
                Різниці немає
              </td>
            </tr>
          )}
        </TableCard>
        <Side>
          <Card title="Підсумок">
            <div className="flex flex-col gap-2.5 p-4 text-sm">
              <KeyValue label="Пораховано">
                {formatInt(s.counted)} з {formatInt(s.total)}
              </KeyValue>
              <KeyValue label="Без різниці">{formatInt(s.same)}</KeyValue>
              <KeyValue label="Нестача">{money(s.shortage)}</KeyValue>
              <KeyValue label="Надлишок">{money(s.surplus)}</KeyValue>
              <KeyValue label="Разом" strong>
                {money(Math.round((s.shortage + s.surplus) * 100) / 100)}
              </KeyValue>
            </div>
          </Card>
          <Card title="Переоблік">
            <div className="flex flex-col gap-2.5 p-4 text-sm">
              <KeyValue label={open ? 'Почато' : 'Проведено'}>{formatDateTime(doc.startedAt)}</KeyValue>
              <KeyValue label="Рахували">
                {people} {plural(people, ['працівник', 'працівники', 'працівників'])}
              </KeyValue>
              <KeyValue label="Не пораховано">{formatInt(s.total - s.counted)}</KeyValue>
            </div>
          </Card>
        </Side>
      </div>
    </>
  )
}
