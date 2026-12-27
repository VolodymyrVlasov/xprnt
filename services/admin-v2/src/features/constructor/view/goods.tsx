/** Cups, T-shirts and canvases of the calculator: switches, colour swatches, the size table and the drawings (boards Cnst-Desk-Cup, -Shirt, -Canvas). */
import { useId, useState } from 'react'

import { Segmented } from '@/components/shared/Segmented'
import { Input } from '@/components/ui/input'
import { formatInt } from '@/lib/format'
import { cn } from '@/lib/utils'

import { parseNum, showNum } from '../editor/panels/num'
import { setCell, type ShirtValue, shirtsTotal, shirtTable } from '../model/goods'
import type { SourceIndex } from '../model/sources'
import type { CalcValues, RollPlan, SourceItem, VariantsParam } from '../types'
import { Dot, MenuField } from './controls'

// ---------------------------------------------------------------- fields

/** more values than this do not fit into one row of the switch */
const SWITCH_MAX = 8

const Caption = ({ id, children }: { id?: string; children: React.ReactNode }) => (
  <span id={id} className="text-[13px] leading-4 text-muted-foreground">
    {children}
  </span>
)

/** a switch in the look of «Конструктор · Десктоп · Мобільний», as wide as the column */
export function SwitchField({ label, value, options, onChange }: { label: string; value: string | null; options: { value: string; label: string }[]; onChange: (v: string) => void }) {
  if (options.length > SWITCH_MAX) return <MenuField label={label} value={value} groups={[{ items: options }]} onChange={(v) => v && onChange(v)} />
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Caption>{label}</Caption>
      <Segmented ariaLabel={label} value={value} options={options} onChange={onChange} className="flex h-10 [&>button]:h-9 [&>button]:min-w-0 [&>button]:flex-1 [&>button]:justify-center [&>button]:px-1 [&>button]:text-sm" />
    </div>
  )
}

export function SwatchField({ label, value, options, colors, onChange }: { label: string; value: string | null; options: string[]; colors: Record<string, string[]>; onChange: (v: string) => void }) {
  const name = useId()
  return (
    <div role="radiogroup" aria-labelledby={`${name}l`} className="flex min-w-0 flex-col gap-[11px]">
      <Caption id={`${name}l`}>
        {label} <b className="ml-0.5 font-medium text-foreground">{value}</b>
      </Caption>
      <div className="-ml-[5px] flex flex-wrap gap-2">
        {options.map((o) => (
          <label key={o} title={o} className="relative size-8 cursor-pointer rounded-full border-2 border-transparent p-[3px] has-checked:border-primary has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring has-disabled:cursor-default">
            <input type="radio" name={name} aria-label={o} checked={o === value} onChange={() => onChange(o)} className="absolute inset-0 m-0 size-full cursor-[inherit] opacity-0" />
            <Dot colors={colors[o]} className="size-full" />
          </label>
        ))}
      </div>
    </div>
  )
}

/** whole pieces; an empty field is 0 */
export function CountInput({ value, onChange, label, invalid, className, min = 0 }: { value: number; onChange: (v: number) => void; label: string; invalid?: boolean; className?: string; min?: number }) {
  const [text, setText] = useState<string | null>(null)
  return (
    <Input
      inputMode="numeric"
      aria-label={label}
      aria-invalid={invalid || undefined}
      placeholder="0"
      value={text ?? (value ? showNum(value) : '')}
      onChange={(e) => {
        setText(e.target.value)
        onChange(Math.max(min, Math.round(parseNum(e.target.value) ?? 0)))
      }}
      onBlur={() => setText(null)}
      className={cn('num h-10 px-0.5 text-center disabled:bg-background', className)}
    />
  )
}

