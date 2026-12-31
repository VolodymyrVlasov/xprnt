import { format } from 'date-fns'
import { SearchX } from 'lucide-react'

import { JournalFooter } from '@/components/shared/JournalFooter'
import { StateBlock } from '@/components/shared/StateBlock'
import { Skeleton } from '@/components/ui/skeleton'
import { formatInt } from '@/lib/format'
import { formatPhone } from '@/lib/phone'
import { rowPress } from '@/lib/rowPress'
import { usePhone } from '@/lib/usePhone'
import { cn } from '@/lib/utils'
import type { SupplierRow } from '@/types/clients'

const COLS: Array<[string, number | undefined, boolean?]> = [['Постачальник', undefined], ['Телефон', 220], ['Контакт', 240], ['Позицій', 120, true], ['Остання поставка', 176, true]]
const day = (at: string | null) => (at ? format(new Date(at), 'dd.MM.yyyy') : '—')

/** «Постачальники» of the clients (Person-Suppliers): companies and people from the dictionary of suppliers. */
export function SuppliersTable({ rows, failed, onOpen }: { rows: SupplierRow[] | undefined; failed: boolean; onOpen: (s: SupplierRow) => void }) {
  const phone = usePhone()
  return (
    <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border bg-card" aria-busy={!rows || undefined}>
      <div className="min-h-0 flex-1 overflow-auto">
        <table className="tbl mob-list num w-full table-fixed border-collapse text-sm">
          <colgroup>
            {COLS.map(([l, w]) => (
              <col key={l} style={w ? { width: w } : undefined} />
            ))}
          </colgroup>
          <thead>
            <tr>
              {COLS.map(([l, , right]) => (
                <th key={l} className={cn('sticky top-0 z-[1] h-10 border-b bg-muted px-4 text-[13px] font-medium whitespace-nowrap text-muted-foreground', right ? 'text-right' : 'text-left')}>
                  {l}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {!rows && !failed && (
              <tr>
                <td colSpan={5} className="p-4">
                  <Skeleton className="h-32" />
                </td>
              </tr>
            )}
            {rows?.map((s) => (
              <tr
                key={s.id}
                tabIndex={0}
                onDoubleClick={() => onOpen(s)}
                onKeyDown={(e) => e.key === 'Enter' && onOpen(s)}
                {...rowPress(phone, () => undefined, () => onOpen(s))}
                className="h-[52px] cursor-default select-none hover:[&>td]:bg-accent/60 [&>td]:border-b [&>td]:px-4"
              >
                <td className="m-l1">
                  <span className="flex min-w-0 items-center gap-2.5">
                    <button type="button" onClick={() => onOpen(s)} className="min-w-0 cursor-pointer truncate border-none bg-transparent p-0 text-left font-semibold hover:underline">
                      {s.name}
                    </button>
                    {s.isClient && <span className="inline-flex h-[22px] flex-none items-center rounded-md border px-2 text-xs">також клієнт</span>}
                  </span>
                </td>
                <td className="m-l2">{s.phone ? formatPhone(s.phone) : <span className="text-muted-foreground">{phone ? 'без телефону' : 'немає'}</span>}</td>
                <td className="m-r2 truncate">{s.mainContact ?? <span className="text-muted-foreground">{phone ? 'без контакту' : 'немає'}</span>}</td>
                <td className="m-l3 m-one text-right">
                  <span className="hidden phone:inline">позицій: </span>
                  {formatInt(s.items)}
                </td>
                <td className="m-r3 m-one text-right">
                  <span className="hidden phone:inline">{s.lastAt ? 'поставка ' : 'поставок '}</span>
                  {phone && !s.lastAt ? 'немає' : day(s.lastAt)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {(failed || rows?.length === 0) && <StateBlock tone={failed ? 'error' : undefined} icon={<SearchX />} title={failed ? 'Не вдалося завантажити постачальників' : 'Постачальників немає'} />}
      </div>
      <JournalFooter total={rows?.length ?? 0} forms={['постачальник', 'постачальники', 'постачальників']} loading={!rows && !failed} hasMore={false} onMore={() => undefined} />
    </section>
  )
}
