import { Check, ChevronLeft, ChevronRight, CircleAlert, Clock4, FileSpreadsheet, Image, LoaderCircle, Lock, Pencil, Search, Trash2, Upload, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'

import type { AddPanelContext } from '@/components/order/ItemsCard'
import type { OrderItem } from '@/components/order/types'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog'
import { Field, InputWithUnit } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Skeleton } from '@/components/ui/skeleton'
import { configSummary, defaultConfig, paramOf } from '@/lib/catalog'
import { formatInt, formatMoney, formatMinutes, plural } from '@/lib/format'
import { notImplemented } from '@/lib/notImplemented'
import { TEMPLATE_ICON } from '@/lib/templateIcons'
import { cn } from '@/lib/utils'
import type { CalcConfig, CalcResponse, CatalogProduct, CartItemDraft, Nomenclature, PreflightResult } from '@/types/catalog'

import { runPreflight, useCalcProduct, useCalcProducts, useCalculate, useNomenclature } from './api'
import { ParamsForm } from './ParamsForm'

type Step = 1 | 2 | 3

interface LayoutFile {
  name: string
  size: number
  preflight: PreflightResult | null
}

/** What is stored in OrderItem.config so «Редагувати» reopens on step ② with the same values. */
export interface ItemCalcConfig {
  cfg: CalcConfig
  cartItemDraft: CartItemDraft
  files: LayoutFile[]
  vdpFile: { name: string; records: number } | null
}

const RECENT_KEY = 'xprnt-calc-recent'
const loadRecent = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]') as string[]
  } catch {
    return []
  }
}

/**
 * Calculator of the «+ Додати» mega panel (screens/11-calculator, logic/11-calculator.md).
 * Renders inside ItemsCard.renderAddPanel and returns an OrderItem with a price snapshot (cartItemDraft).
 */
