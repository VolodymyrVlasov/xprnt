import { ArrowLeftRight, Layers, Plus, Printer, Scissors, X } from 'lucide-react'
import { useState } from 'react'

import { Segmented } from '@/components/shared/Segmented'
import { Field } from '@/components/ui/field'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import {
  chromaOptions,
  coatingOptions,
  cutOptions,
  materialOptions,
  normalizeConfig,
  PARAM_LABEL,
  postOptions,
  stockLabel,
  techOptions,
} from '@/lib/catalog'
import { formatInt, formatMoney } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { CalcConfig, CatalogProduct, Material, Nomenclature, ProductParam } from '@/types/catalog'

export function StockBadge({ m }: { m: Material }) {
  const s = stockLabel(m)
  return (
    <span
      className={cn(
        'inline-flex h-[22px] flex-none items-center rounded-sm px-2 text-xs font-medium whitespace-nowrap',
        s.tone === 'ok' && 'bg-success/14 text-success',
        s.tone === 'low' && 'border bg-background text-foreground',
        s.tone === 'none' && 'bg-muted text-muted-foreground',
      )}
    >
      {s.text}
    </span>
  )
}

/** Params rendered as outlined fields (label in the border); the rest get the label above. */
const OUTLINED = new Set<ProductParam['type']>(['material', 'print', 'coating', 'cut'])

const numCls =
  'num h-10 w-24 rounded-md border border-input-soft bg-background px-3.5 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:bg-muted'

function Pill({ on, children, onClick, disabled }: { on?: boolean; children: React.ReactNode; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'num h-7 cursor-pointer rounded-full border bg-background px-2.5 text-xs font-medium whitespace-nowrap disabled:cursor-default',
        on && 'border-primary bg-primary text-primary-foreground',
      )}
    >
      {children}
    </button>
  )
}

function NumInput({ value, onChange, min, max, label, disabled, className }: { value: number | null; onChange: (v: number) => void; min?: number | null; max?: number | null; label: string; disabled?: boolean; className?: string }) {
  const [draft, setDraft] = useState<string | null>(null)
  const commit = (s: string) => {
    setDraft(null)
    const n = Number(s.replace(',', '.'))
    if (!Number.isFinite(n) || n <= 0) return
    onChange(Math.min(max ?? Infinity, Math.max(min ?? 0, Math.round(n))))
  }
  return (
    <input
      aria-label={label}
      inputMode="numeric"
      disabled={disabled}
      value={draft ?? (value ?? '')}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={(e) => commit(e.target.value)}
      onKeyDown={(e) => e.key === 'Enter' && commit((e.target as HTMLInputElement).value)}
      className={cn(numCls, className)}
    />
  )
}

/**
 * Calculator parameters in constructor order (Calc-Params; compact = constructor preview «як побачить менеджер»).
 * Dependent lists: material → print technologies → chromaticity; material → coatings.
 */
