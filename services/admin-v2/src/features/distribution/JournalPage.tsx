import { addDays, startOfWeek } from 'date-fns'
import { CircleAlert, Copy, ExternalLink, Plus, Settings, Trash2, Wallet } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'

import { FormDialog } from '@/components/shared/FormDialog'
import { JournalFooter } from '@/components/shared/JournalFooter'
import { Button } from '@/components/ui/button'
import { attempt, useOne } from '@/features/money/form'
import { type Column, JournalTable, Two } from '@/features/money/parts'
import { formatDate, formatRange } from '@/lib/format'

import { useDistributions, useFinanceWrites, useSetup } from './api'
import { sumText } from './model'
import { AdminOnly, FinanceTabs, PATH } from './parts'
import type { DistributionRow } from './types'

type Col = 'week' | 'total' | 'payments' | 'payouts' | 'rest' | 'transfer' | 'author'
const week = (date: string) => {
  const monday = startOfWeek(new Date(`${date}T00:00:00`), { weekStartsOn: 1 })
  return formatRange(monday, addDays(monday, 6))
}
const COLS: Column<DistributionRow, Col>[] = [
  { id: 'week', label: 'Тиждень', m: 'm-l1', width: 120, cell: (d) => <Two a={week(d.date)} b={formatDate(`${d.date}T00:00:00`)} /> },
  { id: 'total', label: 'Загалом', m: 'm-r1', width: 110, right: true, cell: (d) => <b className="font-semibold">{sumText(d.total)}</b> },
  { id: 'payments', label: 'Платежі', m: 'm-l2 m-lab', width: 110, right: true, cell: (d) => sumText(d.payments) },
  { id: 'payouts', label: 'Виплати партнерам', m: 'm-r2 m-lab', width: 150, right: true, cell: (d) => sumText(d.payouts) },
  { id: 'rest', label: 'Залишок', width: 100, right: true, cell: (d) => sumText(d.rest) },
  { id: 'transfer', label: 'Переказ', m: 'm-w3', cell: (d) => (d.transfers.length ? <span className="block truncate">{d.transfers.map((t) => `${t.from} → ${t.to}: ${sumText(t.amount)}`).join(', ')}</span> : '—') },
  { id: 'author', label: 'Зберіг · у чаті', width: 170, cell: (d) => <Two a={d.author} b={d.sentAt ? `надіслано ${formatDate(d.sentAt)}` : 'не надіслано'} /> },
]

export const JournalPage = () => (
  <AdminOnly>
    <Journal />
  </AdminOnly>
)

/** «Фінанси» → «Розподіл коштів»: the weeks */
function Journal() {
  const go = useNavigate()
  const q = useDistributions()
  const setup = useSetup()
  const writes = useFinanceWrites()
  const rows = useMemo(() => q.data?.pages.flatMap((p) => p.items) ?? [], [q.data])
  const { row, select } = useOne(rows, 'fund')
  const [removing, setRemoving] = useState<DistributionRow | null>(null)
  const noPartners = setup.data?.partners.length === 0
  const open = (d: DistributionRow) => void go(`${PATH.distribution}/${d.id}`)
  return (
    <>
      <div className="flex min-h-9 flex-none flex-wrap items-center gap-2">
        <Button size="main" disabled={noPartners} onClick={() => void go(`${PATH.distribution}/new`)}>
          <Plus />
          Новий розрахунок
        </Button>
        <FinanceTabs value="distribution" />
        <div className="ml-auto flex items-center gap-1" role="group" aria-label="Дії з розрахунком">
          <Button variant="ghost" size="icon" aria-label="Відкрити" title="Відкрити" disabled={!row} onClick={() => open(row!)}>
            <ExternalLink />
          </Button>
          <Button variant="ghost" size="icon" aria-label="Дублювати" title="Дублювати" disabled={!row} onClick={() => void go(`${PATH.distribution}/new?from=${row!.id}`)}>
            <Copy />
          </Button>
          <Button variant="ghost" size="icon" aria-label="Видалити" title="Видалити" disabled={!row} onClick={() => setRemoving(row)}>
            <Trash2 />
          </Button>
        </div>
      </div>
      <JournalTable
        cols={COLS}
        rows={rows}
        selected={row?.id ?? null}
        onSelect={select}
        onOpen={open}
        loading={q.isPending}
        more={{ can: q.hasNextPage && !q.isFetchingNextPage, run: q.fetchNextPage }}
        empty={{
          icon: q.isError ? <CircleAlert /> : <Wallet />,
          title: q.isError ? 'Не вдалося завантажити розрахунки' : noPartners ? 'Спершу додайте партнерів і рахунки' : 'Розрахунків ще немає',
          action: noPartners && !q.isError && (
            <Button onClick={() => void go(PATH.partners)}>
              <Settings />
              Партнери й рахунки
            </Button>
          ),
        }}
      >
        <JournalFooter total={q.data?.pages[0].total ?? 0} forms={['розрахунок', 'розрахунки', 'розрахунків']} loading={q.isPending} hasMore={q.hasNextPage} fetchingMore={q.isFetchingNextPage} onMore={() => void q.fetchNextPage()} />
      </JournalTable>
      {removing && (
        <FormDialog
          title={`Видалити розрахунок за ${formatDate(`${removing.date}T00:00:00`)}?`}
          description="Платежі за зобовʼязаннями з нього теж перестануть рахуватися."
          width={440}
          onClose={() => setRemoving(null)}
          action={{ label: 'Видалити', icon: <Trash2 />, destructive: true, run: () => attempt('Не видалено')(writes.remove(removing.id), () => (setRemoving(null), toast.success('Розрахунок видалено'))) }}
        />
      )}
    </>
  )
}
