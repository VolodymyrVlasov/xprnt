import { CircleAlert } from 'lucide-react'
import { useState } from 'react'

import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { parseNum } from '@/features/constructor/editor/panels/num'
import type { SourceIndex } from '@/features/constructor/model/sources'
import { PlainSelect } from '@/features/import/PlainSelect'
import { cn } from '@/lib/utils'

import { type ColumnKey, linkKeys, SIZE_ATTRIBUTE, sizeRange } from '../model/template'
import { cellError, checkColumns, type Checked, type Draft, type DraftState, garmentGroups, linkNames, linkValues, pointCount } from './model'

const STATE: Record<DraftState, [string, string]> = {
  new: ['Нове', 'bg-success-soft text-success'],
  update: ['Оновиться', 'bg-warning-soft text-warning'],
  same: ['Без змін', 'bg-muted text-muted-foreground'],
  error: ['Помилка', 'bg-destructive-soft text-destructive'],
}
export const Chip = ({ className, children }: { className: string; children: React.ReactNode }) => <span className={cn('inline-flex h-[22px] items-center rounded-sm px-2 text-xs font-medium whitespace-nowrap', className)}>{children}</span>

/** both sides of a photo */
const POINTS = 18
const TH = 'sticky top-0 z-[1] h-10 border-b bg-muted px-3 text-left text-[13px] font-medium whitespace-nowrap text-muted-foreground'