/** «Стать» × «Розмір»: quantities of every shirt; «–» — there is no such item */
export function SizeTable({ ix, param, values, invalid, onChange }: { ix: SourceIndex; param: VariantsParam; values: CalcValues; invalid?: boolean; onChange: (v: ShirtValue) => void }) {
  const shirt = values.shirt ?? { choice: {}, cells: {} }
  const { rows, cols, cell } = shirtTable(ix, param, shirt)
  const sum = 'num p-0 text-right font-semibold'
  return (
    <table className="-mt-1.5 w-full table-fixed border-separate border-spacing-x-0 border-spacing-y-1.5 text-[13px]">
      <thead>
        <tr className="text-muted-foreground">
          <td className="w-[72px] p-0" />
          {cols.map((c) => (
            <th key={c} scope="col" className="p-0 text-center font-medium">
              {c}
            </th>
          ))}
          <th scope="col" className="w-[52px] p-0 text-right font-medium">
            Разом
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r}>
            <th scope="row" className="truncate p-0 text-left font-medium">
              {r}
            </th>
            {cols.map((c) => {
              const it = cell(r, c)
              return (
                <td key={c} className="px-[3px] py-0 text-center text-muted-foreground">
                  {it ? <CountInput label={[r, c].filter(Boolean).join(', ')} invalid={invalid} value={shirt.cells[String(it.id)] ?? 0} onChange={(q) => onChange(setCell(shirt, it.id, q))} className="text-[15px] text-foreground md:text-[15px]" /> : '–'}
                </td>
              )
            })}
            <td className={sum}>{formatInt(cols.reduce((a, c) => a + (shirt.cells[String(cell(r, c)?.id)] ?? 0), 0))}</td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr>
          <td colSpan={cols.length + 1} className="p-0 text-muted-foreground">
            Усього футболок
          </td>
          <td className={sum}>{formatInt(shirtsTotal(values))}</td>
        </tr>
      </tfoot>
    </table>
  )
}

// ---------------------------------------------------------------- drawings
const LINE = 'color-mix(in oklab, var(--foreground) 60%, var(--card))'
const PRINT = 'color-mix(in oklab, var(--primary) 10%, #fff)'
const text = { fill: 'var(--foreground)', fontSize: 12, fontWeight: 500, textAnchor: 'middle' } as const

/** the cup by its real height and diameter; the dashed field is the print. The outside is white, the inside (and the handle) in the colour */
export function CupScheme({ item, colors, big }: { item: SourceItem; colors: string[]; big: boolean }) {
  const c = item.cup
  if (!c) return null
  const k = Math.min(big ? 2.4 : 1.2, (big ? 210 : 106) / c.diameterMm, (big ? 290 : 160) / c.heightMm)
  const w = c.diameterMm * k
  const h = c.heightMm * k
  const rx = w / 2
  const ry = rx * 0.26
  const x0 = 46
  const x1 = x0 + w
  const cx = x0 + rx
  const y0 = ry + 6
  const y1 = y0 + h
  const inset = Math.max(0, ((c.heightMm - c.printHeightMm) / 2) * k)
  // a chameleon is black outside until it is hot: the inside is the second colour
  const inside = colors[1] ?? colors[0]
  const handle = c.colorHandle ? colors[0] : '#fff'
  const hw = h * 0.094
  const grip = `M${x1 - 3} ${y0 + h * 0.17}C${x1 - 3 + h * 0.158} ${y0 + h * 0.11} ${x1 - 3 + h * 0.295} ${y0 + h * 0.2} ${x1 - 3 + h * 0.286} ${y0 + h * 0.44}S${x1 - 3 + h * 0.158} ${y0 + h * 0.76} ${x1 - 3} ${y0 + h * 0.76}`
  const bottom = y1 + ry + 14
  const W = x1 + h * 0.286 + hw / 2 + 2
  return (
    <svg viewBox={`0 0 ${W} ${bottom + 24}`} width={W} role="img" aria-label={`Чашка: висота ${c.heightMm} мм, діаметр ${c.diameterMm} мм, поле друку ${c.printWidthMm} на ${c.printHeightMm} мм`} className="block h-auto max-w-full overflow-visible">
      <path d={grip} fill="none" stroke={LINE} strokeWidth={hw + 2.4} />
      <path d={grip} fill="none" stroke={handle} strokeWidth={hw} />
      <path d={`M${x0} ${y0}V${y1}A${rx} ${ry} 0 0 0 ${x1} ${y1}V${y0}Z`} fill="#fff" stroke={LINE} strokeWidth={1.25} />
      <path d={`M${x0 + 0.6} ${y0 + inset}A${rx} ${ry} 0 0 0 ${x1 - 0.6} ${y0 + inset}V${y1 - inset}A${rx} ${ry} 0 0 1 ${x0 + 0.6} ${y1 - inset}Z`} fill={PRINT} stroke="var(--primary)" strokeDasharray="4 3" />
      <ellipse cx={cx} cy={y0} rx={rx} ry={ry} fill="#fff" stroke={LINE} strokeWidth={1.25} />
      <ellipse cx={cx} cy={y0} rx={rx * 0.946} ry={ry * 0.867} fill={inside} stroke={LINE} strokeWidth={0.75} />
      <text {...text} fill="#18181b" x={cx} y={(y0 + y1) / 2 + ry / 2 + 4}>
        {big ? 'Поле друку' : 'Друк'}
        <tspan x={cx} dy={16}>
          {c.printWidthMm} × {c.printHeightMm}
        </tspan>
      </text>
      <path d={`M30 ${y0}V${y1}M26 ${y0}h8M26 ${y1}h8M${x0} ${bottom}H${x1}M${x0} ${bottom - 4}v8M${x1} ${bottom - 4}v8`} fill="none" stroke="var(--muted-foreground)" />
      <text {...text} transform={`translate(22 ${(y0 + y1) / 2}) rotate(-90)`}>
        {c.heightMm} мм
      </text>
      <text {...text} x={cx} y={bottom + 18}>
        ⌀ {c.diameterMm} мм
      </text>
    </svg>
  )
}

