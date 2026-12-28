import { CircleCheckBig, ExternalLink, FileCheck2, Pencil, RefreshCw, SearchX, Upload } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'

import { FilterPanel, FilterSection } from '@/components/shared/FilterPanel'
import { JournalFooter } from '@/components/shared/JournalFooter'
import { RailStack } from '@/components/shared/RightRail'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { useCurrentUser } from '@/features/auth/authStore'
import { Columns, Period } from '@/features/cash/CashPage'
import { COLOR_LABEL, FORMAT_LABEL } from '@/features/constructor/editor/rules'
import { attempt, useOne } from '@/features/money/form'
import { CheckList, type Column, JournalTable, Tabs, Two } from '@/features/money/parts'
import { formatDate, formatInt } from '@/lib/format'

import { type PreflightCol, usePreflightList, usePreflightStore, usePrepressWrites, useProfiles } from './api'
import { checkedToast } from './checkedToast'
import { ApproveDialog, BaseProfileDialog, ReplaceDialog } from './dialogs'
import { PREFLIGHT_LABEL, PREFLIGHT_STATES } from './model'
import { PreflightBadge } from './parts'
import type { PreflightProfile, PreflightRow, PreflightTab } from './types'

const time = (iso: string) => new Date(iso).toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit' })
const COLS: Column<PreflightRow, PreflightCol>[] = [
  { id: 'at', label: 'Перевірено', m: 'm-r2', width: 112, cell: (r) => <Two a={formatDate(r.checkedAt)} b={time(r.checkedAt)} /> },
  { id: 'order', label: 'Замовлення', m: 'm-l1', width: 160, cell: (r) => <Two a={<span className="mono">{r.order}</span>} b={r.client} /> },
  { id: 'item', label: 'Виріб · файл', m: 'm-l2', cell: (r) => <Two a={`${r.item} · ${formatInt(r.qty)} ${r.unit}`} b={<span title={r.file}>{r.file}</span>} /> },
  { id: 'profile', label: 'Профіль', width: 144, cell: (r) => <span className="block truncate">{r.profile}</span> },
  {
    id: 'issues',
    label: 'Зауваження',
    width: 256,
    cell: (r) => (r.issues[0] ? <Two a={`${r.issues[0].name}: ${r.issues[0].actual}`} b={`потрібно ${r.issues[0].expected}${r.issues.length > 1 ? ` · ще ${r.issues.length - 1}` : ''}`} /> : <span className="text-muted-foreground">—</span>),
  },
  { id: 'state', label: 'Результат', m: 'm-r1', width: 148, cell: (r) => <PreflightBadge r={r} /> },
]
const EMPTY: Record<PreflightTab, string> = { errors: 'Помилок немає', warnings: 'Попереджень немає', all: 'Макетів ще немає' }

/** «Префлайт» (/production/preflight, Pre-List, -All, -Filters, Pre-Profiles) */
export function PreflightListPage() {
  const { tab, setTab } = usePreflightStore()
  const counts = usePreflightList('errors', usePreflightStore.getInitialState().filters).data?.pages[0].counts
  const tabs = (
    <Tabs
      label="Префлайт"
      value={tab}
      onChange={setTab}
      items={[
        { id: 'errors', label: 'Помилки', count: counts?.errors },
        { id: 'warnings', label: 'Попередження', count: counts?.warnings },
        { id: 'all', label: 'Усі' },
        { id: 'profiles', label: 'Профілі' },
      ]}
    />
  )
  return tab === 'profiles' ? <Profiles tabs={tabs} /> : <Checks tab={tab} tabs={tabs} />
}