export function Calculator({ ctx, showPrices, canDiscount, onDowngrade }: { ctx: AddPanelContext; showPrices: boolean; canDiscount: boolean; onDowngrade?: () => void }) {
  const editingCfg = (ctx.editing?.config as ItemCalcConfig | undefined) ?? null
  const locked = Boolean(ctx.locked)
  const editing = Boolean(ctx.editing && (editingCfg || locked))
  const [step, setStep] = useState<Step>(locked ? 3 : editing ? 2 : 1)
  const [pickedId, setProductId] = useState<string | null>(ctx.editing?.productId ?? null)
  // locked order line without a stored config: the product is matched by name (Calc-Locked)
  const all = useCalcProducts()
  const guessId = useMemo(() => {
    if (!locked || pickedId || !ctx.editing || !all.data) return null
    const stem = (x: string) => x.toLowerCase().split(/[\s,]+/).slice(0, 2).map((w) => w.slice(0, 5)).join(' ')
    return all.data.items.find((p) => stem(p.name) === stem(ctx.editing!.name))?.id ?? all.data.items.find((p) => p.name.slice(0, 5).toLowerCase() === ctx.editing!.name.slice(0, 5).toLowerCase())?.id ?? null
  }, [locked, pickedId, ctx.editing, all.data])
  const productId = pickedId ?? guessId
  const [cfgState, setCfg] = useState<CalcConfig | null>(editingCfg?.cfg ?? null)
  const [files, setFiles] = useState<LayoutFile[]>(
    editingCfg?.files ??
      (locked && ctx.editing?.files.layout ? [{ name: ctx.editing.files.layout, size: 1_800_000, preflight: { ok: true, dpi: 300, colorModel: 'CMYK', contour: ctx.editing.files.cutting !== undefined ? true : null, pages: 1, sizeMb: 1.8, dims: '', warnings: [] } }] : []),
  )
  const [vdpFile, setVdpFile] = useState<ItemCalcConfig['vdpFile']>(editingCfg?.vdpFile ?? null)
  const [replaceAsk, setReplaceAsk] = useState(false)
  const [replacing, setReplacing] = useState(false)

  const nom = useNomenclature()
  const product = useCalcProduct(productId)
  // until the user changes anything, the config is the constructor defaults of the picked product
  const baseCfg = useMemo(() => (product.data && nom.data && product.data.id === productId ? defaultConfig(product.data, nom.data) : null), [product.data, nom.data, productId])
  const cfg = cfgState ?? baseCfg
  const calc = useCalculate(productId, cfg)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('[role="dialog"][data-state="open"], [data-radix-popper-content-wrapper]')) ctx.onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [ctx])

  const pick = (id: string) => {
    if (id !== productId) {
      setProductId(id)
      setCfg(null)
      setFiles([])
      setVdpFile(null)
    }
    setReplacing(false)
    localStorage.setItem(RECENT_KEY, JSON.stringify([id, ...loadRecent().filter((x) => x !== id)].slice(0, 4)))
    setStep(2)
  }

  const expected = product.data ? (product.data.custom.multiLayouts.on ? Math.max(1, cfg?.sets ?? 1) : 1) : 1
  const okFiles = files.filter((f) => f.preflight?.ok).length

  const submit = (withLayouts: boolean) => {
    const p = product.data
    const r = calc.data
    if (!p || !r || !cfg || !nom.data) return
    const mat = nom.data.materials.find((m) => m.id === cfg.materialProductId)
    const cut = paramOf(p, 'cut')
    const needsCutFiles = Boolean(cfg.cutTypeId && (cfg.cutTypeId.startsWith('cut_kiss') || cfg.cutTypeId === 'cut_die')) || Boolean(cut && p.params.some((x) => x.type === 'size' && x.shape === 'contour'))
    const used = withLayouts ? files : []
    const item: OrderItem = {
      id: ctx.editing?.id ?? crypto.randomUUID(),
      // «Наліпки круглі, вініл білий глянцевий»
      name: mat ? `${p.name}, ${mat.name.split(' · ')[0].replace(/^./, (c) => c.toLowerCase())}` : p.name,
      params: r.params,
      qty: cfg.quantity,
      unit: 'шт',
      // line total before the manual line discount (ItemsCard shows price − discount)
      price: Math.round((r.totalPrice + r.discount) * 100) / 100,
      discount: r.discount,
      layoutOk: used.length > 0,
      preflightOk: used.length > 0 && used.every((f) => f.preflight?.ok),
      imposeOk: false,
      materials: r.materials,
      files: { layout: used[0]?.name ?? null, imposition: null, ...(needsCutFiles ? { cutting: null, map: null } : {}) },
      minutes: r.minutes,
      productId: p.id,
      config: { cfg, cartItemDraft: r.cartItemDraft, files: used, vdpFile } satisfies ItemCalcConfig,
    }
    ctx.onSubmit(item)
    toast.success(editing ? 'Зміни позиції збережено' : 'Виріб додано до замовлення', { description: `${p.name} · ${formatInt(cfg.quantity)} шт${showPrices ? ` · ${formatMoney(r.totalPrice)}` : ''}` })
  }

  const s1 = product.data?.name ?? 'Оберіть виріб'
  const s2 = cfg && nom.data && product.data ? configSummary(nom.data, cfg, showPrices ? calc.data?.totalPrice : undefined) : '—'
  const s3 = files.length
    ? `${files.length} ${plural(files.length, ['файл', 'файли', 'файлів'])} · префлайт ${okFiles === files.length ? '✓' : `${files.length - okFiles} з помилками`}${vdpFile ? ` · VDP ${formatInt(vdpFile.records)}` : ''}`
    : 'не завантажено'

  return (
    <div className={cn('pointer-events-auto flex min-h-0 flex-col overflow-hidden rounded-lg border bg-card shadow-[0_16px_40px_rgb(0_0_0/0.14),0_2px_8px_rgb(0_0_0/0.06)]', step === 1 ? 'max-h-full' : 'h-full')} aria-label="Калькулятор виробу">
      {/* step scale */}
      <div className="flex flex-none items-center gap-2 border-b py-3 pr-3 pl-4">
        <StepBtn n={1} label="Виріб" sub={s1} state={step === 1 ? 'cur' : productId ? 'done' : 'next'} locked={editing && !replacing} onClick={() => (editing && !replacing ? setReplaceAsk(true) : setStep(1))} />
        <span className="h-0.5 min-w-6 flex-1 bg-border" />
        <StepBtn n={2} label="Параметри й розрахунок" sub={s2} state={step === 2 ? 'cur' : step === 3 ? 'done' : 'next'} disabled={!productId} onClick={() => setStep(2)} />
        <span className="h-0.5 min-w-6 flex-1 bg-border" />
        <StepBtn n={3} label="Макети" sub={s3} state={step === 3 ? 'cur' : files.length ? 'done' : 'next'} disabled={!productId || !calc.data} onClick={() => setStep(3)} />
        <Button variant="ghost" size="icon-sm" className="ml-2" aria-label="Закрити калькулятор" onClick={ctx.onClose}>
          <X />
        </Button>
      </div>

      {/* slides */}
      <div className="min-h-0 flex-1 overflow-hidden">
        <div className="flex h-full w-[300%] transition-transform duration-300 ease-out" style={{ transform: `translateX(-${(step - 1) * (100 / 3)}%)` }}>
          <div className="h-full w-1/3 overflow-auto px-5 py-4" aria-hidden={step !== 1}>
            {step === 1 && <StepPick onPick={pick} current={productId} showPrices={showPrices} />}
          </div>
          <div className="h-full w-1/3 overflow-auto px-5 py-4" aria-hidden={step !== 2}>
            {step === 2 &&
              (!product.data || !nom.data || !cfg ? (
                <div className="grid grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] gap-6">
                  <Skeleton className="h-[360px]" />
                  <Skeleton className="h-[280px]" />
                </div>
              ) : (
                <div className="grid grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] gap-6">
                  <ParamsForm product={product.data} nom={nom.data} cfg={cfg} onChange={setCfg} showPrices={showPrices} readOnly={locked} />
                  <Result calc={calc} cfg={cfg} onDiscount={(discount, discountReason) => setCfg({ ...cfg, discount, discountReason })} showPrices={showPrices} canDiscount={canDiscount && !locked} />
                </div>
              ))}
          </div>
          <div className="h-full w-1/3 overflow-auto px-5 py-4" aria-hidden={step !== 3}>
            {step === 3 && product.data && calc.data && (
              <StepLayouts product={product.data} nom={nom.data} calc={calc.data} cfg={cfg!} expected={expected} files={files} setFiles={setFiles} vdpFile={vdpFile} setVdpFile={setVdpFile} locked={locked} onDowngrade={onDowngrade && (() => (ctx.onClose(), onDowngrade()))} />
            )}
          </div>
        </div>
      </div>

      {/* footer */}
      {step !== 1 && (
        <div className="flex flex-none items-center justify-end gap-2 border-t px-5 py-3">
          {locked ? (
            step === 3 ? (
              <Button variant="ghost" className="mr-auto" onClick={() => setStep(2)}>
                <ChevronLeft />
                Параметри
              </Button>
            ) : (
              <Button variant="outline" onClick={() => setStep(3)} disabled={!calc.data}>
                Макети
                <ChevronRight />
              </Button>
            )
          ) : step === 2 ? (
            editing ? (
              <>
                <Button variant="outline" onClick={() => setStep(3)} disabled={!calc.data}>
                  Макети
                  <ChevronRight />
                </Button>
                <Button onClick={() => submit(true)} disabled={!calc.data || calc.isFetching}>
                  <Check />
                  Зберегти зміни
                </Button>
              </>
            ) : (
              <>
                <Button variant="ghost" onClick={() => submit(false)} disabled={!calc.data || calc.isFetching}>
                  Додати без макета
                </Button>
                <Button onClick={() => setStep(3)} disabled={!calc.data}>
                  Далі: макети
                  <ChevronRight />
                </Button>
              </>
            )
          ) : (
            <>
              <Button variant="ghost" className="mr-auto" onClick={() => setStep(2)}>
                <ChevronLeft />
                Параметри
              </Button>
              <Button onClick={() => submit(true)} disabled={!calc.data || calc.isFetching}>
                <Check />
                {editing ? 'Зберегти зміни' : 'Додати до замовлення'}
              </Button>
            </>
          )}
        </div>
      )}

      <Dialog open={replaceAsk} onOpenChange={setReplaceAsk}>
        <DialogContent className="w-[440px] sm:max-w-[440px]" showCloseButton={false}>
          <DialogTitle className="text-xl leading-7">Замінити виріб?</DialogTitle>
          <DialogDescription>Параметри й макети цієї позиції буде скинуто — ви виберете інший виріб і розрахуєте його заново.</DialogDescription>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setReplaceAsk(false)} autoFocus>
              Залишити
            </Button>
            <Button
              onClick={() => {
                setReplaceAsk(false)
                setReplacing(true)
                setStep(1)
              }}
            >
              Замінити виріб…
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function StepBtn({ n, label, sub, state, onClick, disabled, locked }: { n: number; label: string; sub: string; state: 'cur' | 'done' | 'next'; onClick: () => void; disabled?: boolean; locked?: boolean }) {
  return (
    <button
      type="button"
      disabled={disabled}
      aria-current={state === 'cur' ? 'step' : undefined}
      onClick={onClick}
      className="flex min-w-0 flex-none cursor-pointer items-center gap-2.5 rounded-lg border-none bg-transparent px-2.5 py-1.5 text-left text-foreground hover:bg-accent disabled:cursor-default disabled:hover:bg-transparent"
    >
      <span
        className={cn(
          'grid size-6 flex-none place-items-center rounded-full border-2 bg-background text-xs font-semibold text-muted-foreground',
          state === 'done' && 'border-primary bg-primary text-primary-foreground',
          state === 'cur' && 'border-primary text-primary shadow-[0_0_0_4px_color-mix(in_oklab,var(--primary)_18%,transparent)]',
        )}
      >
        {state === 'done' ? <Check className="size-3.5" /> : n}
      </span>
      <span className="flex min-w-0 flex-col">
        <span className={cn('inline-flex items-center gap-1 text-[13px] font-semibold', state === 'next' && 'font-medium text-muted-foreground')}>
          {label}
          {locked && <Lock className="size-3" />}
        </span>
        <span className="num max-w-[300px] truncate text-xs text-muted-foreground">{sub}</span>
      </span>
    </button>
  )
}

