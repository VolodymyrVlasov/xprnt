import { ArrowLeft, Check, CircleAlert, Send, Trash2, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { toast } from 'sonner'

import { DocActions } from '@/components/shared/DocActions'
import { LeaveGuard } from '@/components/shared/LeaveGuard'
import { StateBlock } from '@/components/shared/StateBlock'
import { Button } from '@/components/ui/button'
import { InputWithUnit } from '@/components/ui/field'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { useBranchScope } from '@/features/branches/scope'
import { textareaClass } from '@/features/chats/view'
import { KeyValue } from '@/features/merged/parts'
import { attempt } from '@/features/money/form'
import { Card } from '@/features/money/parts'
import { nNum, parseNum } from '@/features/nomenclature/format'
import { formatDateTime, plural } from '@/lib/format'
import { usePageTitle } from '@/lib/usePageTitle'
import { cn } from '@/lib/utils'

import { useStockWrites, useTransfer } from './api'
import { qtyUnit, UNIT, validQty } from './model'
import { BranchField, Diff, DocBadge, NameCell, PickItem, Side, TableCard, td } from './parts'
import type { Balance, TransferLine, TransferView } from './types'

const cell = cn(td, 'text-right whitespace-nowrap')
const forms: [string, string, string] = ['позиція', 'позиції', 'позицій']

/** «Переміщення» (/stock/transfers/:id, Stock-Transfer); there is nothing to move with one branch */
export function TransferPage() {
  const { id = 'new' } = useParams()
  const { multi, branches } = useBranchScope()
  const q = useTransfer(id === 'new' ? null : id)
  usePageTitle(id === 'new' ? 'Нове переміщення' : `Переміщення ${q.data?.number ?? ''}`.trim())
  if (q.isError || (branches.length > 0 && !multi && id === 'new'))
    return (
      <section className="mt-2 rounded-lg border bg-card">
        <StateBlock className="min-h-[420px]" tone="error" icon={<CircleAlert />} title={q.isError ? 'Переміщення не знайдено' : 'Доступна лише одна філія'}>
          <Button variant="outline" asChild>
            <Link to="/stock">
              <ArrowLeft />
              До складу
            </Link>
          </Button>
        </StateBlock>
      </section>
    )
  if (!branches.length || (id !== 'new' && !q.data)) return <Skeleton className="w-full flex-1" />
  return q.data && q.data.state !== 'draft' ? <Accept key={q.data.state} doc={q.data} /> : <Draft key={id} doc={q.data ?? null} />
}

interface Row {
  id: string
  b: Balance
  roll: string
  qty: string
}
function Draft({ doc }: { doc: TransferView | null }) {
  const navigate = useNavigate()
  const scope = useBranchScope()
  const { saveTransfer, deleteDraft } = useStockWrites()
  const [init, setInit] = useState(() => ({
    from: doc?.branchId ?? scope.branchId ?? '',
    to: doc?.toBranchId ?? '',
    comment: doc?.comment ?? '',
    rows: (doc?.lines ?? []).flatMap((l): Row[] => {
      const b = doc!.items.find((x) => x.itemId === l.itemId && x.sizeId === l.sizeId)
      return b ? [{ id: l.id, b, roll: l.roll ?? '', qty: l.qty ? nNum(l.qty, 2) : '' }] : []
    }),
  }))
  const [form, setForm] = useState(init)
  const [busy, setBusy] = useState(false)
  const passing = useRef(false)
  const up = (p: Partial<typeof form>) => setForm((f) => ({ ...f, ...p }))
  const setRow = (id: string, p: Partial<Row>) => up({ rows: form.rows.map((r) => (r.id === id ? { ...r, ...p } : r)) })
  const have = (b: Balance) => b.byBranch?.[form.from] ?? b.onHand
  const rolls = (b: Balance) => b.rolls.filter((r) => r.branchId === form.from)
  const lines = form.rows.map((r) => ({ id: r.id, itemId: r.b.itemId, sizeId: r.b.sizeId, roll: r.roll || null, qty: r.b.carrier === 'roll' ? (rolls(r.b).find((x) => x.no === r.roll)?.restMp ?? 0) : parseNum(r.qty) || 0 }))
  const good = form.from && form.to && lines.length > 0 && lines.every((l, i) => l.qty > 0 && validQty(l.qty, form.rows[i].b.unit) && (l.roll !== null || l.qty <= have(form.rows[i].b)))
  const run = async (failed: string, p: Promise<unknown>, done: () => string) => {
    setBusy(true)
    await attempt(failed)(p, () => {
      toast.success(done())
      passing.current = true
      void navigate('/stock')
    })
    setBusy(false)
  }
  /** `stay` — «Зберегти»: the draft is written and stays open */
  const save = async (send: boolean, stay = false) => {
    const body = { fromBranchId: form.from, toBranchId: form.to, comment: form.comment, lines, send }
    if (!stay) {
      let number = ''
      return run(send ? 'Не відправлено' : 'Чернетку не збережено', saveTransfer(doc?.id ?? null, body).then((r) => (number = r.number)), () => (send ? `${number} відправлено` : `Чернетку ${number} збережено`))
    }
    setBusy(true)
    await attempt('Чернетку не збережено')(saveTransfer(doc?.id ?? null, body), (r) => {
      toast.success(`Чернетку ${r.number} збережено`)
      setInit(form)
      if (doc) return
      passing.current = true
      void navigate(`/stock/transfers/${encodeURIComponent(r.id)}`, { replace: true })
    })
    setBusy(false)
  }
  return (
    <>
      <LeaveGuard dirty={form !== init} passing={passing} name={doc ? `Переміщення ${doc.number}` : 'Нове переміщення'} />
      <div className="flex min-h-9 flex-none items-center gap-2">
        <DocActions dirty={form !== init} create={!doc} canSave={Boolean(form.from && form.to) && lines.length > 0} busy={busy} onSave={(stop) => void save(false, !stop)} onClose={() => void navigate('/stock')} />
        <Button variant="outline" disabled={busy || !good} onClick={() => void save(true)}>
          <Send />
          Відправити
        </Button>
        <DocBadge state="draft" />
        {doc && (
          <Button variant="ghost" size="icon" className="ml-auto" aria-label="Видалити чернетку" title="Видалити чернетку" disabled={busy} onClick={() => void run('Чернетку не видалено', deleteDraft(doc.id), () => `Чернетку ${doc.number} видалено`)}>
            <Trash2 />
          </Button>
        )}
      </div>
      <div className="flex min-h-0 flex-1 gap-4 phone:flex-none phone:flex-col phone:gap-3">
        <TableCard widths={[null, 140, 200, 52]} head={[{ label: 'Позиція' }, { label: 'На складі', right: true }, { label: 'Відправити', right: true }, { label: '' }]} footer={`${lines.length} ${plural(lines.length, forms)}`}>
          {form.rows.map((r) => (
            <tr key={r.id} style={{ height: 60 }}>
              <NameCell name={r.b.name} sub={[r.b.size, r.b.carrier === 'roll' && 'рулон'].filter(Boolean).join(' · ')} />
              <td className={cell}>{qtyUnit(have(r.b), r.b.unit)}</td>
              <td className={cell}>
                {r.b.carrier === 'roll' ? (
                  <Select value={r.roll} onValueChange={(roll) => setRow(r.id, { roll })}>
                    <SelectTrigger className="num w-full" aria-label={`Рулон: ${r.b.name}`}>
                      <SelectValue placeholder={rolls(r.b).length ? 'Рулон' : 'Рулонів немає'} />
                    </SelectTrigger>
                    <SelectContent>
                      {rolls(r.b)
                        .filter((x) => x.no === r.roll || !form.rows.some((y) => y.roll === x.no))
                        .map((x) => (
                          <SelectItem key={x.no} value={x.no}>
                            {x.no} · {qtyUnit(x.restMp, 'mp')}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <InputWithUnit unit={UNIT[r.b.unit]} aria-label={`Відправити: ${r.b.name}`} aria-invalid={parseNum(r.qty) > have(r.b) || undefined} value={r.qty} onChange={(e) => setRow(r.id, { qty: e.target.value })} />
                )}
              </td>
              <td className={cn(td, 'px-1 text-center')}>
                <Button variant="ghost" size="icon-sm" aria-label={`Прибрати ${r.b.name}`} title="Прибрати рядок" onClick={() => up({ rows: form.rows.filter((x) => x !== r) })}>
                  <X />
                </Button>
              </td>
            </tr>
          ))}
          <tr style={{ height: 60 }}>
            <td colSpan={4} className={td}>
              <PickItem text={null} branchId={form.from || null} disabled={!form.from} onPick={(b) => up({ rows: [...form.rows, { id: crypto.randomUUID(), b, roll: '', qty: '' }] })} />
            </td>
          </tr>
        </TableCard>
        <Side>
          <Card title="Переміщення">
            <div className="flex flex-col gap-4 p-4">
              {/* the rolls and balances of another branch are different */}
              <BranchField label="Звідки" value={form.from} except={form.to} disabled={form.rows.length > 0} onChange={(from) => up({ from })} />
              <BranchField label="Куди" value={form.to} except={form.from} onChange={(to) => up({ to })} />
            </div>
          </Card>
          <Card title="Коментар">
            <div className="p-4">
              <textarea className={textareaClass} value={form.comment} aria-label="Коментар" onChange={(e) => up({ comment: e.target.value })} />
            </div>
          </Card>
        </Side>
      </div>
    </>
  )
}

function Accept({ doc }: { doc: TransferView }) {
  const navigate = useNavigate()
  const { nameOf } = useBranchScope()
  const { acceptTransfer, cancelTransfer } = useStockWrites()
  const [got, setGot] = useState<Record<string, string>>(() => Object.fromEntries(doc.lines.map((l) => [l.id, nNum(l.received ?? l.qty, 2)])))
  const [busy, setBusy] = useState(false)
  const item = (l: TransferLine) => doc.items.find((x) => x.itemId === l.itemId && x.sizeId === l.sizeId)
  const received = Object.fromEntries(doc.lines.map((l) => [l.id, parseNum(got[l.id])]))
  const good = doc.lines.every((l) => received[l.id] >= 0 && received[l.id] <= l.qty && validQty(received[l.id], item(l)?.unit ?? 'mp'))
  const lost = doc.lines.filter((l) => received[l.id] < l.qty)
  const diff = (l: TransferLine) => (Number.isFinite(received[l.id]) ? Math.round((received[l.id] - l.qty) * 100) / 100 : null)
  const act = async (failed: string, p: Promise<unknown>, text: string) => {
    setBusy(true)
    await attempt(failed)(p, () => toast.success(text))
    setBusy(false)
  }
  return (
    <>
      <div className="flex min-h-9 flex-none items-center gap-2">
        {doc.canAccept && (
          <Button disabled={busy || !good} onClick={() => void act('Не прийнято', acceptTransfer(doc.id, received), `${doc.number} прийнято`)}>
            <Check />
            Прийняти
          </Button>
        )}
        {doc.state === 'transit' && (
          <Button variant="ghost" disabled={busy} onClick={() => void act('Не скасовано', cancelTransfer(doc.id), `${doc.number} скасовано`)}>
            Скасувати відправлення
          </Button>
        )}
        {doc.state !== 'transit' && (
          <Button variant="outline" onClick={() => void navigate('/stock')}>
            <ArrowLeft />
            До складу
          </Button>
        )}
        <DocBadge state={doc.state} type="transfer" />
      </div>
      <div className="flex min-h-0 flex-1 gap-4 phone:flex-none phone:flex-col phone:gap-3">
        <TableCard widths={[null, 130, 160, 110]} head={[{ label: 'Позиція' }, { label: 'Відправлено', right: true }, { label: 'Прийнято', right: true }, { label: 'Різниця', right: true }]} footer={`${doc.lines.length} ${plural(doc.lines.length, forms)}`}>
          {doc.lines.map((l) => {
            const b = item(l)
            const unit = b?.unit ?? 'mp'
            return (
              <tr key={l.id} style={{ height: 60 }}>
                <NameCell name={b?.name ?? 'Позицію видалено'} sub={[b?.size, l.roll].filter(Boolean).join(' · ')} />
                <td className={cell}>{qtyUnit(l.qty, unit)}</td>
                <td className={cell}>
                  {doc.canAccept ? <InputWithUnit unit={UNIT[unit]} aria-label={`Прийнято: ${b?.name}`} aria-invalid={!(received[l.id] <= l.qty) || undefined} value={got[l.id]} onChange={(e) => setGot({ ...got, [l.id]: e.target.value })} /> : l.received === null ? '—' : qtyUnit(l.received, unit)}
                </td>
                <td className={cell}>
                  <Diff n={doc.canAccept || l.received !== null ? diff(l) : null} />
                </td>
              </tr>
            )
          })}
        </TableCard>
        <Side>
          <Card title="Переміщення">
            <div className="flex flex-col gap-2.5 p-4 text-sm">
              <KeyValue label="Звідки">{nameOf(doc.branchId)}</KeyValue>
              <KeyValue label="Куди">{nameOf(doc.toBranchId)}</KeyValue>
              {doc.sent && (
                <>
                  <KeyValue label="Відправлено">{formatDateTime(doc.sent.at)}</KeyValue>
                  <KeyValue label="Хто відправив">{doc.sent.by}</KeyValue>
                </>
              )}
              {doc.accepted && (
                <>
                  <KeyValue label="Прийнято">{formatDateTime(doc.accepted.at)}</KeyValue>
                  <KeyValue label="Хто прийняв">{doc.accepted.by}</KeyValue>
                </>
              )}
              {doc.comment && <KeyValue label="Коментар">{doc.comment}</KeyValue>}
            </div>
          </Card>
          {lost.length > 0 && (doc.canAccept || doc.lossNo) && (
            <Card title="Нестача">
              <div className="flex flex-col gap-2.5 p-4 text-sm">
                {lost.map((l) => (
                  <div key={l.id} className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0 truncate text-muted-foreground">{item(l)?.name}</span>
                    <span className="num flex-none">{qtyUnit(-diff(l)!, item(l)?.unit ?? 'mp')}</span>
                  </div>
                ))}
                <KeyValue label="Причина">Втрачено в дорозі</KeyValue>
                {doc.lossNo && <KeyValue label="Списання">{doc.lossNo}</KeyValue>}
              </div>
            </Card>
          )}
        </Side>
      </div>
    </>
  )
}
