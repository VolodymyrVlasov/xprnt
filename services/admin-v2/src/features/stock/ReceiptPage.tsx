import { ArrowLeft, ArrowRightLeft, Ban, Check, CircleAlert, FilePlus2, Plus, ScanText, Trash2, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { toast } from 'sonner'

import { DateInput } from '@/components/shared/DateInput'
import { DocActions } from '@/components/shared/DocActions'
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
import { useModuleOn } from '@/features/modules/api'
import { attempt } from '@/features/money/form'
import { KeyValue } from '@/features/merged/parts'
import { Card, Chip, Note } from '@/features/money/parts'
import { useSuppliers } from '@/features/nomenclature/api'
import { nDec, nNum, parseNum } from '@/features/nomenclature/format'
import { now } from '@/lib/clock'
import { formatMoney, plural } from '@/lib/format'
import { canAccessPath } from '@/lib/permissions'
import { usePageTitle } from '@/lib/usePageTitle'
import { cn } from '@/lib/utils'

import { useBalanceSearch, useDuplicate, useReceiptDoc, useStockWrites } from './api'
import { costChanges, fromScan, lineQty, lineSum, openScanLines, pricedQty, priceFromSum, qtyUnit, scanSum, sum, totalsMatch, UNIT, validQty, vatFactor } from './model'
import { BranchField, DocBadge, NameCell, PickItem, Side, TableCard, td } from './parts'
import { DocViewer, ScanDialog } from './scan'
import type { Balance, ReceiptLine, ReceiptView, ScanLine } from './types'

/** a row as it is typed */
interface Row {
  id: string
  b: Balance
  packs: string
  perPack: string
  price: string
  /** the sum of the invoice while it is typed; otherwise it follows the price */
  sum: string | null
  /** the row of the recognised document */
  scanId?: string
  check?: boolean
}
const num = (s: string) => {
  const n = parseNum(s)
  return Number.isFinite(n) && n >= 0 ? n : 0
}
const toLine = (r: Row): ReceiptLine => {
  const l = { id: r.id, itemId: r.b.itemId, sizeId: r.b.sizeId, packs: num(r.packs), perPack: num(r.perPack), scanId: r.scanId, check: r.check || undefined }
  return { ...l, price: r.sum !== null ? priceFromSum(num(r.sum), l, r.b) : num(r.price) || null }
}
const newRow = (b: Balance): Row => ({ id: crypto.randomUUID(), b, packs: '1', perPack: b.perPack ? nNum(b.perPack, 2) : '', price: b.costUah ? nNum(b.costUah, 2) : '', sum: null })
const scanRow = (l: ScanLine, b: Balance, factor: number): Row => {
  const x = fromScan(l, b, factor)
  return { id: crypto.randomUUID(), b, packs: nNum(x.packs, 2), perPack: x.perPack ? nNum(x.perPack, 2) : '', price: x.price ? nNum(x.price, 4) : '', sum: null, scanId: l.id, check: !x.sure }
}
const ROWS: [string, string, string] = ['рядок', 'рядки', 'рядків']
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
  usePageTitle(isNew ? 'Нове надходження' : `Надходження ${q.data?.number ?? ''}`.trim())
  if (q.isError)
    return (
      <section className="mt-2 rounded-lg border bg-card">
        <StateBlock className="min-h-[420px]" tone="error" icon={<CircleAlert />} title="Надходження не знайдено">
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
  const role = useCurrentUser().role.role
  const admin = role === 'admin'
  const scope = useBranchScope()
  const suppliers = useSuppliers().data ?? []
  const { saveReceipt, mergeReceipt, cancelDocument, deleteDraft } = useStockWrites()
  const edit = !doc || doc.state === 'draft'
  const [init, setInit] = useState(() => ({
    branchId: doc?.branchId ?? scope.branchId,
    supplierId: doc?.supplierId ?? null,
    invoiceNo: doc?.invoiceNo ?? '',
    date: doc?.date ?? today(),
    updateCost: doc?.updateCost ?? true,
    comment: doc?.comment ?? '',
    skipped: doc?.scan?.skipped ?? [],
    rows: doc
      ? doc.lines.flatMap((l): Row[] => {
          const b = doc.items.find((x) => x.itemId === l.itemId && x.sizeId === l.sizeId)
          return b ? [{ id: l.id, b, packs: nNum(l.packs), perPack: nNum(l.perPack, 2), price: l.price ? nNum(l.price, 4) : '', sum: null, scanId: l.scanId, check: l.check }] : []
        })
      : first
        ? [newRow(first)]
        : [],
  }))
  const [form, setForm] = useState(init)
  const [busy, setBusy] = useState(false)
  const canScan = useModuleOn()('ai.invoices')
  const [scanning, setScanning] = useState(false)
  /** row of the document marked in the table and on the page */
  const [active, setActive] = useState<string | null>(null)
  const passing = useRef(false)
  const up = (p: Partial<typeof form>) => setForm((f) => ({ ...f, ...p }))
  const setRow = (id: string, p: Partial<Row>) => up({ rows: form.rows.map((r) => (r.id === id ? { ...r, ...p } : r)) })
  const branchId = form.branchId ?? scope.branchId
  const lines = form.rows.map((r) => ({ r, l: toLine(r) }))
  const scan = doc?.scan ?? null
  const factor = scan ? vatFactor(scan) : 1
  const open = openScanLines(scan, form.rows, form.skipped)
  const toCheck = open.length + form.rows.filter((r) => r.check).length
  // the order of the document, then what was added by hand
  type Entry = { open: ScanLine } | (typeof lines)[number]
  const view: Entry[] = [
    ...(scan?.lines ?? []).flatMap((s): Entry[] => {
      const mine = lines.filter((x) => x.r.scanId === s.id)
      return mine.length ? mine : open.includes(s) ? [{ open: s }] : []
    }),
    ...lines.filter((x) => !scan?.lines.some((s) => s.id === x.r.scanId)),
  ]
  const total = lines.reduce((s, { r, l }) => s + lineSum(l, r.b), 0)
  const dup = useDuplicate(edit ? form.supplierId : null, form.invoiceNo.trim(), doc?.id ?? null)
  const changes = edit ? costChanges(lines.map((x) => x.l), (l) => form.rows.find((r) => r.id === l.id)?.b) : []
  const complete = !toCheck && lines.length > 0 && lines.every(({ r, l }) => lineQty(l) > 0 && validQty(lineQty(l), r.b.unit) && (r.b.carrier !== 'roll' || Number.isInteger(l.packs)) && l.price)

  const act = async (failed: string, p: () => Promise<unknown>, done: () => void) => {
    setBusy(true)
    await attempt(failed)(p(), done)
    setBusy(false)
  }
  const go = (path: string) => {
    passing.current = true
    void navigate(path)
  }
  const leave = (text: string) => {
    toast.success(text)
    go('/stock')
  }
  const bodyOf = (post: boolean) => ({ branchId, supplierId: form.supplierId, invoiceNo: form.invoiceNo, date: form.date, updateCost: form.updateCost, comment: form.comment, skipped: form.skipped, lines: lines.map((x) => x.l), post })
  /** the draft waits while the person is in another section */
  const newItem = () => void act('Чернетку не збережено', () => saveReceipt(doc!.id, bodyOf(false)), () => go('/catalog/nomenclature/new'))
  const merge = () =>
    void act('Чернетку не доповнено', () => saveReceipt(doc!.id, bodyOf(false)).then(() => mergeReceipt(doc!.id)), () => {
      toast.success(`${doc!.related!.number} доповнено накладною`)
      go(`/stock/receipts/${encodeURIComponent(doc!.related!.id)}`)
    })
  const removeRow = (r: Row) => up({ rows: form.rows.filter((x) => x !== r), skipped: r.scanId ? [...form.skipped, r.scanId] : form.skipped })
  const setPacks = (r: Row, l: ReceiptLine, packs: string) => setRow(r.id, r.scanId ? { packs, price: l.price ? nNum(l.price, 4) : '', sum: null, check: false } : { packs })
  /** another pack does not change what was paid for the row of the document */
  const setPerPack = (r: Row, l: ReceiptLine, perPack: string) => {
    const s = scan?.lines.find((x) => x.id === r.scanId)
    const paid = s && admin ? (l.price ? lineSum(l, r.b) : scanSum(s, factor)) : null
    setRow(r.id, s ? { perPack, check: false, ...(paid !== null && { sum: r.sum ?? sum(paid) }) } : { perPack })
  }
  /** `stay` — «Зберегти»: the draft is written and stays open */
  const save = (post: boolean, stay = false) => {
    const body = bodyOf(post)
    let number = ''
    let id = ''
    void act(post ? 'Надходження не проведено' : 'Чернетку не збережено', () => saveReceipt(doc?.id ?? null, body).then((r) => ((number = r.number), (id = r.id))), () => {
      if (!stay) return leave(post ? `${number} проведено` : `Чернетку ${number} збережено`)
      toast.success(`Чернетку ${number} збережено`)
      setInit(form)
      if (!doc) go(`/stock/receipts/${encodeURIComponent(id)}`)
    })
  }
  const last = scan ? 76 : 48
  const widths = admin ? [null, scan ? 76 : 84, 108, scan ? 96 : 104, 92, 116, last] : [null, 100, 140, 140, last + 4]
  const paper = scan?.kind === 'invoice' ? 'Рахунок' : 'Накладна'
  const numberLabel = scan?.kind === 'invoice' ? 'Номер рахунку' : 'Номер накладної'
  const unplaced = open.reduce((s, l) => s + (scanSum(l, factor) ?? 0), 0)
  return (
    <>
      <LeaveGuard dirty={edit && form !== init} passing={passing} name={doc ? `Надходження ${doc.number}` : 'Нове надходження'} />
      <div className="flex min-h-9 flex-none items-center gap-2">
        {edit ? (
          <>
            <DocActions dirty={form !== init} create={!doc} canSave={Boolean(branchId) && lines.length > 0} busy={busy} onSave={(stop) => save(false, !stop)} onClose={() => void navigate('/stock')} />
            {admin && (
              <Button variant="outline" disabled={busy || !complete || !form.supplierId || !branchId} onClick={() => save(true)}>
                <Check />
                Провести
              </Button>
            )}
          </>
        ) : (
          <Button variant="outline" onClick={() => void navigate('/stock')}>
            <ArrowLeft />
            До складу
          </Button>
        )}
        <DocBadge state={doc?.state ?? 'draft'} />
        {edit && toCheck > 0 && (
          <span className="num text-[13px] text-muted-foreground">
            Залишилось перевірити: {toCheck} {plural(toCheck, ROWS)}
          </span>
        )}
        {!doc && !form.rows.length && canScan && (
          <Button variant="ghost" className="ml-auto" onClick={() => setScanning(true)}>
            <ScanText />
            Розпізнати документ
          </Button>
        )}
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

      {scanning && <ScanDialog onClose={() => setScanning(false)} />}
      <div className="flex min-h-0 flex-1 gap-4 phone:flex-none phone:flex-col phone:gap-3">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-4">
          {edit && scan?.failed && !form.rows.length && <Note tone="warn">Документ не розпізнано. Додайте позиції вручну, файл прикріплено.</Note>}
          <TableCard
            widths={widths}
            head={[{ label: 'Позиція' }, { label: 'Упаковок', right: true }, { label: 'В упаковці', right: true }, { label: 'Кількість', right: true }, ...(admin ? [{ label: scan ? 'Ціна з ПДВ' : 'Ціна, ₴', right: true }, { label: 'Сума, ₴', right: true }] : []), { label: '' }]}
            footer={
              <>
                {lines.length} {plural(lines.length, ['позиція', 'позиції', 'позицій'])}
                {admin && (
                  <>
                    {' · '}
                    <span className="ml-1 font-semibold text-foreground">{formatMoney(total)}</span>
                    {scan && open.length > 0 && (
                      <span className="ml-3">
                        без позиції: {open.length} {plural(open.length, ROWS)}, {formatMoney(unplaced)}
                      </span>
                    )}
                    {scan?.total != null && !open.length && (
                      <Chip className={cn('ml-3', totalsMatch(total, scan.total) ? 'bg-success-soft text-success' : 'bg-warning-soft text-warning')}>
                        {totalsMatch(total, scan.total) ? 'Збігається з документом' : `У документі ${formatMoney(scan.total)}`}
                      </Chip>
                    )}
                  </>
                )}
              </>
            }
          >
            {view.map((x) => {
              if ('open' in x) {
                const s = x.open
                return (
                  <tr key={s.id} style={{ height: 76 }} className={cn(active === s.id && 'bg-accent')} onClick={() => setActive(s.id)} onFocus={() => setActive(s.id)}>
                    <td colSpan={widths.length - 1} className={td}>
                      <div className="flex items-center gap-2">
                        <div className="min-w-0 flex-1">
                          <PickItem text={null} placeholder="Виберіть позицію: назва або артикул" disabled={!edit} branchId={branchId} onPick={(b) => up({ rows: [...form.rows, scanRow(s, b, factor)] })} />
                        </div>
                        {canAccessPath(role, '/catalog/nomenclature') && (
                          <Button variant="outline" disabled={busy || !edit} onClick={newItem}>
                            <Plus />
                            Нова позиція
                          </Button>
                        )}
                      </div>
                      <div className="mt-1 truncate text-xs leading-4 text-muted-foreground">
                        У документі: {s.text} · {nNum(s.qty, 2)} {s.unit}
                        {s.price !== null && ` × ${sum(s.price)}`}
                      </div>
                    </td>
                    <td className={cn(td, 'px-1 text-right')}>
                      <Button variant="ghost" size="icon-sm" aria-label={`Прибрати ${s.text}`} title="Прибрати рядок" disabled={!edit} onClick={() => up({ skipped: [...form.skipped, s.id] })}>
                        <X />
                      </Button>
                    </td>
                  </tr>
                )
              }
              const { r, l } = x
              const source = r.scanId ? scan?.lines.find((s) => s.id === r.scanId) : undefined
              const roll = r.b.carrier === 'roll'
              const cell = cn(td, 'text-right whitespace-nowrap')
              const text = (value: string, label: string, set: (v: string) => void, unit?: string) =>
                edit ? unit ? <InputWithUnit unit={unit} className="pr-10" aria-label={`${label}: ${r.b.name}`} value={value} onChange={(e) => set(e.target.value)} /> : <Input className="num px-2.5 text-right" inputMode="decimal" aria-label={`${label}: ${r.b.name}`} value={value} onChange={(e) => set(e.target.value)} /> : value
              return (
                <tr key={r.id} style={{ height: 60 }} className={cn(source && active === source.id && 'bg-accent')} onClick={() => setActive(source?.id ?? null)} onFocus={() => setActive(source?.id ?? null)}>
                  {source ? (
                    <td className={cn(td, 'py-1.5')} title={`У документі: ${source.text}`}>
                      <div className="leading-[18px]">{r.b.name}</div>
                      <div className="mt-0.5 flex items-center gap-2 text-xs text-muted-foreground">
                        <span className="truncate">{[r.b.size, roll && 'рулон'].filter(Boolean).join(' · ')}</span>
                        {edit && r.check && <Chip className="bg-warning-soft text-warning">Перевірте</Chip>}
                      </div>
                    </td>
                  ) : (
                    <NameCell name={r.b.name} sub={[r.b.size, roll && 'рулон'].filter(Boolean).join(' · ')} />
                  )}
                  <td className={cell}>{text(r.packs, 'Упаковок', (v) => setPacks(r, l, v))}</td>
                  <td className={cell}>{text(r.perPack, 'В упаковці', (v) => setPerPack(r, l, v), roll ? 'м' : UNIT[r.b.unit])}</td>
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
                  <td className={cn(td, 'px-1 text-center whitespace-nowrap')}>
                    {edit && source && r.check && (
                      <Button variant="ghost" size="icon-sm" aria-label={`Підтвердити ${r.b.name}`} title="Усе правильно" disabled={!(lineQty(l) > 0)} onClick={() => setRow(r.id, { check: false })}>
                        <Check />
                      </Button>
                    )}
                    {edit && source && !r.check && (
                      <Button variant="ghost" size="icon-sm" aria-label={`Вибрати іншу позицію замість ${r.b.name}`} title="Вибрати іншу позицію" onClick={() => up({ rows: form.rows.filter((y) => y !== r) })}>
                        <ArrowRightLeft />
                      </Button>
                    )}
                    {edit && (
                      <Button variant="ghost" size="icon-sm" aria-label={`Прибрати ${r.b.name}`} title="Прибрати рядок" onClick={() => removeRow(r)}>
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
          {scan && scan.files.length > 0 && <DocViewer files={scan.files} active={active} />}
        </div>

        <Side>
          {edit && doc?.related && (
            <Card title="Чернетка з рахунку">
              <div className="flex flex-col gap-3 p-4 text-sm">
                <span>
                  Схоже, цей товар уже є в чернетці{' '}
                  <Link to={`/stock/receipts/${encodeURIComponent(doc.related.id)}`} className="font-medium underline">
                    {doc.related.number}
                  </Link>{' '}
                  за рахунком № {doc.related.invoiceNo}.
                </span>
                {doc.related.missing.length > 0 && (
                  <div>
                    <div className="text-xs text-muted-foreground">Не приїхало з рахунку</div>
                    {doc.related.missing.map((m) => (
                      <div key={m}>{m}</div>
                    ))}
                  </div>
                )}
                <Button variant="outline" disabled={busy} onClick={merge}>
                  <FilePlus2 />
                  Доповнити {doc.related.number}
                </Button>
              </div>
            </Card>
          )}
          <Card title={paper}>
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
              {edit && scan?.supplierName && !form.supplierId && <Note tone="warn">У довіднику немає «{scan.supplierName}»</Note>}
              <Field label={numberLabel}>
                <Input value={form.invoiceNo} disabled={!edit} aria-label={numberLabel} onChange={(e) => up({ invoiceNo: e.target.value })} />
              </Field>
              {dup && (
                <Note tone="warn">
                  {scan?.kind === 'invoice' ? 'Такий рахунок уже є' : 'Така накладна вже є'}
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
          {scan?.total != null && (
            <Card title="Звірка з документом">
              <div className="flex flex-col gap-2.5 p-4 text-sm">
                {!scan.withVat && scan.net !== null && <KeyValue label="Без ПДВ">{formatMoney(scan.net)}</KeyValue>}
                {!scan.withVat && scan.vat !== null && <KeyValue label={`ПДВ ${scan.vatRate} %`}>{formatMoney(scan.vat)}</KeyValue>}
                <KeyValue label="Разом з ПДВ" strong>
                  {formatMoney(scan.total)}
                </KeyValue>
              </div>
            </Card>
          )}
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