// ---------------------------------------------------------------- ① Виріб

function StepPick({ onPick, current, showPrices }: { onPick: (id: string) => void; current: string | null; showPrices: boolean }) {
  const q = useCalcProducts()
  const [cat, setCat] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const recent = useMemo(() => loadRecent(), [])
  if (!q.data)
    return (
      <div className="grid grid-cols-[240px_minmax(0,1fr)] gap-5">
        <Skeleton className="h-64" />
        <Skeleton className="h-64" />
      </div>
    )
  const cats = q.data.categories.filter((c) => c.count > 0)
  const active = cat ?? cats[0]?.id ?? null
  const s = search.trim().toLowerCase()
  const items = q.data.items.filter((p) => (s ? p.name.toLowerCase().includes(s) : p.categoryId === active))
  // «Недавні»: recently picked, or the first products until there is a history (Calc-Pick)
  const recentItems = (recent.length ? recent.map((id) => q.data.items.find((p) => p.id === id)) : q.data.items.slice(0, 4)).filter(Boolean)

  if (!q.data.items.length)
    return <p className="text-muted-foreground">Немає виробів з увімкненим калькулятором. Увімкніть калькулятор у «Конструкторі виробів».</p>

  return (
    <div className="grid grid-cols-[240px_minmax(0,1fr)] gap-5">
      <div className="flex flex-col gap-0.5">
        {q.data.categories.map((c) => {
          const Icon = TEMPLATE_ICON[c.template]
          return (
            <button
              key={c.id}
              type="button"
              disabled={!c.count}
              onClick={() => {
                setCat(c.id)
                setSearch('')
              }}
              className={cn(
                'flex h-[38px] cursor-pointer items-center gap-2.5 rounded-lg border-none bg-transparent px-2.5 text-left text-foreground disabled:cursor-default disabled:opacity-50',
                !s && active === c.id && 'bg-primary/10 font-semibold text-primary',
              )}
            >
              <Icon className="size-4 flex-none" />
              <span className="flex-1 truncate">{c.name}</span>
              <span className="num text-xs text-muted-foreground">{c.count}</span>
            </button>
          )
        })}
      </div>
      <div className="flex flex-col gap-3">
        <div className="relative flex items-center">
          <Search className="pointer-events-none absolute left-2.5 size-4 text-muted-foreground" />
          <Input autoFocus value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Пошук виробу" aria-label="Пошук виробу" className="pl-8" />
        </div>
        {recentItems.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted-foreground">Недавні:</span>
            {recentItems.map((p) => (
              <button key={p!.id} type="button" onClick={() => onPick(p!.id)} className="inline-flex h-8 cursor-pointer items-center rounded-md border border-dashed border-input bg-background px-2.5 text-[13px] font-medium">
                {p!.name}
              </button>
            ))}
          </div>
        )}
        <div className="grid grid-cols-4 gap-2.5">
          {items.map((p) => {
            const Icon = TEMPLATE_ICON[p.templateId]
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => onPick(p.id)}
                className={cn('flex min-h-[108px] cursor-pointer flex-col items-start gap-2 rounded-[10px] border bg-background p-3.5 text-left hover:border-primary', current === p.id && 'border-primary')}
              >
                <span className="grid size-7 place-items-center rounded-lg bg-primary/12 text-primary">
                  <Icon className="size-4" />
                </span>
                <span className="font-medium">{p.name}</span>
                {showPrices && p.fromPrice !== null && <span className="num text-xs text-muted-foreground">від {formatMoney(p.fromPrice).replace(/\s₴$/u, '')} {p.fromUnit}</span>}
              </button>
            )
          })}
          {!items.length && <span className="col-span-4 text-[13px] text-muted-foreground">Нічого не знайдено</span>}
        </div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- ② result

