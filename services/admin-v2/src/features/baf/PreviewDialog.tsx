import { FormDialog } from '@/components/shared/FormDialog'
import { formatInt } from '@/lib/format'

import type { ImportLists, ImportResult, NoteKind } from './types'

const LIST_LABEL: Record<keyof ImportLists, string> = { clients: 'Клієнти', suppliers: 'Постачальники', items: 'Номенклатура', orders: 'Замовлення' }
const KINDS: { kind: NoteKind; label: string }[] = [
  { kind: 'change', label: 'Зміниться' },
  { kind: 'kept', label: 'Лишиться як є' },
  { kind: 'warning', label: 'Зверніть увагу' },
  { kind: 'skipped', label: 'Буде пропущено' },
]

/** what the server would write, before it is written */
export function PreviewDialog({ result, action, onClose }: { result: ImportResult; action: { label: string; icon: React.ReactNode; run: () => Promise<unknown> }; onClose: () => void }) {
  const lists = (Object.keys(LIST_LABEL) as (keyof ImportLists)[]).filter((k) => Object.values(result[k]).some((n) => n > 0))
  return (
    <FormDialog title="Що зміниться" width={720} action={action} onClose={onClose}>
      <table className="tbl num w-full border-collapse text-sm">
        <thead>
          <tr className="[&>th]:h-8 [&>th]:border-b [&>th]:px-2 [&>th]:text-right [&>th]:text-[13px] [&>th]:font-medium [&>th]:text-muted-foreground [&>th:first-child]:text-left">
            <th>Дані</th>
            <th>Нові</th>
            <th>Оновляться</th>
            <th>Без змін</th>
            <th>Пропущені</th>
          </tr>
        </thead>
        <tbody>
          {lists.map((k) => (
            <tr key={k} className="h-9 [&>td]:border-b [&>td]:px-2 [&>td]:text-right">
              <td className="!text-left font-semibold">{LIST_LABEL[k]}</td>
              <td>{formatInt(result[k].created)}</td>
              <td>{formatInt(result[k].updated)}</td>
              <td>{formatInt(result[k].same)}</td>
              <td>{formatInt(result[k].skipped)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {result.branch && <p className="m-0 text-sm">Залишки: {result.branch}</p>}
      {KINDS.filter((x) => result.totals[x.kind]).map(({ kind, label }) => {
        const notes = result.notes.filter((n) => n.kind === kind)
        const more = result.totals[kind]! - notes.length
        return (
          <section key={kind} aria-label={label}>
            <h3 className="m-0 mb-1 text-[13px] font-semibold">
              {label} <span className="num font-medium text-muted-foreground">{formatInt(result.totals[kind]!)}</span>
            </h3>
            <ul className="m-0 max-h-40 list-none overflow-auto rounded-md border p-0 text-[13px]">
              {notes.map((n, i) => (
                <li key={i} className="flex gap-3 border-b px-2 py-1 last:border-b-0">
                  <span className="w-[220px] flex-none truncate" title={`${n.title} · ${n.code}`}>
                    {n.title}
                  </span>
                  <span className="min-w-0">{n.text}</span>
                </li>
              ))}
              {more > 0 && <li className="px-2 py-1 text-muted-foreground">Ще {formatInt(more)}</li>}
            </ul>
          </section>
        )
      })}
    </FormDialog>
  )
}
