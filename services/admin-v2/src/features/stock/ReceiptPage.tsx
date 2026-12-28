import { ArrowLeft, Ban, Check, CircleAlert, Trash2, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { toast } from 'sonner'

import { DateInput } from '@/components/shared/DateInput'
import { LeaveGuard } from '@/components/shared/LeaveGuard'
import { StateBlock } from '@/components/shared/StateBlock'
import { Button } from '@/components/ui/button'
import { Field, InputWithUnit } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { useCurrentUser } from '@/features/auth/authStore'
import { useBranchScope } from '@/features/branches/scope'
import { textareaClass } from '@/features/chats/view'
import { attempt } from '@/features/money/form'
import { Card, Note } from '@/features/money/parts'
import { useSuppliers } from '@/features/nomenclature/api'
import { nDec, nNum, parseNum } from '@/features/nomenclature/format'
import { now } from '@/lib/clock'
import { formatMoney, plural } from '@/lib/format'
import { usePageTitle } from '@/lib/usePageTitle'
import { cn } from '@/lib/utils'

import { useBalanceSearch, useDuplicate, useReceiptDoc, useStockWrites } from './api'
import { costChanges, lineQty, lineSum, pricedQty, priceFromSum, qtyUnit, sum, UNIT, validQty } from './model'
import { BranchField, DocBadge, NameCell, PickItem, Side, TableCard, td } from './parts'
import type { Balance, ReceiptLine, ReceiptView } from './types'

/** a row as it is typed */
interface Row {
  id: string
  b: Balance
  packs: string
  perPack: string
  price: string
  /** the sum of the invoice while it is typed; otherwise it follows the price */
  sum: string | null
}
const num = (s: string) => {
  const n = parseNum(s)
  return Number.isFinite(n) && n >= 0 ? n : 0
}
const toLine = (r: Row): ReceiptLine => {
  const l = { id: r.id, itemId: r.b.itemId, sizeId: r.b.sizeId, packs: num(r.packs), perPack: num(r.perPack) }
  return { ...l, price: r.sum !== null ? priceFromSum(num(r.sum), l, r.b) : num(r.price) || null }
}
const newRow = (b: Balance): Row => ({ id: crypto.randomUUID(), b, packs: '1', perPack: b.perPack ? nNum(b.perPack, 2) : '', price: b.costUah ? nNum(b.costUah, 2) : '', sum: null })
const today = () => {
  const d = now()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** «Надходження» (/stock/receipts/:id, Stock-Receipt) */
export function ReceiptPage() {
  const { id = 'new' } = useParams()
  const [params] = useSearchParams()
  const isNew = id === 'new'
  const q = useReceiptDoc(isNew ? null : id)
  // ?item= from the card of a roll item
  const item = params.get('item')
  const start = useBalanceSearch(item ?? '', null, isNew && Boolean(item))
  usePageTitle(isNew ? 'Нове надходження' : `Надходження ${id}`)
  if (q.isError)
    return (
      <section className="mt-2 rounded-lg border bg-card">
        <StateBlock className="min-h-[420px]" tone="error" icon={<CircleAlert />} title={`Надходження ${id} не знайдено`}>
          <Button variant="outline" asChild>
            <Link to="/stock">
              <ArrowLeft />
              До складу
            </Link>
          </Button>
        </StateBlock>
      </section>
    )
  if ((!isNew && !q.data) || (isNew && item && !start.data && !start.isError))
    return (
      <div className="flex flex-1 flex-col gap-4" aria-busy>
        <Skeleton className="h-9 w-80" />
        <Skeleton className="w-full flex-1" />
      </div>
    )
  const first = item ? start.data?.items.find((b) => b.id.split(':')[0] === params.get('id')) : undefined
  return <ReceiptForm key={`${id}:${q.data?.state}`} doc={q.data ?? null} first={first} />
}

function ReceiptForm({ doc, first }: { doc: ReceiptView | null; first: Balance | undefined }) {
  const navigate = useNavigate()
  const admin = useCurrentUser().role.role === 'admin'
  const scope = useBranchScope()
  const suppliers = useSuppliers().data ?? []
  const { saveReceipt, cancelDocument, deleteDraft } = useStockWrites()
  const edit = !doc || doc.state === 'draft'
  const [init] = useState(() => ({
    branchId: doc?.branchId ?? scope.branchId,
    supplierId: doc?.supplierId ?? null,
    invoiceNo: doc?.invoiceNo ?? '',
    date: doc?.date ?? today(),
    updateCost: doc?.updateCost ?? true,
    comment: doc?.comment ?? '',
    rows: doc
      ? doc.lines.flatMap((l): Row[] => {
          const b = doc.items.find((x) => x.itemId === l.itemId && x.sizeId === l.sizeId)
          return b ? [{ id: l.id, b, packs: nNum(l.packs), perPack: nNum(l.perPack, 2), price: l.price ? nNum(l.price, 4) : '', sum: null }] : []
        })
      : first
        ? [newRow(first)]
        : [],
  }))
  const [form, setForm] = useState(init)
  const [busy, setBusy] = useState(false)
  const passing = useRef(false)
  const up = (p: Partial<typeof form>) => setForm((f) => ({ ...f, ...p }))
  const setRow = (id: string, p: Partial<Row>) => up({ rows: form.rows.map((r) => (r.id === id ? { ...r, ...p } : r)) })
  const branchId = form.branchId ?? scope.branchId
  const lines = form.rows.map((r) => ({ r, l: toLine(r) }))
  const total = lines.reduce((s, { r, l }) => s + lineSum(l, r.b), 0)
  const dup = useDuplicate(edit ? form.supplierId : null, form.invoiceNo.trim(), doc?.id ?? null)
  const changes = edit ? costChanges(lines.map((x) => x.l), (l) => form.rows.find((r) => r.id === l.id)?.b) : []
  const complete = lines.length > 0 && lines.every(({ r, l }) => lineQty(l) > 0 && validQty(lineQty(l), r.b.unit) && (r.b.carrier !== 'roll' || Number.isInteger(l.packs)) && l.price)

  const act = async (failed: string, p: () => Promise<unknown>, done: () => void) => {
    setBusy(true)
    await attempt(failed)(p(), done)
    setBusy(false)
  }
  const leave = (text: string) => {
    toast.success(text)
    passing.current = true
    void navigate('/stock')
  }
  const save = (post: boolean) => {
    const body = { branchId, supplierId: form.supplierId, invoiceNo: form.invoiceNo, date: form.date, updateCost: form.updateCost, comment: form.comment, lines: lines.map((x) => x.l), post }
    let number = ''
    void act(post ? 'Надходження не проведено' : 'Чернетку не збережено', () => saveReceipt(doc?.id ?? null, body).then((r) => (number = r.number)), () => leave(post ? `${number} проведено` : `Чернетку ${number} збережено`))
  }
  const widths = admin ? [null, 84, 108, 104, 92, 116, 48] : [null, 100, 140, 140, 52]
  return (
    <>
      <LeaveGuard dirty={edit && form !== init} passing={passing} name={doc ? `Надходження ${doc.number}` : 'Нове надходження'} />
      <div className="flex min-h-9 flex-none items-center gap-2">
        {edit ? (
          <>
            {admin && (
              <Button disabled={busy || !complete || !form.supplierId || !branchId} onClick={() => save(true)}>
                <Check />
                Провести
              </Button>
            )}
            <Button variant={admin ? 'outline' : 'default'} disabled={busy || !branchId || !lines.length} onClick={() => save(false)}>
              Зберегти чернетку
            </Button>
            <Button variant="ghost" onClick={() => void navigate('/stock')}>
              Скасувати
            </Button>
          </>
        ) : (
          <Button variant="outline" onClick={() => void navigate('/stock')}>
            <ArrowLeft />
            До складу
          </Button>
        )}
        <DocBadge state={doc?.state ?? 'draft'} />
        {doc?.state === 'posted' && admin && (
          <Button variant="ghost" className="ml-auto" disabled={busy} onClick={() => void act('Проведення не скасовано', () => cancelDocument(doc.id), () => toast.success(`${doc.number}: проведення скасовано`))}>
            <Ban />
            Скасувати проведення
          </Button>
        )}
        {doc?.state === 'draft' && (
          <Button variant="ghost" size="icon" className="ml-auto" aria-label="Видалити чернетку" title="Видалити чернетку" disabled={busy} onClick={() => void act('Чернетку не видалено', () => deleteDraft(doc.id), () => leave(`Чернетку ${doc.number} видалено`))}>
            <Trash2 />
          </Button>
        )}
      </div>

      <div className="flex min-h-0 flex-1 gap-4">
        <TableCard
          widths={widths}
          head={[{ label: 'Позиція' }, { label: 'Упаковок', right: true }, { label: 'В упаковці', right: true }, { label: 'Кількість', right: true }, ...(admin ? [{ label: 'Ціна, ₴', right: true }, { label: 'Сума, ₴', right: true }] : []), { label: '' }]}
          footer={
            <>
              {lines.length} {plural(lines.length, ['позиція', 'позиції', 'позицій'])}
              {admin && (
                <>
                  {' · '}
                  <span className="ml-1 font-semibold text-foreground">{formatMoney(total)}</span>
                </>
              )}
            </>
          }
        >
          {lines.map(({ r, l }) => {
            const roll = r.b.carrier === 'roll'
            const cell = cn(td, 'text-right whitespace-nowrap')
            const text = (value: string, label: string, set: (v: string) => void, unit?: string) =>
              edit ? unit ? <InputWithUnit unit={unit} className="pr-10" aria-label={`${label}: ${r.b.name}`} value={value} onChange={(e) => set(e.target.value)} /> : <Input className="num px-2.5 text-right" inputMode="decimal" aria-label={`${label}: ${r.b.name}`} value={value} onChange={(e) => set(e.target.value)} /> : value
            return (
              <tr key={r.id} style={{ height: 60 }}>
                <NameCell name={r.b.name} sub={[r.b.size, roll && 'рулон'].filter(Boolean).join(' · ')} />
                <td className={cell}>{text(r.packs, 'Упаковок', (v) => setRow(r.id, { packs: v }))}</td>
                <td className={cell}>{text(r.perPack, 'В упаковці', (v) => setRow(r.id, { perPack: v }), roll ? 'м' : UNIT[r.b.unit])}</td>
                <td className={cell}>
                  {qtyUnit(lineQty(l), r.b.unit)}
                  {r.b.areaWidth !== null && <div className="text-xs leading-4 text-muted-foreground">{nNum(pricedQty(l, r.b), 2)} м²</div>}
                </td>
                {admin && (
                  <>
                    <td className={cell}>{text(r.sum !== null ? (l.price ? nNum(l.price, 4) : '') : r.price, r.b.areaWidth === null ? 'Ціна' : 'Ціна за м²', (v) => setRow(r.id, { price: v, sum: null }))}</td>
                    <td className={cn(cell, 'font-semibold')}>{text(r.sum ?? sum(lineSum(l, r.b)), 'Сума', (v) => setRow(r.id, { sum: v }))}</td>
                  </>
                )}
                <td className={cn(td, 'px-1 text-center')}>
                  {edit && (
                    <Button variant="ghost" size="icon-sm" aria-label={`Прибрати ${r.b.name}`} title="Прибрати рядок" onClick={() => up({ rows: form.rows.filter((x) => x !== r) })}>
                      <X />
                    </Button>
                  )}
                </td>
              </tr>
            )
          })}
          {edit && (
            <tr style={{ height: 60 }}>
              <td colSpan={widths.length} className={td}>
                <PickItem text={null} branchId={branchId} onPick={(b) => up({ rows: [...form.rows, newRow(b)] })} />
              </td>
            </tr>
          )}
        </TableCard>

        <Side>
          <Card title="Накладна">
            <div className="flex flex-col gap-4 p-4">
              {scope.showBranch && <BranchField value={branchId} disabled={!edit} onChange={(v) => up({ branchId: v })} />}
              <Field label="Постачальник">
                <Select value={form.supplierId ?? ''} disabled={!edit} onValueChange={(v) => up({ supplierId: v })}>
                  <SelectTrigger className="w-full" aria-label="Постачальник">
                    <SelectValue placeholder="Виберіть постачальника" />
                  </SelectTrigger>
                  <SelectContent>
                    {suppliers.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Номер накладної">
                <Input value={form.invoiceNo} disabled={!edit} aria-label="Номер накладної" onChange={(e) => up({ invoiceNo: e.target.value })} />
              </Field>
              {dup && (
                <Note tone="warn">
                  Така накладна вже є
                  <Link to={`/stock/receipts/${encodeURIComponent(dup)}`} className="font-medium underline">
                    {dup}
                  </Link>
                </Note>
              )}
              <Field label="Дата">
                <DateInput ariaLabel="Дата накладної" className="h-10" disabled={!edit} value={form.date} onChange={(v) => v && up({ date: v })} />
              </Field>
            </div>
          </Card>
          {admin && (
            <Card title="Собівартість">
              <div className="flex flex-col gap-3 p-4">
                <label className="flex cursor-pointer items-center justify-between gap-3 text-sm">
                  Оновити собівартість
                  <Switch checked={form.updateCost} disabled={!edit} onCheckedChange={(v) => up({ updateCost: v })} />
                </label>
                {form.updateCost &&
                  changes.map((c) => {
                    const unit = c.balance.areaWidth === null ? '₴' : '₴/м²'
                    return (
                      <div key={c.balance.itemId}>
                        <div className="truncate text-sm">{c.balance.name}</div>
                        <div className="num text-[13px] text-muted-foreground">
                          {nDec(c.from, 2)} → <b className="font-semibold text-foreground">{nDec(c.to, 2)}</b> {unit}
                        </div>
                      </div>
                    )
                  })}
              </div>
            </Card>
          )}
          <Card title="Коментар">
            <div className="p-4">
              <textarea className={textareaClass} value={form.comment} disabled={!edit} aria-label="Коментар" onChange={(e) => up({ comment: e.target.value })} />
            </div>
          </Card>
        </Side>
      </div>
    </>
  )
}