function Result({
  calc,
  cfg,
  onDiscount,
  showPrices,
  canDiscount,
}: {
  calc: ReturnType<typeof useCalculate>
  cfg: CalcConfig
  onDiscount: (v: number, reason: string) => void
  showPrices: boolean
  canDiscount: boolean
}) {
  const r = calc.data
  return (
    <div aria-busy={calc.isFetching} className="flex flex-col gap-1.5 self-start rounded-[10px] bg-muted p-3.5 text-[13px]">
      <div className="flex items-center justify-between">
        <span className="anno">Розрахунок</span>
        {calc.isFetching && <LoaderCircle className="size-4 animate-spin text-muted-foreground" aria-label="Перераховуємо" />}
      </div>
      {calc.isError && (
        <span className="flex items-start gap-1.5 text-destructive">
          <CircleAlert className="mt-0.5 size-4 flex-none" />
          {(calc.error as Error).message}
        </span>
      )}
      {!r && !calc.isError && <Skeleton className="h-40" />}
      {r && (
        <div className={cn('flex flex-col gap-1.5 transition-opacity', calc.isFetching && 'opacity-60')}>
          {showPrices &&
            r.breakdown.map((l) => (
              <div key={l.label} className="flex justify-between gap-3">
                <span className="min-w-0">
                  {l.label}
                  <span className="text-muted-foreground"> · {l.sub}</span>
                </span>
                <span className="num whitespace-nowrap">{formatMoney(l.amount)}</span>
              </div>
            ))}
          {showPrices && r.autoDiscount > 0 && (
            <div className="flex justify-between gap-3">
              <span className="text-muted-foreground">Автознижка ({formatInt(cfg.quantity)}+)</span>
              <span className="num">−{formatMoney(r.autoDiscount)}</span>
            </div>
          )}
          {showPrices && (
            <div className="flex justify-between gap-3">
              <span className="text-muted-foreground">Ручна знижка{cfg.discountReason ? ` · ${cfg.discountReason}` : ''}</span>
              <span className="flex items-center gap-1">
                <span className="num">{r.discount ? `−${formatMoney(r.discount)}` : formatMoney(0)}</span>
                {canDiscount && <DiscountEdit value={cfg.discount} reason={cfg.discountReason} onApply={onDiscount} />}
              </span>
            </div>
          )}
          <div className="mt-1.5 flex items-end justify-between border-t pt-2.5">
            <span className="flex flex-col">
              {showPrices && <span className="num text-xs text-muted-foreground">Разом · {formatMoney(r.unitPrice)} за шт</span>}
              <span className="flex items-center gap-1 text-xs text-muted-foreground">
                <Clock4 className="size-3.5" />
                виготовлення ≈ {formatMinutes(r.minutes)}
              </span>
            </span>
            {showPrices && <span className="num text-[22px] leading-[30px] font-semibold">{formatMoney(r.totalPrice)}</span>}
          </div>
        </div>
      )}
    </div>
  )
}