/** step 3: the templates of the files, the link to the nomenclature and the measurements are corrected here */
export function CheckStep({ checked, off, ix, onToggle, onChange }: { checked: Checked[]; off: ReadonlySet<string>; ix: SourceIndex; onToggle: (keys: string[], on: boolean) => void; onChange: (key: string, f: (d: Draft) => Draft) => void }) {
  // the first one with a problem is open
  const [open, setOpen] = useState(() => (checked.find((c) => c.error) ?? checked[0])?.draft.key)
  const cur = checked.find((c) => c.draft.key === open)
  const names = linkNames(ix)
  const groups = garmentGroups(ix).map((g) => ({ value: g.id, label: g.name }))
  const free = checked.filter((c) => c.state === 'new' || c.state === 'update').map((c) => c.draft.key)
  const on = free.filter((k) => !off.has(k)).length
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pb-6">
      <section aria-label="Лекала з файлу" className="max-h-[45%] flex-none overflow-auto rounded-lg border bg-card">
        <table className="tbl w-full table-fixed border-collapse text-sm">
          <colgroup>
            <col style={{ width: 44 }} />
            <col />
            <col style={{ width: 160 }} />
            {names.map((n) => (
              <col key={n} style={{ width: 160 }} />
            ))}
            <col style={{ width: 120 }} />
            <col style={{ width: 88 }} />
            <col style={{ width: 116 }} />
          </colgroup>
          <thead>
            <tr>
              <th className={TH}>
                <Checkbox aria-label="Вибрати всі" disabled={!free.length} checked={on > 0 && (on === free.length || 'indeterminate')} onCheckedChange={() => onToggle(free, on < free.length)} />
              </th>
              {['Лекало', 'Група', ...names, 'Розміри', 'Точки', 'Стан'].map((h) => (
                <th key={h} className={TH}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {checked.map((c) => {
              const { draft: d } = c
              const group = ix.groups.get(d.groupId)
              const active = d.key === open
              const can = c.state === 'new' || c.state === 'update'
              const points = pointCount(d)
              return (
                <tr key={d.key} aria-selected={active} onClick={() => setOpen(d.key)} className={cn('h-12 cursor-pointer [&>td]:border-b [&>td]:px-3 [&>td]:py-1', active ? '[&>td]:bg-muted [&>td:first-child]:shadow-[inset_3px_0_0_var(--primary)]' : 'hover:[&>td]:bg-accent/60')}>
                  <td onClick={(e) => e.stopPropagation()}>
                    <Checkbox aria-label={`Імпортувати ${c.template.name}`} disabled={!can} checked={can && !off.has(d.key)} onCheckedChange={(v) => onToggle([d.key], v === true)} />
                  </td>
                  <td className="truncate font-semibold" title={c.template.name}>
                    <button type="button" className="max-w-full cursor-pointer truncate border-none bg-transparent p-0 text-left font-semibold outline-none focus-visible:underline" onClick={() => setOpen(d.key)}>
                      {c.template.name}
                    </button>
                  </td>
                  <td>
                    <PlainSelect label={`${d.name}: група`} value={d.groupId || null} options={groups} invalid={!d.groupId} onChange={(v) => v && v !== d.groupId && onChange(d.key, (x) => ({ ...x, groupId: v, attributes: {} }))} />
                  </td>
                  {names.map((n) => (
                    <td key={n}>
                      {group && linkKeys(group).includes(n) ? (
                        <PlainSelect label={`${d.name}: ${n.toLowerCase()}`} value={d.attributes[n] ?? null} options={linkValues(ix, d.groupId, n).map((v) => ({ value: v, label: v }))} invalid={!d.attributes[n]} onChange={(v) => v && onChange(d.key, (x) => ({ ...x, attributes: { ...x.attributes, [n]: v } }))} />
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                  ))}
                  <td className="num truncate">{d.rows.length ? `${sizeRange({ sizes: c.template.sizes.filter((s) => d.rows.some((r) => r.size === s.size)) })} · ${d.rows.length}` : '—'}</td>
                  <td className="num">{points ? `${points} з ${POINTS}` : '—'}</td>
                  <td>
                    <Chip className={STATE[c.state][1]}>{STATE[c.state][0]}</Chip>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </section>
      {cur && (cur.draft.rows.length > 0 || cur.error) && <Sizes key={cur.draft.key} c={cur} onChange={(f) => onChange(cur.draft.key, f)} />}
    </div>
  )
}

function Sizes({ c, onChange }: { c: Checked; onChange: (f: (d: Draft) => Draft) => void }) {
  const columns = checkColumns(c)
  const guessed = [...c.estimated].length
  const rows = c.template.sizes.filter((s) => c.draft.rows.some((r) => r.size === s.size))
  const set = (size: string, key: ColumnKey, v: number) => onChange((d) => ({ ...d, rows: d.rows.map((r) => (r.size === size ? { ...r, values: { ...r.values, [key]: v } } : r)) }))
  return (
    <section aria-label="Мірки" className="flex-none overflow-hidden rounded-lg border bg-card">
      <div className="card-head">
        <h2 className="m-0 truncate text-sm font-semibold">{c.template.name}, мм</h2>
        {guessed > 0 && <Chip className="num ml-auto bg-background text-muted-foreground">≈ оцінено {guessed}</Chip>}
      </div>
      {c.error && (
        <div role="alert" className="flex items-center gap-2 border-b bg-destructive-soft px-4 py-2.5 text-[13px] leading-[18px] font-medium text-destructive">
          <CircleAlert className="size-4 flex-none" />
          {c.error}
        </div>
      )}
      {rows.length > 0 && (
        <table className="tbl w-full table-fixed border-collapse text-sm">
          <colgroup>
            <col style={{ width: 88 }} />
          </colgroup>
          <thead>
            <tr className="[&>th]:h-9 [&>th]:border-b [&>th]:px-1 [&>th]:text-xs [&>th]:font-medium [&>th]:text-muted-foreground">
              <th className="text-left">{SIZE_ATTRIBUTE}</th>
              {columns.map((x) => (
                <th key={x.key}>{x.group === 'Виріб' ? x.label : `${x.group}, ${x.label.toLowerCase()}`}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.size} className="[&>td]:h-[46px] [&>td]:border-b [&>td]:px-1 [&>td]:py-[5px]">
                <td className="font-semibold">{r.size}</td>
                {columns.map((x) => (
                  <td key={x.key}>
                    <Cell label={`${r.size}, ${x.group.toLowerCase()}, ${x.label.toLowerCase()}`} value={r[x.key] ?? 0} guessed={c.estimated.has(`${r.size}:${x.key}`)} error={cellError(c, r, x.key)} onChange={(v) => set(r.size, x.key, v)} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  )
}

/** «≈» — estimated; a number typed over it is not */
function Cell({ label, value, guessed, error, onChange }: { label: string; value: number; guessed: boolean; error: string | null; onChange: (v: number) => void }) {
  const [text, setText] = useState<string | null>(null)
  return (
    <Input
      inputMode="numeric"
      aria-label={guessed ? `${label}, оцінено` : label}
      aria-invalid={Boolean(error) || undefined}
      title={error ?? (guessed ? 'Оцінено: у файлі цієї мірки немає' : undefined)}
      value={text ?? (value ? `${guessed ? '≈ ' : ''}${value}` : '')}
      onFocus={(e) => {
        setText(value ? String(value) : '')
        const el = e.currentTarget
        requestAnimationFrame(() => el.select())
      }}
      onChange={(e) => {
        setText(e.target.value)
        onChange(Math.max(0, Math.round(parseNum(e.target.value) ?? 0)))
      }}
      onBlur={() => setText(null)}
      className={cn('num h-9 px-1 text-center shadow-none', guessed && 'border-dashed text-muted-foreground')}
    />
  )
}
