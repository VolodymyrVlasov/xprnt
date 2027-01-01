import { Check, ChevronDown, ChevronRight, Copy, FileText, Folder, Image, Layers, LayoutGrid, Lock, Map as MapIcon, Pencil, Plus, Scissors, Trash2, X } from 'lucide-react'
import { Fragment, lazy, Suspense, useImperativeHandle, useState } from 'react'
import { Link } from 'react-router'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import type { CalcValues } from '@/features/constructor/types'
import { ApiError } from '@/lib/api'
import { REAL_LAYOUTS, REAL_ORDERS } from '@/lib/env'
import { formatInt, formatMoney } from '@/lib/format'
import { cn } from '@/lib/utils'

import type { OrderItem } from './types'

const DesignThumb = lazy(() => import('@/features/designer/SideLayouts').then((m) => ({ default: m.DesignThumb })))

/** Context handed to the «+ Додати» panel body (prompt 3 renders the calculator here). */
export interface AddPanelContext {
  /** add a new item (or replace the edited one when `editing` is set) */
  onSubmit: (item: OrderItem) => void
  onClose: () => void
  /** item being edited («Редагувати» → calculator with current params), null when adding */
  editing: OrderItem | null
  /** the calculator starts with this quantity (a line of an old order) */
  quantity?: number
  /** order in production: the calculator opens read-only on «Макети» (Calc-Locked) */
  locked?: boolean
  /** opened by «Макет» of the row: straight to the layout (the editor or ③ «Макети») */
  atLayout?: boolean
  /** why the calculator is opened only to look at, when the order is not in work */
  viewNote?: string
  /** «Замінити макет» of an order in work that is not printing yet */
  replaceLayout?: () => void
}

/** a line that still has to become an item: text of an old order */
export interface PendingLine {
  id: string
  title: string
  qty: number
  unit: string
}

/** «Додати» lives in the row of the requisites, outside of the card */
export interface ItemsCardHandle {
  add: () => void
}

export interface ItemsCardProps {
  ref?: React.Ref<ItemsCardHandle>
  items: OrderItem[]
  onChange: (items: OrderItem[]) => void
  /** body of the full-width panel over the items list opened by «+ Додати» / «Редагувати» */
  renderAddPanel: (ctx: AddPanelContext) => React.ReactNode
  /** «Вартість у замовленнях» — prices hidden for executors */
  showPrices?: boolean
  /** Редагувати / Дублювати / Видалити — manager and admin before «В роботі» */
  editable?: boolean
  /** order already in production: actions replaced by a lock with a tooltip */
  locked?: boolean
  /** item whose layout is missing — highlighted (checklist click) */
  focusId?: string | null
  /** extra control before the row actions (executor «ready» toggle, «Готово» badge — Order-Detail-Executor) */
  renderRowExtra?: (item: OrderItem, index: number) => React.ReactNode
  /** lines after the items, each waits for «Вибрати виріб» */
  pending?: PendingLine[]
  onPickPending?: (line: PendingLine, item: OrderItem) => void
  onDropPending?: (line: PendingLine) => void
  /** grey note before the price: of an item or of a pending line */
  renderNote?: (id: string) => React.ReactNode
  /** report pages behind «✓ Префлайт» / «✓ Спуск» (order document) */
  reportLinks?: (index: number) => { preflight?: string; imposition?: string }
  /** the replacement of the layout of a line in work; nothing when the state or the role do not allow it */
  replaceLayout?: (item: OrderItem, index: number) => (() => void) | undefined
}

/**
 * Items card of an order (Order-New, Order-New-Layout): rows with chevron · № · preview · name, params,
 * ✓/✗ state line · price and run · actions; an expanded row shows «Матеріали й операції» and «Файли».
 */