function Checks({ tab, tabs }: { tab: PreflightTab; tabs: React.ReactNode }) {
  const navigate = useNavigate()
  const store = usePreflightStore()
  const { filters: f, hidden } = store
  const { check } = usePrepressWrites()
  const q = usePreflightList(tab, f)
  const rows = useMemo(() => q.data?.pages.flatMap((p) => p.items) ?? [], [q.data])
  const first = q.data?.pages[0]
  const total = first?.total ?? 0
  const { row, select } = useOne(rows, tab)
  const [panel, setPanel] = useState(false)
  const [action, setAction] = useState<'approve' | 'replace' | null>(null)
  const [busy, setBusy] = useState(false)
  const active = [f.q, f.from || f.to, f.profiles, f.results].filter(Boolean).length
  const open = (r: PreflightRow) => void navigate(`/preflight/${encodeURIComponent(r.id)}`)
  const again = async () => {
    setBusy(true)
    await attempt('Макет не перевірено')(check(row!.id), checkedToast)
    setBusy(false)
  }
  return (
    <>
      <div className="flex min-h-9 flex-none flex-wrap items-center gap-2">
        {tabs}
        <div className="ml-auto flex items-center gap-1" role="group" aria-label="Дії з макетом">
          <Button variant="ghost" size="icon" aria-label="Відкрити звіт" title="Відкрити звіт" disabled={!row} onClick={() => open(row!)}>
            <ExternalLink />
          </Button>
          <Button variant="ghost" size="icon" aria-label="Замінити макет" title="Замінити макет" disabled={!row?.open} onClick={() => setAction('replace')}>
            <Upload />
          </Button>
          <Button variant="ghost" size="icon" aria-label="Погодити попри помилку" title="Погодити попри помилку" disabled={!row?.open || row.state !== 'error'} onClick={() => setAction('approve')}>
            <CircleCheckBig />
          </Button>
          <Button variant="ghost" size="icon" aria-label="Перевірити ще раз" title="Перевірити ще раз" disabled={!row?.open || busy} onClick={() => void again()}>
            <RefreshCw className={busy ? 'animate-spin' : undefined} />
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
          icon: active ? <SearchX /> : <FileCheck2 />,
          title: q.isError ? 'Не вдалося завантажити макети' : active ? 'Нічого не знайдено' : EMPTY[tab],
          action: active > 0 && (
            <Button variant="outline" onClick={store.reset}>
              <RefreshCw />
              Скинути фільтри
            </Button>
          ),
        }}
      >
        <JournalFooter total={total} forms={['макет', 'макети', 'макетів']} loading={!q.data} hasMore={Boolean(q.hasNextPage)} fetchingMore={q.isFetchingNextPage} onMore={() => void q.fetchNextPage()} />
      </JournalTable>

      <RailStack tabs={[{ label: 'Фільтри й налаштування', badge: active || undefined, onClick: () => setPanel(true) }]} />
      <FilterPanel context="Префлайт" open={panel} onOpenChange={setPanel} defaultSection="profile" onReset={store.reset} showLabel={`Показати ${formatInt(total)}`}>
        <Period from={f.from} to={f.to} onChange={store.setFilters} />
        <FilterSection value="search" title="Пошук" summary={f.q || 'Номер, клієнт, файл'} changed={Boolean(f.q)}>
          <Field label="Номер, клієнт, файл">
            <Input value={f.q} aria-label="Номер, клієнт, файл" onChange={(e) => store.setFilters({ q: e.target.value })} />
          </Field>
        </FilterSection>
        <FilterSection value="profile" title="Профіль" summary={f.profiles ? f.profiles.join(', ') || 'Нічого' : 'Усі'} changed={f.profiles !== null}>
          <CheckList value={f.profiles} onChange={(profiles) => store.setFilters({ profiles })} options={(first?.profiles ?? []).map((p) => ({ id: p.name, label: p.name, count: p.count }))} />
        </FilterSection>
        <FilterSection value="result" title="Результат" summary={f.results ? f.results.map((s) => PREFLIGHT_LABEL[s]).join(', ') || 'Нічого' : 'Будь-який'} changed={f.results !== null}>
          <CheckList value={f.results} onChange={(results) => store.setFilters({ results })} options={PREFLIGHT_STATES.map((id) => ({ id, label: PREFLIGHT_LABEL[id] }))} />
        </FilterSection>
        <Columns cols={COLS} hidden={hidden} onToggle={store.toggleCol} />
      </FilterPanel>

      {action === 'approve' && row && <ApproveDialog r={row} onClose={() => setAction(null)} />}
      {action === 'replace' && row && <ReplaceDialog r={row} onClose={() => setAction(null)} />}
    </>
  )
}

