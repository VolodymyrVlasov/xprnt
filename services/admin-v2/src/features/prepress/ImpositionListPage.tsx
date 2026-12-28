import { Download, ExternalLink, LayoutGrid, RefreshCw, SearchX, SlidersHorizontal } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'

import { DateInput } from '@/components/shared/DateInput'
import { FilterPanel, FilterSection } from '@/components/shared/FilterPanel'
import { JournalFooter } from '@/components/shared/JournalFooter'
import { RailStack } from '@/components/shared/RightRail'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Columns } from '@/features/cash/CashPage'
import { attempt, useOne } from '@/features/money/form'
import { CheckList, type Column, JournalTable, Tabs, Two } from '@/features/money/parts'
import { formatDate, formatInt } from '@/lib/format'
import { notImplemented } from '@/lib/notImplemented'

import { type ImpositionCol, useImpositionList, useImpositionStore, usePrepressWrites } from './api'
import { ParamsDialog } from './dialogs'
import { IMPOSITION_LABEL, IMPOSITION_STATES, percent } from './model'
import { ImpositionBadge } from './parts'
import type { ImpositionRow, ImpositionTab } from './types'

const none = <span className="text-muted-foreground">—</span>
const time = (iso: string) => new Date(iso).toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit' })
const COLS: Column<ImpositionRow, ImpositionCol>[] = [
  { id: 'deadline', label: 'Дедлайн', m: 'm-r2', width: 124, cell: (r) => (r.deadline ? <Two a={formatDate(r.deadline)} b={time(r.deadline)} /> : none) },
  { id: 'order', label: 'Замовлення', m: 'm-l1', width: 156, cell: (r) => <Two a={<span className="mono">{r.order}</span>} b={r.client} /> },
  { id: 'item', label: 'Виріб · тираж', m: 'm-l2', cell: (r) => <Two a={<span title={r.item}>{r.item}</span>} b={`${formatInt(r.qty)} ${r.unit}`} /> },
  { id: 'sheet', label: 'Аркуш · машина', width: 188, cell: (r) => <Two a={`${r.sheet.name} ${r.sheet.w} × ${r.sheet.h}`} b={r.machine} /> },
  { id: 'per', label: 'На аркуші', width: 92, cell: (r) => (r.layout ? <Two a={`${r.layout.per_sheet} шт`} b={`${r.layout.layout.cols} × ${r.layout.layout.rows}`} /> : none) },
  { id: 'sheets', label: 'Аркушів', width: 92, right: true, cell: (r) => (r.layout ? <Two a={formatInt(r.layout.sheets)} b={`${formatInt(r.layout.sheets - r.layout.overs)} + ${r.layout.overs}`} /> : none) },
  { id: 'fill', label: 'Заповнення', width: 108, right: true, cell: (r) => (r.layout ? percent(r.layout.utilization) : none) },
  { id: 'state', label: 'Стан', m: 'm-r1', width: 188, cell: (r) => <ImpositionBadge r={r} /> },
]
const EMPTY: Record<ImpositionTab, string> = { queue: 'Черга порожня', attention: 'Усе розкладено', all: 'Виробів ще немає' }

