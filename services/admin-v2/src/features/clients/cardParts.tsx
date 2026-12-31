import { format } from 'date-fns'

import { Skeleton } from '@/components/ui/skeleton'
import { NomCard } from '@/features/nomenclature/parts'
import { STATE_LABEL } from '@/features/stock/model'
import { now } from '@/lib/clock'
import { formatInt, formatMoney } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { CardRole, ClientKind, Supplier } from '@/types/clients'

import { useSupplies } from './api'

const ROLE: Record<CardRole, string> = { client: 'Клієнт', employee: 'Працівник', supplier: 'Постачальник' }

/** «Клієнт», «Працівник», «Постачальник»: everything one card is (Person-Card) */
export function RoleChips({ kind, value, frozen, onToggle }: { kind: ClientKind; value: CardRole[]; frozen: (r: CardRole) => boolean; onToggle: (r: CardRole, on: boolean) => void }) {
  return (
    <div role="group" aria-label="Ролі" className="flex flex-none items-center gap-1.5">
      {(['client', 'employee', 'supplier'] as const)
        .filter((r) => kind === 'contacts' || r !== 'employee')
        .map((r) => {
          const on = value.includes(r)
          return (
            <button
              key={r}
              type="button"
              aria-pressed={on}
              disabled={frozen(r)}
              onClick={() => onToggle(r, !on)}
              className={cn('h-7 cursor-pointer rounded-full border px-2.5 text-xs font-medium whitespace-nowrap disabled:cursor-default', on ? 'border-primary bg-primary text-primary-foreground' : 'bg-background text-foreground hover:bg-accent disabled:text-muted-foreground')}
            >
              {ROLE[r]}
            </button>
          )
        })}
    </div>
  )
}

const day = (at: string | null) => (at ? format(new Date(at), 'dd.MM.yyyy') : '—')

/** «Постачання» of a supplier (Person-Company) */
export function SupplyCard({ s }: { s: Supplier }) {
  const rows: Array<[string, string]> = [
    ['Позицій у номенклатурі', formatInt(s.items)],
    ['Прибуткових накладних', formatInt(s.receipts)],
    ['Остання поставка', day(s.lastAt)],
    ...(s.yearSum === null ? [] : ([[`Сума за ${now().getFullYear()} рік`, formatMoney(s.yearSum)]] as Array<[string, string]>)),
  ]
  return (
    <NomCard title="Постачання">
      <dl className="num m-0 flex flex-col gap-3 text-[13px] leading-5">
        {rows.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-3">
            <dt className="text-muted-foreground">{k}</dt>
            <dd className="m-0">{v}</dd>
          </div>
        ))}
      </dl>
    </NomCard>
  )
}


/** «Поставки»: receipts of the stock from this supplier */
export function SuppliesTab({ kind, id }: { kind: ClientKind; id: string }) {
  const q = useSupplies(kind, id)
  const money = q.data?.some((d) => d.amount !== null) ?? false
  return (
    <section className="min-h-0 flex-1 overflow-auto rounded-lg border bg-card phone:flex-none">
      <table className="tbl mob-list num w-full border-collapse text-sm">
        <thead>
          <tr className="[&>th]:sticky [&>th]:top-0 [&>th]:h-10 [&>th]:border-b [&>th]:bg-muted [&>th]:px-3 [&>th]:text-left [&>th]:text-[13px] [&>th]:font-medium [&>th]:text-muted-foreground">
            <th>Накладна</th>
            <th>Дата</th>
            <th>Що привезли</th>
            <th>Стан</th>
            {money && <th className="!text-right">Сума</th>}
          </tr>
        </thead>
        <tbody>
          {!q.data && !q.isError && (
            <tr>
              <td colSpan={5} className="p-3">
                <Skeleton className="h-24" />
              </td>
            </tr>
          )}
          {q.data?.map((d) => (
            <tr key={d.id} className="[&>td]:h-12 [&>td]:border-b [&>td]:px-3">
              <td className="m-l1 font-medium">
                {d.number}
                {d.invoiceNo && <span className="block text-xs font-normal text-muted-foreground">№ {d.invoiceNo}</span>}
              </td>
              <td className="m-l3 m-one">{day(d.at)}</td>
              <td className="m-w2 max-w-[420px] truncate">{d.summary}</td>
              <td className="m-r1">{STATE_LABEL[d.state]}</td>
              {money && <td className="m-r3 text-right">{d.amount === null ? '—' : formatMoney(d.amount)}</td>}
            </tr>
          ))}
          {(q.data?.length === 0 || q.isError) && (
            <tr>
              <td colSpan={5} className="px-3 py-10 text-center text-muted-foreground">
                {q.isError ? 'Не вдалося завантажити поставки' : 'Поставок ще немає'}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </section>
  )
}