function DiscountEdit({ value, reason, onApply }: { value: number; reason: string; onApply: (v: number, reason: string) => void }) {
  const [open, setOpen] = useState(false)
  const [amount, setAmount] = useState(value ? String(value) : '')
  const [why, setWhy] = useState(reason)
  const n = Number(amount.replace(',', '.')) || 0
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger aria-label="Ручна знижка" className="grid size-[22px] cursor-pointer place-items-center rounded-sm border-none bg-transparent text-muted-foreground hover:bg-accent hover:text-foreground">
        <Pencil className="size-3.5" />
      </PopoverTrigger>
      <PopoverContent align="end" className="flex w-64 flex-col gap-2.5">
        <span className="font-medium">Ручна знижка позиції</span>
        <Field label="Сума знижки">
          <InputWithUnit unit="₴" value={amount} onChange={(e) => setAmount(e.target.value)} aria-label="Сума знижки" />
        </Field>
        <Field label="Причина">
          <Input value={why} onChange={(e) => setWhy(e.target.value)} aria-label="Причина знижки" />
        </Field>
        <div className="flex justify-end gap-2">
          {value > 0 && (
            <Button size="sm" variant="ghost" onClick={() => (onApply(0, ''), setOpen(false))}>
              Прибрати
            </Button>
          )}
          <Button size="sm" disabled={n <= 0 || why.trim().length < 3} onClick={() => (onApply(n, why.trim()), setOpen(false))}>
            Застосувати
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}