export function ItemsCard({ items, onChange, renderAddPanel, showPrices = true, editable = true, locked = false, focusId, renderRowExtra, pending = [], onPickPending, onDropPending, renderNote, reportLinks, replaceLayout, ref }: ItemsCardProps) {
  const [open, setOpen] = useState<string[]>([])
  const [panel, setPanel] = useState<{ editing: OrderItem | null; pending?: PendingLine; locked?: boolean; atLayout?: boolean } | null>(null)
  useImperativeHandle(ref, () => ({ add: () => setPanel({ editing: null }) }), [])

  /** a line the calculator has not made, or one that may not be changed, is only looked at */
  const openLayout = (it: OrderItem) => {
    const look = locked || !editable || !it.config || !('values' in it.config)
    if (look && !it.productId && it.files.layoutUrl) return void window.open(it.files.layoutUrl, '_blank', 'noreferrer')
    setPanel({ editing: it, atLayout: true, locked: look })
  }

  const toggle = (id: string) => setOpen((o) => (o.includes(id) ? o.filter((x) => x !== id) : [...o, id]))
  const submit = (item: OrderItem) => {
    if (panel?.pending) onPickPending?.(panel.pending, item)
    else onChange(panel?.editing ? items.map((i) => (i.id === panel.editing!.id ? item : i)) : [...items, item])
    setPanel(null)
  }

  return (
    <>
      <section aria-label="Вироби" className="relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border bg-card phone:flex-none">
        <div className="min-h-0 flex-1 overflow-auto">
          {items.length === 0 && pending.length === 0 && (
            <div className="flex h-full min-h-[160px] flex-col items-center justify-center gap-2 text-center text-muted-foreground">
              <Image className="size-6" />
              <span>{editable && !locked ? 'Додайте виріб — кнопка «Додати» в рядку над списком' : 'Виробів немає'}</span>
            </div>
          )}
          {items.map((it, idx) => {
            const isOpen = open.includes(it.id)
            const row = (
              <div className={cn('flex items-center gap-3 py-3 pr-5 pl-3 phone:flex-wrap phone:gap-x-2 phone:gap-y-1.5 phone:pr-3 phone:pl-1', !isOpen && 'border-b', focusId === it.id && 'bg-destructive-soft')}>
                <Button variant="ghost" size="icon-sm" aria-label={isOpen ? 'Згорнути' : 'Розгорнути виріб'} aria-expanded={isOpen} onClick={() => toggle(it.id)}>
                  {isOpen ? <ChevronDown /> : <ChevronRight />}
                </Button>
                <span className="num w-4 text-muted-foreground phone:hidden">{idx + 1}</span>
                <div className="grid size-14 flex-none place-items-center rounded-md border bg-muted text-muted-foreground">
                  <ItemPicture item={it} />
                </div>
                <div className="flex min-w-0 flex-1 flex-col gap-0.5 phone:basis-[calc(100%-110px)]">
                  <span className="truncate font-medium">{it.name}</span>
                  <span className="truncate text-xs leading-4 text-muted-foreground">{it.params}</span>
                  <span className="flex items-center gap-1.5 text-[13px] leading-[18px]">
                    <StateLink ok={it.layoutOk} label="Макет" title="Відкрити макет" onClick={() => openLayout(it)} />
                    {/* with real orders these wait for the word `layouts` */}
                    {(!REAL_ORDERS || REAL_LAYOUTS) && (
                      <>
                        <span className="text-muted-foreground">·</span>
                        <StateLink ok={it.preflightOk} label="Префлайт" title="Відкрити звіт префлайту" href={reportLinks?.(idx).preflight} />
                        {it.onSheets !== false && (
                          <>
                            <span className="text-muted-foreground">·</span>
                            <StateLink ok={it.imposeOk} label="Спуск" title={it.imposeOk ? 'Відкрити звіт імпозингу' : 'Відкрити імпозинг'} href={reportLinks && (it.imposeOk ? reportLinks(idx).imposition : '/production/imposition')} />
                          </>
                        )}
                      </>
                    )}
                  </span>
                </div>
                {renderNote?.(it.id)}
                <div className="flex flex-col items-end gap-0.5 phone:ml-10 phone:mr-auto phone:flex-row-reverse phone:items-baseline phone:gap-2">
                  {showPrices && <span className="num font-semibold">{formatMoney(it.price - it.discount)}</span>}
                  <span className="num text-xs leading-4 text-muted-foreground">
                    {formatInt(it.qty)} {it.unit}
                  </span>
                </div>
                {renderRowExtra?.(it, idx)}
                {locked ? (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button variant="ghost" size="icon-sm" className="text-muted-foreground" aria-label="Замовлення в роботі — переглянути параметри й макети" onClick={() => setPanel({ editing: it, locked: true })}>
                        <Lock className="size-4" />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>Замовлення в роботі — лише перегляд</TooltipContent>
                  </Tooltip>
                ) : (
                  editable && (
                    <div className="flex items-center gap-0.5">
                      <Button variant="ghost" size="icon-sm" aria-label="Редагувати виріб (калькулятор)" title="Редагувати" onClick={() => setPanel({ editing: it })}>
                        <Pencil />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Дублювати"
                        title="Дублювати"
                        onClick={() => onChange([...items.slice(0, idx + 1), { ...it, id: crypto.randomUUID() }, ...items.slice(idx + 1)])}
                      >
                        <Copy />
                      </Button>
                      <Button variant="ghost" size="icon-sm" aria-label="Видалити" title="Видалити" onClick={() => onChange(items.filter((x) => x.id !== it.id))}>
                        <Trash2 />
                      </Button>
                    </div>
                  )
                )}
              </div>
            )
            return isOpen ? (
              <div key={it.id} className="border-b bg-muted/70">
                {row}
                <ItemTree item={it} />
              </div>
            ) : (
              <Fragment key={it.id}>{row}</Fragment>
            )
          })}
          {pending.map((l, i) => (
            <div key={l.id} className="flex min-h-[81px] items-center gap-3 border-b py-3 pr-5 pl-3 phone:flex-wrap phone:pr-3">
              <span className="size-8 flex-none" />
              <span className="num w-4 text-muted-foreground">{items.length + i + 1}</span>
              <div className="grid size-14 flex-none place-items-center rounded-md border bg-muted text-muted-foreground">
                <Image className="size-5" />
              </div>
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="truncate font-medium">{l.title}</span>
                <span className="num text-xs leading-4 text-muted-foreground">
                  {formatInt(l.qty)} {l.unit}
                </span>
              </div>
              {renderNote?.(l.id)}
              <Button variant="outline" onClick={() => setPanel({ editing: null, pending: l })}>
                <Plus />
                Вибрати виріб
              </Button>
              <Button variant="ghost" size="icon-sm" aria-label="Видалити" title="Видалити" onClick={() => onDropPending?.(l)}>
                <Trash2 />
              </Button>
            </div>
          ))}
        </div>

        {panel && (
          // drop-down panel over the items list (Calc-*): the body draws its own card (height by the step)
          <div className="pointer-events-none absolute -inset-x-px -top-2 bottom-0 z-10 flex flex-col phone:pointer-events-auto phone:fixed phone:inset-0 phone:z-50 phone:bg-background" role="dialog" aria-label={panel.editing ? 'Редагування виробу' : 'Додати виріб'}>
            {renderAddPanel({
              onSubmit: submit,
              onClose: () => setPanel(null),
              editing: panel.editing,
              quantity: panel.pending?.qty,
              locked: panel.locked,
              atLayout: panel.atLayout,
              viewNote: panel.locked && !locked ? (editable ? 'Лише перегляд. Щоб змінити виріб, натисніть «Редагувати» в його рядку.' : 'Лише перегляд.') : undefined,
              replaceLayout: panel.locked && panel.editing ? replaceLayout?.(panel.editing, items.findIndex((x) => x.id === panel.editing!.id)) : undefined,
            })}
          </div>
        )}
      </section>
    </>
  )
}

