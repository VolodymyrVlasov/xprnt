/** «Розрахунок»: what the price is made of and the figures of the calculation (Cnst-Desk-Open). */
import { Layers, SlidersHorizontal } from 'lucide-react'

import { formatInt, formatMinutes, formatMoney } from '@/lib/format'
import { cn } from '@/lib/utils'

import { showNum } from '../editor/panels/num'
import type { CalculateResponse, CalcValues } from '../types'

const PART: Record<string, string> = { cover: 'Обкладинка', block: 'Блок' }

const partName = (field: string, inserts: number) => {
  const [head] = field.split('.')
  const n = /^inserts\[(\d+)\]$/.exec(head)
  return n ? (inserts > 1 ? `Вставка ${Number(n[1]) + 1}` : 'Вставка') : field.includes('.') ? PART[head] : undefined
}
type Figures = Record<string, unknown>
const isObj = (v: unknown): v is Figures => typeof v === 'object' && v !== null && !Array.isArray(v)
const num = (v: unknown) => (typeof v === 'number' ? v : null)

export function Breakdown({ calc, values, extra, showPrices }: { calc: CalculateResponse; values: CalcValues; extra?: React.ReactNode; showPrices: boolean }) {
  const priced = calc.rows.filter((r) => r.price !== null && (r.qty ?? 0) > 0)
  const twoFilms = (field: string) => priced.some((r) => r.field === field.replace('Front', 'Back')) && field.includes('coating')
  const inserts = values.inserts?.length ?? 0
  const rows = priced.map((r) => {
    const side = !twoFilms(r.field) ? '' : r.field.endsWith('coatingFront') ? ' · лице' : ' · зворот'
    const part = partName(r.field, inserts)
    return { key: r.field, label: `${part ? `${part} · ` : ''}${r.label ?? r.field}${side}`, qty: `${showNum(r.qty!)} ${r.unit ?? ''}`.trim(), price: r.price!, cost: r.cost ?? 0 }
  })

  const figures: [string, string][] = []
  const r = calc.result ?? {}
  const own = (sheet: unknown) => (sheet ? ' · власний' : '')
  const sheetFigures = (f: Figures, name: string, i: number, sheet: unknown) => {
    const p = name ? `${name} · ` : ''
    const label = (s: string) => (p ? p + s.toLowerCase() : s)
    const per = num(f.perSheet)
    const sheets = num(f.sheets)
    if (per !== null) figures.push([label('Виробів на аркуші'), formatInt(per)])
    if (sheets !== null) {
      const sets = Math.max(1, values.sets ?? 1)
      const spare = !name && per && values.quantity ? sheets - Math.ceil(values.quantity / per) * sets : 0
      figures.push([label('Аркушів'), `${formatInt(sheets)}${spare > 0 ? ` · з них приладка ${formatInt(spare)}` : ''}`])
    }
    const plan = calc.sheets[i]
    if (plan) figures.push([label('Розмір аркуша'), `${formatInt(plan.sheetW)} × ${formatInt(plan.sheetH)} мм${own(sheet)}`])
  }
  if (num(r.sheets) !== null) sheetFigures(r, '', 0, values.sheet)
  const parts: [unknown, string, unknown][] = [
    [r.cover, 'Обкладинка', values.parts?.cover?.sheet],
    [r.block, 'Блок', values.parts?.block?.sheet],
    ...(Array.isArray(r.inserts) ? r.inserts : []).map((x, i): [unknown, string, unknown] => [x, inserts > 1 ? `Вставка ${i + 1}` : 'Вставка', values.inserts?.[i]?.sheet]),
  ]
  let at = 0
  for (const [f, name, sheet] of parts) if (isObj(f) && num(f.sheets) !== null) sheetFigures(f, name, at++, sheet)
  if (num(r.items)) figures.push(['Виробів', formatInt(num(r.items)!)])
  if (num(r.spine)) figures.push(['Корінець', `${showNum(Math.round(num(r.spine)! * 10) / 10)} мм`])
  if (num(r.minCut)) figures.push(['Порізка', 'мінімальна'])
  if (calc.minutes > 0) figures.push(['Час виготовлення', `≈ ${formatMinutes(calc.minutes)}`])

  return (
    <div className={cn('grid gap-x-8 gap-y-3 px-4 pb-3.5', showPrices ? 'grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]' : 'grid-cols-2')}>
      <Branch icon={<Layers className="size-4" />} title="Матеріали й операції">
        {rows.map((x) => (
          <Leaf key={x.key}>
            <span className="min-w-0 truncate">{x.label}</span>
            <span className="num ml-auto flex-none text-muted-foreground">{showPrices ? `${x.qty} × ${formatMoney(x.price)}` : x.qty}</span>
            {showPrices && <span className="num w-[96px] flex-none text-right">{formatMoney(x.cost)}</span>}
          </Leaf>
        ))}
        {extra && showPrices && <Leaf>{extra}</Leaf>}
      </Branch>
      <Branch icon={<SlidersHorizontal className="size-4" />} title="Показники">
        {figures.map(([k, v]) => (
          <Leaf key={k}>
            <span className="min-w-0 truncate">{k}</span>
            <span className="num ml-auto flex-none text-muted-foreground">{v}</span>
          </Leaf>
        ))}
      </Branch>
    </div>
  )
}

function Branch({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0 text-[13px]">
      <div className="flex h-8 items-center gap-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
        {icon}
        {title}
      </div>
      <ul className="m-0 list-none p-0">{children}</ul>
    </div>
  )
}

/** a row of the tree: the line goes down the left side and turns to the row */
function Leaf({ children }: { children: React.ReactNode }) {
  return (
    <li className="group relative pl-[26px]">
      <span aria-hidden className="absolute top-0 left-[6px] h-[17px] w-3.5 rounded-bl-md border-b border-l border-input" />
      <span aria-hidden className="absolute top-0 bottom-0 left-[6px] border-l border-input group-last:hidden" />
      <span className="flex min-h-[34px] items-center gap-4 border-b group-last:border-b-0">{children}</span>
    </li>
  )
}