export function ParamsForm({
  product,
  nom,
  cfg,
  onChange,
  compact = false,
  highlight,
  readOnly = false,
  showPrices = true,
}: {
  product: CatalogProduct
  nom: Nomenclature
  cfg: CalcConfig
  onChange: (cfg: CalcConfig) => void
  compact?: boolean
  /** parameter id highlighted (constructor: row being edited) */
  highlight?: string | null
  readOnly?: boolean
  showPrices?: boolean
}) {
  const set = (patch: Partial<CalcConfig>) => onChange(normalizeConfig(product, nom, { ...cfg, ...patch }))
  const bleed = product.tech.bleed ?? 0

  const control = (p: ProductParam): React.ReactNode => {
    switch (p.type) {
      case 'size': {
        const circle = p.shape === 'circle'
        const radius = Boolean(cfg.size.radius)
        return (
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {circle ? (
                <>
                  <Segmented
                    ariaLabel="Діаметр або радіус"
                    value={radius ? 'r' : 'd'}
                    onChange={(v) => {
                      const d = cfg.size.diameter ?? (cfg.size.radius ?? 25) * 2
                      set({ size: v === 'r' ? { diameter: null, radius: Math.round(d / 2), width: null, height: null } : { diameter: d, radius: null, width: null, height: null } })
                    }}
                    className="[&>button]:h-6 [&>button]:px-2"
                    options={[
                      { value: 'd', label: 'Ø' },
                      { value: 'r', label: 'R' },
                    ]}
                  />
                  <NumInput
                    label={radius ? 'Радіус' : 'Діаметр'}
                    disabled={readOnly}
                    value={radius ? cfg.size.radius : cfg.size.diameter}
                    min={p.min ? (radius ? p.min / 2 : p.min) : 1}
                    max={p.max ? (radius ? p.max / 2 : p.max) : undefined}
                    onChange={(v) => set({ size: radius ? { ...cfg.size, radius: v } : { ...cfg.size, diameter: v } })}
                  />
                </>
              ) : (
                <>
                  <NumInput label="Ширина" disabled={readOnly} value={cfg.size.width} min={p.min} max={p.max} onChange={(v) => set({ size: { ...cfg.size, width: v } })} />
                  <button
                    type="button"
                    aria-label="Поміняти місцями"
                    title="Поміняти місцями"
                    disabled={readOnly}
                    onClick={() => set({ size: { ...cfg.size, width: cfg.size.height, height: cfg.size.width } })}
                    className="grid size-8 cursor-pointer place-items-center rounded-md border-none bg-transparent text-muted-foreground hover:bg-accent"
                  >
                    <ArrowLeftRight className="size-4" />
                  </button>
                  <NumInput label="Висота" disabled={readOnly} value={cfg.size.height} min={p.min} max={p.max} onChange={(v) => set({ size: { ...cfg.size, height: v } })} />
                </>
              )}
              <span className="text-xs text-muted-foreground">
                мм{bleed ? ` · з вилетом ${bleed} мм` : ''}
                {p.shape === 'contour' && ' · за контуром макета'}
              </span>
            </div>
            {p.frequent.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {p.frequent.map((f) => {
                  const label = circle ? `Ø ${f[0]}` : `${f[0]} × ${f[1]}`
                  const on = circle ? cfg.size.diameter === f[0] : cfg.size.width === f[0] && cfg.size.height === f[1]
                  return (
                    <Pill key={label} on={on} disabled={readOnly} onClick={() => set({ size: circle ? { diameter: f[0], radius: null, width: null, height: null } : { diameter: null, radius: null, width: f[0], height: f[1] } })}>
                      {label}
                    </Pill>
                  )
                })}
              </div>
            )}
          </div>
        )
      }
      case 'material': {
        const opts = materialOptions(product, nom).filter((x) => x.visible)
        return (
          <Select value={cfg.materialProductId ?? undefined} disabled={readOnly} onValueChange={(v) => set({ materialProductId: v })}>
            <SelectTrigger className="w-full [&>span]:flex-1" aria-label="Матеріал">
              <span className="flex min-w-0 flex-1 items-center gap-2">
                <Layers className="size-4 text-muted-foreground" />
                <SelectValue placeholder={opts.length ? 'Виберіть матеріал' : 'Немає матеріалів'} />
              </span>
            </SelectTrigger>
            <SelectContent>
              {opts.map(({ material: m }) => (
                <SelectItem key={m.id} value={m.id} className="[&>span:last-child]:w-full">
                  <span className="flex w-full items-center justify-between gap-3">
                    <span className="truncate">{m.name}</span>
                    {product.params.some((x) => x.type === 'material' && x.showStock) && <StockBadge m={m} />}
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )
      }
      case 'print': {
        const opts = techOptions(product, nom, cfg.materialProductId)
        return (
          <div className="flex flex-col gap-1">
            <Select value={cfg.printTechnologyId ?? undefined} disabled={readOnly || !opts.length} onValueChange={(v) => set({ printTechnologyId: v })}>
              <SelectTrigger className="w-full" aria-label="Технологія друку">
                <span className="flex items-center gap-2">
                  <Printer className="size-4 text-muted-foreground" />
                  <SelectValue placeholder="—" />
                </span>
              </SelectTrigger>
              <SelectContent>
                {opts.map((o) => (
                  <SelectItem key={o.tech.id} value={o.tech.id}>
                    {o.tech.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <span className="text-xs leading-4 text-muted-foreground">доступні для вибраного матеріалу</span>
          </div>
        )
      }
      case 'chroma': {
        const opts = chromaOptions(product, nom, cfg.materialProductId, cfg.printTechnologyId)
        if (!opts.length) return <span className="text-xs text-muted-foreground">—</span>
        return (
          <Segmented
            ariaLabel="Колірність"
            value={cfg.chromaticityId}
            onChange={(v) => !readOnly && set({ chromaticityId: v })}
            className="self-start [&>button]:h-6 [&>button]:px-2 [&>button]:text-xs"
            options={opts.map((c) => ({ value: c.id, label: c.name }))}
          />
        )
      }
      case 'coating':
      case 'cut': {
        const opts = p.type === 'coating' ? coatingOptions(product, nom, cfg.materialProductId) : cutOptions(product, nom)
        const key = p.type === 'coating' ? 'coatingProductId' : 'cutTypeId'
        return (
          <Select value={cfg[key] ?? undefined} disabled={readOnly || !opts.length} onValueChange={(v) => set({ [key]: v })}>
            <SelectTrigger className="w-full" aria-label={PARAM_LABEL[p.type]}>
              <span className="flex items-center gap-2">
                {p.type === 'cut' && <Scissors className="size-4 text-muted-foreground" />}
                <SelectValue placeholder="—" />
              </span>
            </SelectTrigger>
            <SelectContent>
              {opts.map((o) => (
                <SelectItem key={o.id} value={o.id}>
                  {o.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )
      }
      case 'post': {
        const opts = postOptions(product, nom)
        const free = opts.filter((o) => !cfg.postOperations.some((x) => x.id === o.id))
        return (
          <div className="flex flex-wrap items-center gap-1.5">
            {cfg.postOperations.map((po) => {
              const op = nom.posts.find((o) => o.id === po.id)
              if (!op) return null
              return (
                <span key={po.id} className="inline-flex h-7 items-center gap-1 rounded-md border border-primary bg-primary/6 pr-1 pl-2 text-xs font-medium">
                  {op.name}
                  {op.qtyParam && (
                    <input
                      aria-label={`${op.name}: ${op.qtyParam.label}`}
                      title={op.qtyParam.label}
                      type="number"
                      min={op.qtyParam.min}
                      max={op.qtyParam.max}
                      disabled={readOnly}
                      value={po.qty}
                      onChange={(e) => set({ postOperations: cfg.postOperations.map((x) => (x.id === po.id ? { ...x, qty: Math.min(op.qtyParam!.max, Math.max(op.qtyParam!.min, Number(e.target.value) || op.qtyParam!.min)) } : x)) })}
                      className="num h-5 w-11 rounded-sm border bg-background px-1 text-xs"
                    />
                  )}
                  {!readOnly && (
                    <button type="button" aria-label={`Прибрати «${op.name}»`} onClick={() => set({ postOperations: cfg.postOperations.filter((x) => x.id !== po.id) })} className="grid size-5 cursor-pointer place-items-center rounded-sm border-none bg-transparent p-0 text-muted-foreground hover:bg-accent">
                      <X className="size-3" />
                    </button>
                  )}
                </span>
              )
            })}
            {!readOnly && free.length > 0 && (
              <DropdownMenu>
                <DropdownMenuTrigger className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border bg-background px-2.5 text-xs font-medium">
                  <Plus className="size-3.5" />
                  додати
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                  {free.map((o) => (
                    <DropdownMenuItem key={o.id} onSelect={() => set({ postOperations: [...cfg.postOperations, { id: o.id, qty: o.qtyParam?.default ?? 1 }] })}>
                      <span className="flex flex-col">
                        <span>{o.name}</span>
                        <span className="text-xs text-muted-foreground">{o.sub}</span>
                      </span>
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            {!opts.length && <span className="text-xs text-muted-foreground">—</span>}
          </div>
        )
      }
      case 'qty': {
        const custom = !p.presets.includes(cfg.quantity)
        return (
          <div className="flex flex-wrap items-center gap-2">
            <Segmented
              ariaLabel="Кількість"
              value={custom ? 'own' : String(cfg.quantity)}
              onChange={(v) => !readOnly && (v === 'own' ? set({ quantity: cfg.quantity + p.step }) : set({ quantity: Number(v) }))}
              className="[&>button]:h-6 [&>button]:px-2 [&>button]:text-xs"
              options={[...p.presets.slice(0, compact ? 3 : 5).map((q) => ({ value: String(q), label: formatInt(q) })), { value: 'own', label: 'Своя' }]}
            />
            {custom && <NumInput label="Своя кількість" disabled={readOnly} value={cfg.quantity} min={p.min} onChange={(v) => set({ quantity: v })} />}
          </div>
        )
      }
      case 'sets':
        return (
          <div className="flex items-center gap-2">
            <NumInput label="Комплекти" disabled={readOnly} value={cfg.sets} min={p.min} max={p.max} onChange={(v) => set({ sets: v })} className="w-16" />
            {!compact && <span className="text-xs text-muted-foreground">різні макети в одному тиражі</span>}
          </div>
        )
      case 'pages':
        return (
          <Segmented
            ariaLabel="Кількість сторінок"
            value={String(cfg.pages ?? p.defaultPages)}
            onChange={(v) => !readOnly && set({ pages: Number(v) })}
            className="self-start [&>button]:h-6 [&>button]:px-2 [&>button]:text-xs"
            options={p.presets.map((n) => ({ value: String(n), label: String(n) }))}
          />
        )
    }
  }

  const cust = product.custom
  return (
    <div className={cn('flex flex-col', compact ? 'gap-2.5' : 'gap-3')}>
      {product.params.map((p) => (
        <Field
          key={p.id}
          label={PARAM_LABEL[p.type]}
          plain={!OUTLINED.has(p.type)}
          className={cn(compact && 'rounded-md', highlight === p.id && 'bg-primary/8 shadow-[0_0_0_1px_var(--primary)]')}
        >
          {control(p)}
        </Field>
      ))}
      {!compact && (cust.vdp.on || cust.manualImpose.on) && (
        <div className="mt-1.5 flex flex-col gap-2 border-t pt-2.5">
          <span className="anno">Кастомізація</span>
          {cust.vdp.on && (
            <label className="flex items-center gap-2 text-[13px]">
              <Switch checked={cfg.vdp} disabled={readOnly} onCheckedChange={(v) => set({ vdp: v })} aria-label="Змінні дані" />
              Змінні дані (VDP) · файл додасте на кроці «Макети»
            </label>
          )}
          {cust.manualImpose.on && (
            <div className="flex items-center gap-2 text-[13px]">
              <Switch checked={cfg.manualImposeQty > 0} disabled={readOnly} onCheckedChange={(v) => set({ manualImposeQty: v ? 1 : 0 })} aria-label="Ручна доробка спуску" />
              Ручна доробка спуску
              <NumInput label="Кількість" disabled={readOnly || cfg.manualImposeQty === 0} value={cfg.manualImposeQty || null} min={1} onChange={(v) => set({ manualImposeQty: v })} className="w-16" />
              {showPrices && <span className="text-xs text-muted-foreground">× {formatMoney(45)}</span>}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