// ---------------------------------------------------------------- ③ Макети

function StepLayouts({
  product,
  nom,
  calc,
  cfg,
  expected,
  files,
  setFiles,
  vdpFile,
  setVdpFile,
  locked,
  onDowngrade,
}: {
  product: CatalogProduct
  nom: Nomenclature | undefined
  calc: CalcResponse
  cfg: CalcConfig
  expected: number
  files: LayoutFile[]
  setFiles: (f: LayoutFile[] | ((prev: LayoutFile[]) => LayoutFile[])) => void
  vdpFile: ItemCalcConfig['vdpFile']
  setVdpFile: (f: ItemCalcConfig['vdpFile']) => void
  locked?: boolean
  onDowngrade?: () => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const vdpInput = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const t = product.tech
  const accept = t.formats.map((f) => `.${f.toLowerCase()}${f === 'JPG' ? ',.jpeg' : ''}`).join(',')

  const add = (list: FileList | null) => {
    if (!list?.length) return
    const picked = Array.from(list).slice(0, Math.max(1, expected - files.length) || 1)
    const fresh = picked.map((f) => ({ name: f.name, size: f.size, preflight: null as PreflightResult | null }))
    setFiles((prev) => [...prev, ...fresh].slice(-Math.max(expected, 1)))
    // fake upload → preflight right away
    for (const f of fresh)
      void runPreflight({ fileName: f.name, sizeBytes: f.size, productId: product.id, bleedSize: calc.bleedSize })
        .then((r) => setFiles((prev) => prev.map((x) => (x.name === f.name && !x.preflight ? { ...x, preflight: r } : x))))
        .catch(() => toast.error(`Префлайт «${f.name}» не виконано`))
  }

  const usesCut = Boolean(cfg.cutTypeId && (cfg.cutTypeId.startsWith('cut_kiss') || cfg.cutTypeId === 'cut_die'))
  const white = cfg.printTechnologyId === 'toner_wcmy'
  const tech = nom?.techs.find((x) => x.id === cfg.printTechnologyId)
  const reqs = [
    `${t.formats.join(' / ') || 'PDF'}, ${t.pagesPerFile === 'one-per-set' ? '1 сторінка на комплект' : 'усі сторінки в одному файлі'}`,
    `Розмір з вилетами: ${calc.bleedSize}`,
    `${t.dpi ?? 300} dpi, ${t.colorModel === 'cmyk' ? 'CMYK' : 'RGB → конвертуємо'}${t.tac ? `, TAC ≤ ${t.tac} %` : ''}`,
    t.safe ? `Безпечна зона ${t.safe} мм від краю` : null,
    usesCut ? `Контур порізки — spot-шар ${t.cutLayer || 'CutContour'}` : null,
    white ? `Білила — шар ${t.whiteLayer || 'White'} (${tech?.name})` : null,
    t.fontsOutlined ? 'Шрифти в кривих' : null,
  ].filter(Boolean) as string[]

  return (
    <div className="grid grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] gap-6">
      <div className="flex flex-col gap-2.5">
        {locked && (
          <div className="flex items-start gap-3 rounded-lg bg-warning-soft px-4 py-3 text-[13px] text-warning">
            <Lock className="mt-0.5 size-4 flex-none" />
            <span className="flex-1">Замовлення в роботі — заміна файлів недоступна. Заміна макета можлива після пониження стану замовлення.</span>
            {onDowngrade && (
              <Button variant="outline" size="sm" className="bg-background text-foreground" onClick={onDowngrade}>
                <ChevronLeft />
                Понизити стан…
              </Button>
            )}
          </div>
        )}
        <span className="anno">
          Макет · {expected} {plural(expected, ['комплект', 'комплекти', 'комплектів'])}
          {expected > 1 && ` · очікуємо ${expected} ${plural(expected, ['файл', 'файли', 'файлів'])}`}
        </span>
        <div
          role="button"
          tabIndex={0}
          onClick={() => input.current?.click()}
          onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && input.current?.click()}
          onDragOver={(e) => {
            e.preventDefault()
            setOver(true)
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault()
            setOver(false)
            add(e.dataTransfer.files)
          }}
          aria-disabled={locked || undefined}
          className={cn('flex min-h-[84px] cursor-pointer items-center justify-center gap-3 rounded-lg border-[1.5px] border-dashed border-input bg-background px-4 py-3', over && 'border-primary bg-primary/6', locked && 'pointer-events-none opacity-50')}
        >
          <Upload className="size-5 text-muted-foreground" />
          <span className="flex flex-col">
            <span>
              <b>Перетягніть макет</b> або <span className="text-primary underline">виберіть файл</span>
            </span>
            <span className="text-xs text-muted-foreground">PDF (одна чи кілька сторінок) або файли {t.formats.filter((f) => f !== 'PDF').join(' / ') || 'TIFF / JPG / PNG'} · до 200 МБ</span>
          </span>
          <input ref={input} type="file" hidden multiple={expected > 1} accept={accept || undefined} onChange={(e) => (add(e.target.files), (e.target.value = ''))} aria-label="Файл макета" />
        </div>
        {files.map((f) => (
          <div key={f.name} className="flex items-center gap-3 border-b py-2">
            <div className="grid size-11 flex-none place-items-center rounded-md border bg-muted text-muted-foreground">
              <Image className="size-4" />
            </div>
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <a href="#" onClick={(e) => e.preventDefault()} className="truncate">
                {f.name}
              </a>
              <span className="num text-xs text-muted-foreground">
                {(f.size / 1_000_000).toLocaleString('uk-UA', { maximumFractionDigits: 1 }) || '0,1'} МБ · 1 сторінка · {calc.bleedSize}
              </span>
              {!f.preflight ? (
                <span className="flex items-center gap-1.5 text-[13px] text-muted-foreground">
                  <LoaderCircle className="size-3.5 animate-spin" />
                  Префлайт виконується…
                </span>
              ) : f.preflight.ok ? (
                <span className="flex flex-wrap items-center gap-x-2 text-[13px]">
                  <span className="inline-flex items-center gap-1 font-medium text-success">
                    <Check className="size-3.5" />
                    Префлайт пройдено
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {f.preflight.dpi} dpi · {f.preflight.colorModel}
                    {f.preflight.contour ? ` · ${t.cutLayer || 'CutContour'} знайдено` : ''}
                  </span>
                  <button type="button" className="cursor-pointer border-none bg-transparent p-0 text-[13px] text-primary" onClick={() => notImplemented('Повний звіт префлайту')}>
                    Повний звіт ›
                  </button>
                </span>
              ) : (
                <span className="flex flex-wrap items-center gap-x-2 text-[13px]">
                  <span className="inline-flex items-center gap-1 font-medium text-destructive">
                    <CircleAlert className="size-3.5" />
                    {f.preflight.warnings.join('; ')}
                  </span>
                  <button type="button" className="cursor-pointer border-none bg-transparent p-0 text-[13px] text-primary" onClick={() => notImplemented('Повний звіт префлайту')}>
                    Повний звіт ›
                  </button>
                </span>
              )}
            </div>
            {!locked && (
              <Button variant="ghost" size="icon-sm" aria-label="Видалити файл" onClick={() => setFiles((prev) => prev.filter((x) => x !== f))}>
                <Trash2 />
              </Button>
            )}
          </div>
        ))}
        {cfg.vdp && product.custom.vdp.on && (
          <>
            <span className="anno mt-1">Змінні дані</span>
            {vdpFile ? (
              <div className="flex items-center gap-3 border-b py-2">
                <span className="grid size-7 flex-none place-items-center rounded-lg bg-muted text-muted-foreground">
                  <FileSpreadsheet className="size-4" />
                </span>
                <div className="flex min-w-0 flex-1 flex-col">
                  <a href="#" onClick={(e) => e.preventDefault()} className="truncate">
                    {vdpFile.name}
                  </a>
                  <span className="num text-xs text-muted-foreground">Змінні дані · {formatInt(vdpFile.records)} записів · колонки: Імʼя, Номер</span>
                </div>
                {!locked && (
                  <Button variant="ghost" size="icon-sm" aria-label="Видалити файл" onClick={() => setVdpFile(null)}>
                    <Trash2 />
                  </Button>
                )}
              </div>
            ) : (
              <button type="button" onClick={() => vdpInput.current?.click()} className="flex cursor-pointer items-center gap-2 rounded-lg border-[1.5px] border-dashed border-input bg-background px-4 py-2.5 text-left text-[13px]">
                <FileSpreadsheet className="size-4 text-muted-foreground" />
                Файл {product.custom.vdp.formats.map((f) => f.toUpperCase()).join(' / ')} з іменами, номерами, кодами
              </button>
            )}
            <input
              ref={vdpInput}
              type="file"
              hidden
              accept=".csv,.xlsx"
              aria-label="Файл змінних даних"
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) setVdpFile({ name: f.name, records: cfg.quantity })
                e.target.value = ''
              }}
            />
          </>
        )}
        <span className="text-xs text-muted-foreground">Макет можна додати й пізніше — позиція збережеться з позначкою «Макет ✗».</span>
      </div>
      <div className="flex flex-col gap-1.5 self-start rounded-[10px] bg-muted p-3.5 text-[13px]">
        <span className="anno">Вимоги до макета</span>
        {reqs.map((r) => (
          <div key={r} className="flex min-h-6 items-center gap-2">
            <Check className="size-4 flex-none text-muted-foreground" />
            <span>{r}</span>
          </div>
        ))}
      </div>
    </div>
  )
}