type ProfileCol = 'name' | 'bleed' | 'safe' | 'tolerance' | 'dpi' | 'tac' | 'colors' | 'formats' | 'rules'
type ProfileRow = PreflightProfile & { id: string }
const PROFILE_COLS: Column<ProfileRow, ProfileCol>[] = [
  { id: 'name', label: 'Профіль', m: 'm-l1', cell: (p) => <span className="block truncate font-medium">{p.name}</span> },
  { id: 'bleed', label: 'Виліт', m: 'm-l2 m-lab', width: 80, right: true, cell: (p) => `${p.tech.bleedMm} мм` },
  { id: 'safe', label: 'До краю', width: 92, right: true, cell: (p) => `${p.tech.safeMm} мм` },
  { id: 'tolerance', label: 'Допуск', width: 92, right: true, cell: (p) => `± ${p.tech.sizeToleranceMm} мм` },
  { id: 'dpi', label: 'Якість', m: 'm-r1', width: 100, right: true, cell: (p) => `${p.tech.minDpi} dpi` },
  { id: 'tac', label: 'Фарба', m: 'm-r2 m-lab', width: 88, right: true, cell: (p) => `${p.tech.tacMax} %` },
  { id: 'colors', label: 'Кольори', width: 176, cell: (p) => <span className="block truncate">{p.tech.colorModels.map((c) => COLOR_LABEL[c]).join(', ')}</span> },
  { id: 'formats', label: 'Формати', width: 176, cell: (p) => <span className="block truncate">{p.tech.formats.map((x) => FORMAT_LABEL[x]).join(', ')}</span> },
  { id: 'rules', label: 'За опцією', width: 104, right: true, cell: (p) => p.tech.rules.length || <span className="text-muted-foreground">—</span> },
]

/** a profile is «Тех. вимоги» of the product, only the base one is edited here */
function Profiles({ tabs }: { tabs: React.ReactNode }) {
  const navigate = useNavigate()
  const admin = useCurrentUser().role.role === 'admin'
  const q = useProfiles(true)
  const rows = useMemo(() => (q.data ?? []).map((p) => ({ ...p, id: p.productId ?? 'base' })), [q.data])
  const { row, select } = useOne(rows, 'profiles')
  const [editing, setEditing] = useState(false)
  const base = rows.find((r) => r.productId === null)
  const edit = (r: ProfileRow) => {
    if (!admin) return toast('Профілі змінює адміністратор')
    if (r.productId === null) setEditing(true)
    else void navigate(`/catalog/constructor/${r.productId}?tab=tech`)
  }
  return (
    <>
      <div className="flex min-h-9 flex-none items-center gap-2">
        {tabs}
        {admin && (
          <Button variant="ghost" size="icon" className="ml-auto" aria-label="Редагувати" title="Редагувати" disabled={!row} onClick={() => edit(row!)}>
            <Pencil />
          </Button>
        )}
      </div>
      <JournalTable cols={PROFILE_COLS} rows={rows} selected={row?.id ?? null} onSelect={select} onOpen={edit} loading={!q.data && !q.isError} more={{ can: false, run: () => undefined }} empty={{ icon: <FileCheck2 />, title: 'Не вдалося завантажити профілі' }}>
        <JournalFooter total={rows.length} forms={['профіль', 'профілі', 'профілів']} loading={!q.data} hasMore={false} fetchingMore={false} onMore={() => undefined} />
      </JournalTable>
      {editing && base && <BaseProfileDialog tech={base.tech} onClose={() => setEditing(false)} />}
    </>
  )
}
