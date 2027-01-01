import { addDays, format, startOfQuarter } from 'date-fns'
import { ChevronLeft, ChevronRight, CircleAlert, Download, Printer, TriangleAlert, X } from 'lucide-react'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { toast } from 'sonner'

import { DateInput } from '@/components/shared/DateInput'
import { Segmented } from '@/components/shared/Segmented'
import { StateBlock } from '@/components/shared/StateBlock'
import { Button } from '@/components/ui/button'
import { Dialog, DialogClose, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { useCurrentUser } from '@/features/auth/authStore'
import { CURRENCY_SIGN, formatIban } from '@/features/companies/model'
import { showError } from '@/features/merged/showError'
import { KIND_LABEL } from '@/features/money/model'
import { NumberField } from '@/features/shipments/fields'
import { now } from '@/lib/clock'
import { formatMoney } from '@/lib/format'
import { usePhone } from '@/lib/usePhone'

import { closePrint, useCopies, usePrintMemory, usePrintPack, usePrintReceipt, usePrintTarget, useIssue, useReconciliation } from './api'
import { basisOf, dayText, FORM_LABEL, LABEL_SIZE, labelPages, type LabelSize, lastIssued } from './model'
import { printSheets, sheetsCss } from './print'
import { InvoiceSheet, OrderLabel, ReceiptSheet, ReconSheet, type SheetFields, TtnSheet, WaybillSheet } from './sheets'
import type { FormKind, OrderForm, PrintDoc, PrintPack, PrintSeller, PrintTarget } from './types'

const iso = (d: Date) => format(d, 'yyyy-MM-dd')

/** «Друковані форми» (specs/34-print-forms.md), mounted once by the layout */
export function PrintForms() {
  const target = usePrintTarget((s) => s.target)
  if (!target) return null
  if (target.type === 'receipt') return <ReceiptNow key={target.id} id={target.id} change={target.change} />
  if (target.type === 'client') return <ReconWindow target={target} />
  return <DocsWindow target={target} />
}

// ---------------------------------------------------------------- window

/** the zoom of the preview: on a phone never wider than the screen; `mm` is the width of the sheet */
function useFit() {
  const phone = usePhone()
  return (zoom: number, mm: number) => (phone ? Math.min(zoom, (window.innerWidth - 42) / ((mm * 96) / 25.4)) : zoom)
}

interface WindowProps {
  title: string
  nav?: ReactNode
  form: FormKind
  size: LabelSize
  /** set by hand; null — as many as in the settings */
  copies: number | null
  onCopies: (n: number) => void
  file: string
  blocked: boolean
  panel: ReactNode
  sheet: ReactNode
  onPrinted: () => void
}

function Window({ title, nav, form, size, copies: own, onCopies, file, blocked: notReady, panel, sheet, onPrinted }: WindowProps) {
  const usual = useCopies()
  const copies = own ?? usual?.(form) ?? 1
  const blocked = notReady || !usual
  const box = useRef<HTMLDivElement>(null)
  const print = (pdf: boolean) => {
    printSheets(box.current!, { form, size, copies: pdf ? 1 : copies, title: file })
    if (pdf) toast('Виберіть «Зберегти як PDF» у вікні друку')
    onPrinted()
  }
  return (
    <Dialog open onOpenChange={(v) => !v && closePrint()}>
      <DialogContent showCloseButton={false} aria-describedby={undefined} className="flex h-[844px] max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-[min(1200px,calc(100%-2rem))] phone:h-dvh phone:max-h-dvh phone:w-full phone:max-w-full phone:rounded-none phone:border-0">
        <div className="flex h-14 flex-none items-center justify-between gap-3 border-b pr-3 pl-5">
          <DialogTitle className="truncate text-base">{title}</DialogTitle>
          <div className="flex flex-none items-center gap-3">
            {nav}
            <DialogClose asChild>
              <Button variant="ghost" size="icon" aria-label="Закрити" title="Закрити">
                <X />
              </Button>
            </DialogClose>
          </div>
        </div>
        <div className="flex min-h-0 flex-1 phone:flex-col">
          <div className="relative flex min-w-0 flex-1 overflow-auto bg-muted p-5 phone:flex-[0_0_42%] phone:p-3">
            <style>{sheetsCss}</style>
            <div ref={box} className="relative m-auto">
              {sheet}
            </div>
          </div>
          <div className="flex w-[360px] flex-none flex-col border-l phone:min-h-0 phone:w-full phone:flex-1 phone:border-t phone:border-l-0">
            <div className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-auto px-5 py-4 [--field-bg:var(--background)]">
              {panel}
              {panel && <NumberField label="Копій" unit="шт" value={copies} onChange={(n) => onCopies(Math.min(99, Math.floor(n)))} />}
            </div>
            <div className="flex flex-none justify-end gap-2 border-t px-5 py-3 phone:px-3 phone:*:flex-1">
              <Button variant="outline" disabled={blocked} onClick={() => print(true)}>
                <Download />
                Завантажити PDF
              </Button>
              <Button disabled={blocked || copies < 1} onClick={() => print(false)}>
                <Printer />
                Друкувати
              </Button>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

function Pick({ label, value, options, disabled, onPick }: { label: string; value: string; options: Array<[string, string]>; disabled?: boolean; onPick: (v: string) => void }) {
  return (
    <Field label={label}>
      <Select value={value} disabled={disabled} onValueChange={onPick}>
        <SelectTrigger className="w-full" aria-label={label}>
          <SelectValue placeholder="—" />
        </SelectTrigger>
        <SelectContent>
          {options.map(([id, text]) => (
            <SelectItem key={id} value={id}>
              {text}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  )
}
const Text = ({ label, value, onChange, disabled, invalid }: { label: string; value: string; onChange: (v: string) => void; disabled?: boolean; invalid?: boolean }) => (
  <Field label={label}>
    <Input aria-label={label} aria-invalid={invalid || undefined} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} />
  </Field>
)
const Day = ({ label, value, onChange, disabled }: { label: string; value: string; onChange: (v: string) => void; disabled?: boolean }) => (
  <Field label={label}>
    <DateInput ariaLabel={label} className="h-10" value={value} disabled={disabled} onChange={(v) => v && onChange(v)} />
  </Field>
)
const Pair = ({ children }: { children: ReactNode }) => <div className="grid grid-cols-2 gap-3">{children}</div>

/** what the company card lacks; the list keeps the names of the card */
function Missing({ seller, all }: { seller: PrintSeller; /** the form needs the account too */ all: boolean }) {
  const admin = useCurrentUser().role.role === 'admin'
  const list = seller.missing.filter((x) => all || x !== 'рахунок').map((x) => (x === 'рахунок' ? 'IBAN' : x))
  if (!list.length) return null
  return (
    <div role="alert" className="flex gap-2.5 rounded-lg bg-destructive-soft px-3.5 py-2.5 text-[13px] leading-[18px] text-destructive">
      <CircleAlert className="mt-px size-4 flex-none" />
      <span>
        Бракує реквізитів {seller.shortName}: {list.join(', ')}.{' '}
        {admin && (
          <Link to={`/system/companies/${seller.id}`} className="font-medium underline underline-offset-2" onClick={closePrint}>
            Заповнити
          </Link>
        )}
      </span>
    </div>
  )
}

const Failed = ({ error }: { error: unknown }) => <StateBlock tone="error" icon={<CircleAlert />} title="Не вдалося підготувати форму" text={error instanceof Error ? error.message : undefined} />
const Loading = () => <Skeleton className="h-[720px] w-[540px]" />

const sellerOptions = (list: PrintSeller[]) => list.map((s): [string, string] => [s.id, s.shortName])

// ---------------------------------------------------------------- orders and super-orders

type Edit = Partial<SheetFields> & { companyId?: string; receiptId?: string }

/** what the window opens with: the form that has already been made keeps its number, date and seller */
function fieldsOf(d: PrintDoc, form: OrderForm, sellers: PrintSeller[], e: Edit): { f: SheetFields; seller: PrintSeller } {
  const own = form === 'invoice' ? d.invoice : null
  const made = lastIssued(d, form)
  const id = own?.companyId ?? e.companyId ?? made?.companyId ?? d.companyId
  const seller = sellers.find((s) => s.id === id) ?? sellers[0]
  const date = own?.date ?? e.date ?? made?.date ?? d.dates?.[form] ?? iso(now())
  return {
    seller,
    f: {
      number: d.ref,
      dueDate: iso(addDays(new Date(`${date}T00:00:00`), 3)),
      iban: seller?.accounts[0] ?? '',
      basis: basisOf(d, form, seller),
      carrier: seller?.shortName ?? '',
      car: '',
      trailer: '',
      driver: '',
      license: '',
      unloading: d.deliveryAddress,
      seats: 1,
      weight: 0,
      ...(made && { number: made.number }),
      ...Object.fromEntries(Object.entries(e).filter(([, v]) => v !== undefined)),
      ...(own && { number: own.number, dueDate: own.dueDate }),
      date,
    },
  }
}

function DocsWindow({ target }: { target: Extract<PrintTarget, { type: 'orders' | 'merged' }> }) {
  const q = usePrintPack(target.type === 'merged' ? { merged: target.ref } : { refs: target.refs })
  const noReceipt = target.form === 'receipt' && q.data && !q.data.docs.some((d) => d.receipts.length)
  if (q.data && !noReceipt) return <Docs target={target} pack={q.data} />
  return <Window title={target.type === 'merged' ? target.ref : target.refs.length === 1 ? target.refs[0] : 'Друковані форми'} form={target.form} size="s" copies={null} onCopies={() => undefined} file="" blocked panel={null} sheet={noReceipt ? <StateBlock icon={<CircleAlert />} title="Немає фіскалізованого чека" /> : q.isError ? <Failed error={q.error} /> : <Loading />} onPrinted={() => undefined} />
}

function Docs({ target, pack }: { target: Extract<PrintTarget, { type: 'orders' | 'merged' }>; pack: PrintPack }) {
  const { docs, sellers } = pack
  const issue = useIssue()
  const memory = usePrintMemory()
  const [form, setForm] = useState<OrderForm>(target.form)
  const [at, setAt] = useState(0)
  const [copies, setCopies] = useState<number | null>(null)
  /** by the form and the document: a change is for this document only */
  const [edits, setEdits] = useState<Record<string, Edit>>({})
  const key = (d: PrintDoc) => `${form}:${d.ref}`

  // a set may hold orders without a receipt: they are passed by
  const shown = form === 'receipt' ? docs.filter((d) => d.receipts.length) : docs
  const i = Math.min(at, shown.length - 1)
  const doc = shown[i]
  const all = shown.map((d) => {
    const e = edits[key(d)] ?? {}
    const { labelSize: _, ...remembered } = memory
    return { d, e, ...fieldsOf(d, form, sellers, { ...(form === 'ttn' && remembered), ...e }) }
  })
  const { f, seller } = all[i]
  /** `undefined` brings the default back */
  const set = (p: Edit) => setEdits((s) => ({ ...s, [key(doc)]: { ...s[key(doc)], ...p } }))
  const setCar = (p: Partial<Pick<SheetFields, 'car' | 'trailer' | 'driver' | 'license'>>) => usePrintMemory.setState(p)
  const locked = form === 'invoice' && doc.invoice !== null
  const receiptOf = (x: (typeof all)[number]) => x.d.receipts.find((r) => r.id === x.e.receiptId) ?? x.d.receipts[0]

  const forms: OrderForm[] = target.type === 'merged' ? (doc.invoice ? ['invoice', 'waybill'] : ['waybill']) : !sellers.length ? ['label'] : [...(docs.some((d) => d.superOrder) ? [] : (['invoice'] as const)), 'waybill', 'ttn', 'label', ...(docs.some((d) => d.receipts.length) ? (['receipt'] as const) : [])]
  const pick = (v: string) => {
    setForm(v as OrderForm)
    setCopies(null)
    setAt(0)
  }

  const render = (x: (typeof all)[number]) => {
    const p = { doc: x.d, seller: x.seller, branch: x.d.branch, f: x.f }
    if (form === 'invoice') return <InvoiceSheet {...p} />
    if (form === 'waybill') return <WaybillSheet {...p} />
    if (form === 'ttn') return <TtnSheet {...p} />
    if (form === 'receipt') {
      const r = receiptOf(x)
      return <ReceiptSheet r={r} seller={sellers.find((s) => s.id === r.companyId)!} branch={x.d.branch} />
    }
    const pages = labelPages(x.d.lines, memory.labelSize, Boolean(x.d.ttn))
    return pages.map((lines, n) => <OrderLabel key={n} size={memory.labelSize} number={x.d.ref} ttn={x.d.ttn} lines={lines} page={pages.length > 1 ? `${n + 1}/${pages.length}` : ''} />)
  }
  const fit = useFit()
  const zoom = form === 'label' ? fit(memory.labelSize === 's' ? 3 : 2.1, memory.labelSize === 's' ? 60 : 80) : form === 'receipt' ? fit(1.4, 58) : form === 'ttn' ? fit(0.7, 297) : fit(0.9, 210)
  const noIban = form === 'invoice' && all.some((x) => !x.f.iban)
  const badNumber = all.some((x) => !x.f.number.trim())

  const printed = () =>
    issue(all.map((x) => (form === 'receipt' ? { kind: form, ref: x.d.ref, number: receiptOf(x).number ?? '', date: iso(new Date(receiptOf(x).at)), companyId: receiptOf(x).companyId } : { kind: form, ref: x.d.ref, number: form === 'label' ? x.d.ref : x.f.number, date: x.f.date, companyId: x.seller?.id ?? x.d.companyId }))).catch(showError('Подію не записано в хронологію'))

  return (
    <Window
      title={[doc.ref, doc.buyer.shortName].filter(Boolean).join(' · ')}
      nav={
        shown.length > 1 && (
          <div className="num flex items-center gap-2 text-[13px]">
            <Button variant="ghost" size="icon" aria-label="Попередній" title="Попередній" disabled={i === 0} onClick={() => setAt(i - 1)}>
              <ChevronLeft />
            </Button>
            {i + 1} з {shown.length}
            <Button variant="ghost" size="icon" aria-label="Наступний" title="Наступний" disabled={i === shown.length - 1} onClick={() => setAt(i + 1)}>
              <ChevronRight />
            </Button>
          </div>
        )
      }
      form={form}
      size={memory.labelSize}
      copies={copies}
      onCopies={setCopies}
      file={`${FORM_LABEL[form]} ${shown.length > 1 ? `${shown[0].ref} та ще ${shown.length - 1}` : form === 'receipt' ? receiptOf(all[0]).number : f.number}`.replaceAll('/', '-')}
      blocked={noIban || badNumber}
      onPrinted={() => void printed()}
      sheet={all.map((x, n) => (
        // the other documents of the set are printed too, so they stay in the page
        <div key={x.d.ref} aria-hidden={n !== i || undefined} className={n === i ? 'flex flex-col gap-3' : 'invisible absolute size-0 overflow-hidden'} style={{ zoom }}>
          {render(x)}
        </div>
      ))}
      panel={
        <>
          {seller && form !== 'label' && form !== 'receipt' && <Missing seller={seller} all={form === 'invoice'} />}
          {(form === 'invoice' || form === 'waybill') && lastIssued(doc, form)?.changed && (
            <div role="status" className="flex gap-2.5 rounded-lg bg-warning-soft px-3.5 py-2.5 text-[13px] leading-[18px] text-warning">
              <TriangleAlert className="mt-px size-4 flex-none" />
              <span>Замовлення змінено після створення документа. Клієнт має старий варіант.</span>
            </div>
          )}
          <Pick label="Форма" value={form} options={forms.map((x) => [x, FORM_LABEL[x]])} onPick={pick} />
          {form === 'label' && (
            <Segmented ariaLabel="Розмір наліпки" className="w-full [&>button]:flex-1" value={memory.labelSize} onChange={(labelSize) => usePrintMemory.setState({ labelSize })} options={(['s', 'q'] as const).map((value) => ({ value, label: LABEL_SIZE[value] }))} />
          )}
          {form === 'receipt' && (
            <Pick label="Чек" value={receiptOf(all[i]).id} options={doc.receipts.map((r) => [r.id, `${r.number} · ${KIND_LABEL[r.kind]} · ${formatMoney(r.amount)}`])} onPick={(receiptId) => set({ receiptId })} />
          )}
          {form !== 'label' && form !== 'receipt' && (
            <>
              <Pick label="Продавець" value={seller.id} options={sellerOptions(sellers)} disabled={locked} onPick={(companyId) => set({ companyId, iban: undefined, carrier: undefined })} />
              <Pair>
                <Text label="Номер" value={f.number} invalid={!f.number.trim()} disabled={locked} onChange={(number) => set({ number })} />
                <Day label="Дата" value={f.date} disabled={locked} onChange={(date) => set({ date })} />
              </Pair>
            </>
          )}
          {form === 'invoice' && (
            <>
              <Pick label="Рахунок продавця" value={f.iban} options={seller.accounts.map((a) => [a, `${formatIban(a)} · ${(seller.currencies?.[a] ?? ['UAH' as const]).map((c) => CURRENCY_SIGN[c]).join(' ')}`])} disabled={!seller.accounts.length} onPick={(iban) => set({ iban })} />
              <Day label="Оплатити до" value={f.dueDate} disabled={locked} onChange={(dueDate) => set({ dueDate })} />
            </>
          )}
          {(form === 'invoice' || form === 'waybill') && <Text label="Підстава" value={f.basis} onChange={(basis) => set({ basis })} />}
          {form === 'ttn' && (
            <>
              <Text label="Перевізник" value={f.carrier} onChange={(carrier) => set({ carrier })} />
              <Text label="Автомобіль" value={f.car} onChange={(car) => setCar({ car })} />
              <Text label="Причіп" value={f.trailer} onChange={(trailer) => setCar({ trailer })} />
              <Text label="Водій" value={f.driver} onChange={(driver) => setCar({ driver })} />
              <Text label="Посвідчення водія" value={f.license} onChange={(license) => setCar({ license })} />
              <Text label="Пункт розвантаження" value={f.unloading} onChange={(unloading) => set({ unloading })} />
              <Pair>
                <NumberField label="Місць" unit="шт" value={f.seats} onChange={(n) => set({ seats: Math.floor(n) })} />
                <NumberField label="Маса брутто" unit="кг" value={f.weight} onChange={(weight) => set({ weight })} />
              </Pair>
            </>
          )}
        </>
      }
    />
  )
}

// ---------------------------------------------------------------- act of reconciliation

function ReconWindow({ target }: { target: Extract<PrintTarget, { type: 'client' }> }) {
  const fit = useFit()
  const today = iso(now())
  const [companyId, setCompany] = useState<string | null>(null)
  const [from, setFrom] = useState(() => iso(startOfQuarter(now())))
  const [to, setTo] = useState(today)
  const [date, setDate] = useState(today)
  const [copies, setCopies] = useState<number | null>(null)
  const q = useReconciliation({ clientId: target.clientId, companyId, from, to })
  const r = q.isError ? undefined : q.data
  const seller = r?.sellers.find((s) => s.id === (companyId ?? r.companyId))
  const wrong = from > to
  return (
    <Window
      title={`Акт звірки · ${target.name}`}
      form="reconciliation"
      size="s"
      copies={copies}
      onCopies={setCopies}
      file={`Акт звірки ${target.name} ${dayText(from)}-${dayText(to)}`}
      blocked={!r || !seller || wrong || q.isPlaceholderData}
      onPrinted={() => undefined}
      sheet={
        r && seller ? (
          <div style={{ zoom: fit(0.9, 210) }}>
            <ReconSheet r={r} seller={seller} date={date} />
          </div>
        ) : q.isError ? (
          <Failed error={q.error} />
        ) : (
          <Loading />
        )
      }
      panel={
        r &&
        seller && (
          <>
            <Missing seller={seller} all={false} />
            <Pick label="Продавець" value={seller.id} options={sellerOptions(r.sellers)} onPick={setCompany} />
            <Pair>
              <Day label="Період з" value={from} onChange={setFrom} />
              <Day label="до" value={to} onChange={setTo} />
            </Pair>
            {wrong && <span className="text-[13px] text-destructive">Початок періоду пізніше за кінець</span>}
            <Day label="Дата акта" value={date} onChange={setDate} />
          </>
        )
      }
    />
  )
}

// ---------------------------------------------------------------- receipt at once

/** «Друкувати чек»: nothing in it may be changed, so the window is not needed */
function ReceiptNow({ id, change }: { id: string; change: number }) {
  const q = usePrintReceipt(id)
  const box = useRef<HTMLDivElement>(null)
  const issue = useIssue()
  const usual = useCopies()
  const done = useRef(false)
  const r = q.data?.receipts[0]
  useEffect(() => {
    if (q.isError) {
      showError('Чек не надруковано')(q.error)
      closePrint()
    }
  }, [q.isError, q.error])
  useEffect(() => {
    if (!r || !usual || done.current) return
    done.current = true
    printSheets(box.current!, { form: 'receipt', size: 's', copies: usual('receipt'), title: `${FORM_LABEL.receipt} ${r.number}` })
    if (r.orderNumber) void issue([{ kind: 'receipt', ref: r.orderNumber, number: r.number ?? '', date: iso(new Date(r.at)), companyId: r.companyId }]).catch(() => undefined)
    closePrint()
  }, [r, issue, usual])
  if (!r) return null
  return (
    <div ref={box} aria-hidden className="invisible fixed top-0 left-0">
      <style>{sheetsCss}</style>
      <ReceiptSheet r={r} seller={q.data!.sellers.find((s) => s.id === r.companyId)!} branch={q.data!.branch} change={change} />
    </div>
  )
}