/** «310 мл, синя», «Синя всередині й ручка» */
export function CupCaption({ item, color, volume, colored }: { item: SourceItem; color: string; volume: string; colored: boolean }) {
  return (
    <>
      <b className="text-[13px] font-semibold">
        {volume}, {color.toLowerCase()}
      </b>
      {colored && (
        <span className="text-xs text-muted-foreground">
          {color} всередині{item.cup?.colorHandle ? ' й ручка' : ''}
        </span>
      )}
    </>
  )
}

/** the pictures on the roll: dashed — the face without the wrap and the line where the piece is cut off */
export function RollScheme({ plan, width = 165, maxHeight = 236 }: { plan: RollPlan; width?: number; maxHeight?: number }) {
  const { rollW, rows, wrap, items } = plan
  const used = rows.reduce((a, r) => a + r.count * r.h, 0)
  const H = Math.min(Math.max((rollW * maxHeight) / width, used * 1.04), rollW * 5)
  const w = Math.min(width, (maxHeight * rollW) / H)
  const item = { fill: 'color-mix(in oklab, var(--primary) 12%, var(--card))', stroke: 'var(--primary)', vectorEffect: 'non-scaling-stroke' } as const
  const dash = { fill: 'none', stroke: 'var(--primary)', strokeDasharray: '3 3', vectorEffect: 'non-scaling-stroke' } as const
  const boxes: { x: number; y: number; w: number; h: number }[] = []
  let y = 0
  for (const r of rows)
    for (let i = 0; i < r.count; i++, y += r.h)
      for (let c = 0; c < r.perRow && boxes.length < items && y < H; c++) {
        const gap = (rollW - r.perRow * r.w) / (r.perRow + 1)
        boxes.push({ x: gap + c * (r.w + gap), y, w: r.w, h: r.h })
      }
  return (
    <svg viewBox={`0 0 ${rollW} ${H}`} width={w} role="img" aria-label={`Рулон ${formatInt(rollW)} мм, ${rows[0].perRow} шт у ряд`} className="block h-auto max-w-full flex-none">
      <rect x={0.5} y={0.5} width={rollW - 1} height={H - 1} fill="var(--card)" stroke="var(--input)" vectorEffect="non-scaling-stroke" />
      {boxes.map((b, i) => (
        <g key={i}>
          <rect x={b.x} y={b.y} width={b.w} height={b.h} {...item} />
          {wrap > 0 && <rect x={b.x + wrap} y={b.y + wrap} width={b.w - 2 * wrap} height={b.h - 2 * wrap} {...dash} />}
        </g>
      ))}
      {used < H && <path d={`M0 ${used}H${rollW}`} {...dash} />}
    </svg>
  )
}
