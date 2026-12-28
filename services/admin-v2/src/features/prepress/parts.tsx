import { cn } from '@/lib/utils'
import { Chip } from '@/features/money/parts'

import { IMPOSITION_LABEL, PREFLIGHT_LABEL } from './model'
import type { ImpositionRow, PreflightRow, PreflightState, PrepressItem, SheetLayout } from './types'

const OK = 'bg-success-soft text-success'
const WARN = 'bg-warning-soft text-warning'
const BAD = 'bg-destructive-soft text-destructive'
const PREFLIGHT_CLASS: Record<PreflightState, string> = { error: BAD, warn: WARN, ok: OK, approved: OK }
const Under = ({ children }: { children: string }) => (
  <div className="truncate text-xs leading-4 text-muted-foreground" title={children}>
    {children}
  </div>
)
export const PreflightBadge = ({ r }: { r: Pick<PreflightRow, 'state' | 'approved'> }) => (
  <>
    <Chip className={PREFLIGHT_CLASS[r.state]}>{PREFLIGHT_LABEL[r.state]}</Chip>
    {r.approved && <Under>{r.approved.by}</Under>}
  </>
)
export const ImpositionBadge = ({ r }: { r: Pick<ImpositionRow, 'state' | 'problem'> }) => (
  <>
    <Chip className={r.state === 'ready' ? OK : r.state === 'error' ? BAD : WARN}>{IMPOSITION_LABEL[r.state]}</Chip>
    {r.problem && <Under>{r.problem}</Under>}
  </>
)

/** the line a window works with */
export function ItemHead({ r, sub }: { r: PrepressItem; sub: string }) {
  return (
    <div className="num flex items-start justify-between gap-3 rounded-lg bg-muted px-3.5 py-2.5 text-[13px] leading-[18px]">
      <span className="flex min-w-0 flex-col">
        <b className="truncate font-semibold">
          {r.item} · {r.qty.toLocaleString('uk-UA')} {r.unit}
        </b>
        <span className="truncate text-xs text-muted-foreground">{sub}</span>
      </span>
      <span className="flex max-w-[45%] flex-none flex-col text-right">
        <span className="mono">{r.order}</span>
        <span className="truncate text-xs text-muted-foreground">{r.client}</span>
      </span>
    </div>
  )
}

/** the sheet to scale: the printable field, the items with their bleeds */
export function SheetPicture({ p, maxW, maxH }: { p: SheetLayout; maxW: number; maxH: number }) {
  const k = Math.min(maxW / p.sheet.w, maxH / p.sheet.h)
  const cell = { w: p.item_size.w + 2 * p.bleed, h: p.item_size.h + 2 * p.bleed }
  const { cols, rows } = p.layout
  const left = (p.sheet.w - cols * cell.w - (cols - 1) * p.gap) / 2
  const top = (p.sheet.h - rows * cell.h - (rows - 1) * p.gap) / 2
  return (
    <div className="flex flex-col gap-1">
      <span className="mono text-[11px] text-muted-foreground">
        {p.sheet.name} · {p.sheet.w} × {p.sheet.h} мм
      </span>
      <div role="img" aria-label={`Схема аркуша ${p.sheet.name}: ${cols} × ${rows}`} className="relative border bg-white shadow-xs" style={{ width: p.sheet.w * k, height: p.sheet.h * k }}>
        <div className="absolute border border-dashed border-muted-foreground/40" style={{ left: ((p.sheet.w - p.printable.w) / 2) * k, top: ((p.sheet.h - p.printable.h) / 2) * k, width: p.printable.w * k, height: p.printable.h * k }} />
        {Array.from({ length: p.per_sheet }, (_, i) => (
          <span
            key={i}
            className={cn('num absolute grid place-items-center overflow-hidden border border-primary bg-primary/8 text-[10px] text-primary', p.round && 'rounded-full')}
            style={{ left: (left + (i % cols) * (cell.w + p.gap)) * k, top: (top + Math.floor(i / cols) * (cell.h + p.gap)) * k, width: cell.w * k, height: cell.h * k }}
          >
            {i + 1}
          </span>
        ))}
      </div>
      <span className="mono self-end text-[11px] text-muted-foreground">волокно ↕</span>
    </div>
  )
}