/** the preview of the design of the line, or a stub */
function ItemPicture({ item }: { item: OrderItem }) {
  const values = item.config?.values as CalcValues | undefined
  const stub = <Image className="size-5" />
  if (!values?.design || !values.places?.length) return stub
  return (
    <Suspense fallback={stub}>
      <DesignThumb values={values} />
    </Suspense>
  )
}

/** ✓ / ✗ of a line: leads to the layout or to the report, plain text where there is nothing to open yet */
function StateLink({ ok, label, title, href, onClick }: { ok: boolean; label: string; title: string; href?: string; onClick?: () => void }) {
  const cls = cn('inline-flex items-center gap-[3px] no-underline', ok ? 'text-success' : 'text-destructive', (href || onClick) && 'cursor-pointer hover:underline')
  const body = (
    <>
      {ok ? <Check className="size-3.5" /> : <X className="size-3.5" />}
      {label}
    </>
  )
  if (onClick)
    return (
      <button type="button" title={title} onClick={onClick} className={cn(cls, 'border-none bg-transparent p-0 text-[13px] leading-[18px]')}>
        {body}
      </button>
    )
  if (!href) return <span className={cls}>{body}</span>
  return (
    <Link to={href} title={title} state={{ fromOrder: true }} className={cls}>
      {body}
    </Link>
  )
}