/** «Імпозинг» (/production/imposition, Imp-List, -Filters) */
export function ImpositionListPage() {
  const navigate = useNavigate()
  const store = useImpositionStore()
  const { tab, filters: f, hidden } = store
  const { run } = usePrepressWrites()
  const q = useImpositionList(tab, f)
  const rows = useMemo(() => q.data?.pages.flatMap((p) => p.items) ?? [], [q.data])
  const first = q.data?.pages[0]
  const total = first?.total ?? 0
  const { row, select } = useOne(rows, tab)
  const [panel, setPanel] = useState(false)
  const [params, setParams] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const active = [f.q, f.from || f.to, f.sheets, f.machines, f.states].filter(Boolean).length
  const ready = row?.state === 'ready'
  // without a layout there is no report: the reason is in the check of the file or in the parameters
  const open = (r: ImpositionRow) => {
    if (r.state === 'ready') void navigate(`/imposition/${encodeURIComponent(r.id)}`)
    else if (r.state === 'waiting') void navigate(`/preflight/${encodeURIComponent(r.id)}`)
    else setParams(r.id)
  }
  const again = async () => {
    setBusy(true)
    await attempt('Розкладку не перераховано')(run(row!.id), (r) => (r.state === 'ready' ? toast.success('Розкладку перераховано', { description: `${r.order} · ${r.layout?.sheets ?? 0} арк` }) : toast.error('Розкладку не створено', { description: r.problem ?? undefined })))
    setBusy(false)
  }
  return (
    <>
      <div className="flex min-h-9 flex-none flex-wrap items-center gap-2">
        <Tabs
          label="Імпозинг"
          value={tab}
          onChange={store.setTab}
          items={[
            { id: 'queue', label: 'Черга', count: first?.counts.queue },
            { id: 'attention', label: 'Потребують дії', count: first?.counts.attention },
            { id: 'all', label: 'Усі' },
          ]}
        />
        <div className="ml-auto flex items-center gap-1" role="group" aria-label="Дії з розкладкою">
          <Button variant="ghost" size="icon" aria-label="Відкрити звіт" title="Відкрити звіт" disabled={!ready} onClick={() => open(row!)}>
            <ExternalLink />
          </Button>
          <Button variant="ghost" size="icon" aria-label="Параметри розкладки" title="Параметри розкладки" disabled={!row?.open || row.state === 'waiting'} onClick={() => setParams(row!.id)}>
            <SlidersHorizontal />
          </Button>
          <Button variant="ghost" size="icon" aria-label="Перерахувати" title="Перерахувати" disabled={!row?.open || row.state === 'waiting' || busy} onClick={() => void again()}>
            <RefreshCw className={busy ? 'animate-spin' : undefined} />
          </Button>
          <Button variant="ghost" size="icon" aria-label="Завантажити файли" title="Завантажити файли" disabled={!ready} onClick={() => notImplemented('Файли спуску')}>
            <Download />
          </Button>
        </div>
      </div>

      <JournalTable
        cols={COLS.filter((c) => !hidden.includes(c.id))}
        rows={rows}
        selected={row?.id ?? null}
        onSelect={select}
        onOpen={open}
        loading={!q.data && !q.isError}
        more={{ can: q.hasNextPage && !q.isFetchingNextPage, run: q.fetchNextPage }}
        empty={{
          icon: active ? <SearchX /> : <LayoutGrid />,
          title: q.isError ? 'Не вдалося завантажити вироби' : active ? 'Нічого не знайдено' : EMPTY[tab],
          action: active > 0 && (
            <Button variant="outline" onClick={store.reset}>
              <RefreshCw />
              Скинути фільтри
            </Button>
          ),
        }}
      >
        <JournalFooter total={total} forms={['виріб', 'вироби', 'виробів']} loading={!q.data} hasMore={Boolean(q.hasNextPage)} fetchingMore={q.isFetchingNextPage} onMore={() => void q.fetchNextPage()} />
      </JournalTable>

      <RailStack tabs={[{ label: 'Фільтри й налаштування', badge: active || undefined, onClick: () => setPanel(true) }]} />
      <FilterPanel context="Імпозинг" open={panel} onOpenChange={setPanel} defaultSection="state" onReset={store.reset} showLabel={`Показати ${formatInt(total)}`}>
        <FilterSection value="deadline" title="Дедлайн" summary={f.from || f.to ? `${f.from ? `з ${formatDate(f.from)}` : ''} ${f.to ? `до ${formatDate(f.to)}` : ''}`.trim() : 'Будь-який'} changed={Boolean(f.from || f.to)}>
          <div className="grid grid-cols-2 gap-3">
            <Field label="З">
              <DateInput ariaLabel="Дедлайн з" value={f.from} onChange={(from) => store.setFilters({ from })} />
            </Field>
            <Field label="До">
              <DateInput ariaLabel="Дедлайн до" value={f.to} onChange={(to) => store.setFilters({ to })} />
            </Field>
          </div>
        </FilterSection>
        <FilterSection value="search" title="Пошук" summary={f.q || 'Номер, клієнт, виріб'} changed={Boolean(f.q)}>
          <Field label="Номер, клієнт, виріб">
            <Input value={f.q} aria-label="Номер, клієнт, виріб" onChange={(e) => store.setFilters({ q: e.target.value })} />
          </Field>
        </FilterSection>
        <FilterSection value="sheet" title="Аркуш" summary={f.sheets ? first?.sheets.filter((s) => f.sheets!.includes(s.id)).map((s) => s.name).join(', ') || 'Нічого' : 'Усі'} changed={f.sheets !== null}>
          <CheckList value={f.sheets} onChange={(sheets) => store.setFilters({ sheets })} options={(first?.sheets ?? []).map((s) => ({ id: s.id, label: s.name }))} />
        </FilterSection>
        <FilterSection value="machine" title="Машина" summary={f.machines ? f.machines.join(', ') || 'Нічого' : 'Усі'} changed={f.machines !== null}>
          <CheckList value={f.machines} onChange={(machines) => store.setFilters({ machines })} options={(first?.machines ?? []).map((id) => ({ id, label: id }))} />
        </FilterSection>
        <FilterSection value="state" title="Стан" summary={f.states ? f.states.map((s) => IMPOSITION_LABEL[s]).join(', ') || 'Нічого' : 'Будь-який'} changed={f.states !== null}>
          <CheckList value={f.states} onChange={(states) => store.setFilters({ states })} options={IMPOSITION_STATES.map((id) => ({ id, label: IMPOSITION_LABEL[id] }))} />
        </FilterSection>
        <Columns cols={COLS} hidden={hidden} onToggle={store.toggleCol} />
      </FilterPanel>

      {params && <ParamsDialog id={params} onClose={() => setParams(null)} />}
    </>
  )
}