/** loaded together with the first file: the editor is not a part of the order page */
const original = (id: string, name: string) =>
  void import('@/features/designer/api')
    .then((m) => m.downloadOriginal(id, name))
    .catch((e: unknown) => toast.error(e instanceof ApiError ? e.detail : 'Не вдалося завантажити файл'))

function FileRow({ icon: Icon, label, file, url, onOpen }: { icon: typeof FileText; label: string; file: string | null; url?: string; onOpen?: () => void }) {
  return (
    <li className="relative pl-5 before:absolute before:top-0 before:left-0 before:h-[17px] before:w-3.5 before:rounded-bl-md before:border-b before:border-l before:border-input after:absolute after:top-[17px] after:bottom-0 after:left-0 after:border-l after:border-input last:after:hidden">
      <div className="flex min-h-[34px] items-center gap-2.5 border-b border-border/70 pr-1">
        <Icon className="size-4 flex-none text-muted-foreground" />
        <span className="w-[110px] flex-none text-muted-foreground">{label}</span>
        {file ? (
          <a {...(url ? { href: url, target: '_blank', rel: 'noreferrer' } : { href: '#', onClick: (e: React.MouseEvent) => (e.preventDefault(), onOpen?.()) })} className="truncate" title={`${onOpen ? 'Завантажити' : 'Відкрити'} ${file}`}>
            {file}
          </a>
        ) : (
          <span className="text-muted-foreground">—</span>
        )}
      </div>
    </li>
  )
}

/** Expanded item: two tree columns «Матеріали й операції» and «Файли» (one line per entry). */
function ItemTree({ item }: { item: OrderItem }) {
  return (
    <div className="grid grid-cols-2 gap-8 pr-5 pb-3 pl-[52px] phone:grid-cols-1 phone:gap-4 phone:px-3 text-[13px]">
      <div>
        <div className="flex min-h-[34px] items-center gap-2 text-xs font-semibold tracking-[0.04em] text-muted-foreground uppercase">
          <Layers className="size-4" />
          Матеріали й операції
        </div>
        <ul className="m-0 list-none pl-1.5">
          {item.materials.map((m) => (
            <li key={m.name} className="relative pl-5 before:absolute before:top-0 before:left-0 before:h-[17px] before:w-3.5 before:rounded-bl-md before:border-b before:border-l before:border-input after:absolute after:top-[17px] after:bottom-0 after:left-0 after:border-l after:border-input last:after:hidden">
              <div className="flex min-h-[34px] items-center justify-between gap-3 border-b border-border/70 pr-1">
                <span className="truncate">{m.name}</span>
                <span className="num whitespace-nowrap text-muted-foreground">{m.qty}</span>
              </div>
            </li>
          ))}
        </ul>
      </div>
      <div>
        <div className="flex min-h-[34px] items-center gap-2 text-xs font-semibold tracking-[0.04em] text-muted-foreground uppercase">
          <Folder className="size-4" />
          Файли
        </div>
        <ul className="m-0 list-none pl-1.5">
          {item.files.layouts ? (
            <>
              <FileRow icon={Layers} label="Дизайн" file={item.files.design ?? null} />
              {item.files.layouts.map((f, i) => (
                <FileRow key={i} icon={FileText} label={f.label} file={f.name} onOpen={REAL_LAYOUTS && f.id ? () => original(f.id!, f.name) : undefined} />
              ))}
              {item.files.print && <FileRow icon={MapIcon} label={item.files.print.label} file={item.files.print.name} />}
            </>
          ) : (
            <>
              <FileRow icon={FileText} label="Макет клієнта" file={item.files.layout} url={item.files.layoutUrl} />
              <FileRow icon={LayoutGrid} label="Спуск" file={item.files.imposition} />
            </>
          )}
          {item.files.cutting !== undefined && <FileRow icon={Scissors} label="Порізка" file={item.files.cutting} />}
          {item.files.map !== undefined && <FileRow icon={MapIcon} label="Карта" file={item.files.map} />}
        </ul>
      </div>
    </div>
  )
}
