import { DndContext, DragOverlay, PointerSensor, useSensor, useSensors } from '@dnd-kit/core'
import { Copy, ExternalLink, FilePlus2, History, Plus, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'

import { PhonePane } from '@/components/shared/PhonePane'
import { RailStack } from '@/components/shared/RightRail'
import { Button } from '@/components/ui/button'
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuLabel, ContextMenuSeparator, ContextMenuTrigger } from '@/components/ui/context-menu'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useSelection } from '@/features/orders/useSelection'
import { useBranchScope } from '@/features/branches/scope'
import { ApiError } from '@/lib/api'
import { formatInt, plural } from '@/lib/format'
import { cn } from '@/lib/utils'

import { useEquipmentAccess } from './access'
import { useDuplicateEquipment, useEquipmentList, useFolders, useMoveToFolder } from './api'
import { DuplicateDialog } from './DuplicateDialog'
import { EquipFiltersSidebar } from './EquipFiltersSidebar'
import { EquipPicture } from './EquipIcon'
import { EquipmentTable } from './EquipmentTable'
import { type BasisPrims, BasisItems, EventDialog, type EventKind } from './EventDialogs'
import { ALL_DROP, equipFilterCount, type EquipTab, useEquipStore } from './filters'
import { FoldersCard } from './FoldersCard'
import { HistorySheet } from './HistorySheet'
import type { EquipmentRow } from './types'

const TABS: { key: EquipTab; label: string }[] = [
  { key: 'all', label: 'Усі' },
  { key: 'working', label: 'Працює' },
  { key: 'repair', label: 'Ремонт' },
]

const DROPDOWN: BasisPrims = { Item: DropdownMenuItem as BasisPrims['Item'], Label: DropdownMenuLabel }
const CONTEXT: BasisPrims = { Item: ContextMenuItem as BasisPrims['Item'], Label: ContextMenuLabel }

const isTyping = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))

/** /workshop/equipment — Equip-List / Equip-Basis: table + «Папки», tabs by state, events «на підставі». */
export function EquipmentPage() {
  const navigate = useNavigate()
  const access = useEquipmentAccess()
  const { folderId, tab, sort, filters, setFolder, setTab, setSort, resetFilters } = useEquipStore()
  const q = useEquipmentList(filters, folderId, tab, sort)
  const folders = useFolders()
  const move = useMoveToFolder()
  const duplicate = useDuplicateEquipment()

  const rows = useMemo(() => q.data?.pages.flatMap((p) => p.items) ?? [], [q.data])
  const first = q.data?.pages[0]
  const ids = useMemo(() => rows.map((r) => r.id), [rows])
  const sel = useSelection(ids, `${folderId ?? 'all'}:${tab}`)
  const selectedRows = rows.filter((r) => sel.selected.includes(r.id))
  const one = selectedRows.length === 1 ? selectedRows[0] : null
  const n = selectedRows.length

  // a deleted folder → «Усе обладнання»
  useEffect(() => {
    if (folders.data && folderId && !folders.data.some((f) => f.id === folderId)) setFolder(null)
  }, [folders.data, folderId, setFolder])

  const [panelOpen, setPanelOpen] = useState(false)
  const [basisOpen, setBasisOpen] = useState(false)
  const [event, setEvent] = useState<{ kind: EventKind; machine: EquipmentRow } | null>(null)
  const [history, setHistory] = useState<EquipmentRow | null>(null)
  const [dragId, setDragId] = useState<string | null>(null)

  const open = (r: EquipmentRow) => navigate(`/workshop/equipment/${r.id}`)
  const { multi } = useBranchScope()
  const [copying, setCopying] = useState<EquipmentRow | null>(null)
  const dup = (r: EquipmentRow) => (multi ? setCopying(r) : copy(r))
  const copy = (r: EquipmentRow, branchId?: string) =>
    duplicate.mutate({ id: r.id, branchId }, {
      onSuccess: (c) => {
        toast.success(`Створено копію «${r.name}»`)
        navigate(`/workshop/equipment/${c.id}`)
      },
      onError: (e) => toast.error('Не вдалося дублювати', { description: e instanceof ApiError ? e.detail : undefined }),
    })

  // ---- keyboard: F9 «на підставі», Enter — card, ↑/↓, Esc, ⌘A
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target) || document.querySelector('[role="dialog"], [role="menu"]')) return
      const mod = e.metaKey || e.ctrlKey
      if (e.key === 'F9') {
        e.preventDefault()
        if (one) setBasisOpen(true)
      } else if (e.key === 'Escape') sel.clear()
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        const id = sel.step(e.key === 'ArrowDown' ? 1 : -1)
        if (id) document.querySelector(`tr[data-id="${id}"]`)?.scrollIntoView({ block: 'nearest' })
      } else if (e.key === 'Enter' && one) {
        e.preventDefault()
        open(one)
      } else if (mod && e.key.toLowerCase() === 'a') {
        e.preventDefault()
        sel.selectAll()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  // ---- drag a row (or the whole selection) onto a folder
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }))
  const dragIds = dragId ? (sel.selected.includes(dragId) ? sel.selected : [dragId]) : []
  const dragRow = rows.find((r) => r.id === dragId)

  const nFilters = equipFilterCount(filters)
  const state = q.isError && !q.data ? 'error' : !q.data ? 'loading' : first!.total === 0 ? 'empty' : 'ready'

  return (
    <DndContext
      sensors={sensors}
      onDragStart={(e) => access.canEdit && setDragId(String(e.active.id).replace('row:', ''))}
      onDragCancel={() => setDragId(null)}
      onDragEnd={(e) => {
        const ids = dragIds
        setDragId(null)
        const over = e.over ? String(e.over.id) : null
        if (!access.canEdit || !over || !ids.length) return
        const target = over === ALL_DROP ? null : over.replace('folder:', '')
        const name = target ? (folders.data?.find((f) => f.id === target)?.name ?? '') : 'Усе обладнання'
        move.mutate(
          { ids, folderId: target },
          {
            onSuccess: () =>
              toast.success(
                target
                  ? `${ids.length === 1 ? `«${rows.find((r) => r.id === ids[0])?.name}»` : `${ids.length} ${plural(ids.length, ['машину', 'машини', 'машин'])}`} переміщено в «${name}»`
                  : `${ids.length === 1 ? `«${rows.find((r) => r.id === ids[0])?.name}»` : `${ids.length} ${plural(ids.length, ['машина', 'машини', 'машин'])}`} без папки`,
              ),
            onError: (err) => toast.error('Не вдалося перемістити', { description: err instanceof ApiError ? err.detail : undefined }),
          },
        )
      }}
    >
      {/* ---- action row ---- */}
      <div className="flex min-h-9 flex-wrap items-center gap-2">
        {access.canEdit && (
          <Button size="main" onClick={() => navigate(`/workshop/equipment/new${folderId ? `?folderId=${folderId}` : ''}`)}>
            <Plus />
            Нове обладнання
          </Button>
        )}
        <div role="tablist" aria-label="Стан" className="ml-1 inline-flex h-9 items-center gap-0.5 rounded-lg bg-muted p-[3px]">
          {TABS.map((t) => {
            const on = tab === t.key
            const count = first?.counts[t.key]
            return (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={on}
                onClick={() => setTab(t.key)}
                className={cn(
                  'inline-flex h-[30px] cursor-pointer items-center gap-[7px] rounded-md border-none px-3 text-[13px] font-medium whitespace-nowrap',
                  on ? 'bg-background text-foreground shadow-xs' : 'bg-transparent text-muted-foreground hover:text-foreground',
                )}
              >
                {t.label}
                <span className="num inline-flex h-[18px] min-w-5 items-center justify-center rounded-full bg-foreground/8 px-1.5 text-[11px] leading-none text-muted-foreground">
                  {count === undefined ? '…' : formatInt(count)}
                </span>
              </button>
            )
          })}
        </div>
        {n >= 2 && (
          <span className="flex items-center gap-1">
            <span className="text-[13px]">Вибрано {n}</span>
            <Button variant="ghost" size="icon-sm" aria-label="Зняти виділення" onClick={sel.clear}>
              <X />
            </Button>
          </span>
        )}
        <div className="ml-auto flex items-center gap-1" role="group" aria-label="Дії з обладнанням">
          <DropdownMenu open={basisOpen} onOpenChange={setBasisOpen}>
            <Tooltip>
              <TooltipTrigger asChild>
                <span>
                  <DropdownMenuTrigger asChild disabled={!one}>
                    <Button variant={basisOpen ? 'secondary' : 'ghost'} size="icon" aria-label="Створити на підставі · F9" disabled={!one} className={cn(!one && 'pointer-events-none')}>
                      <FilePlus2 />
                    </Button>
                  </DropdownMenuTrigger>
                </span>
              </TooltipTrigger>
              <TooltipContent>{one ? 'Створити на підставі · F9' : 'Виберіть одну машину'}</TooltipContent>
            </Tooltip>
            <DropdownMenuContent align="end" className="w-[300px]">
              {one && <BasisItems P={DROPDOWN} name={one.name} status={one.status} onPick={(kind) => setEvent({ kind, machine: one })} />}
            </DropdownMenuContent>
          </DropdownMenu>
          <IconButton label="Дублювати" hint={access.canEdit ? 'Виберіть одну машину' : 'Лише для адміністратора'} icon={Copy} disabled={!one || !access.canEdit} onClick={() => one && dup(one)} />
          <IconButton label="Хронологія змін" hint="Виберіть одну машину" icon={History} disabled={!one} onClick={() => one && setHistory(one)} />
        </div>
      </div>

      {/* ---- table + folders ---- */}
      <div className="flex min-h-0 flex-1 gap-[14px]">
        <ContextMenu>
          <ContextMenuTrigger asChild>
            <div
              className="flex min-h-0 min-w-0 flex-1 flex-col"
              onContextMenu={(e) => {
                if (!(e.target as HTMLElement).closest('tr[data-id]')) e.preventDefault()
              }}
            >
              <EquipmentTable
                rows={rows}
                total={first?.total ?? 0}
                state={state}
                hasFilters={nFilters > 0 || tab !== 'all'}
                hasMore={Boolean(q.hasNextPage)}
                fetchingMore={q.isFetchingNextPage}
                onMore={() => void q.fetchNextPage()}
                onRetry={() => void q.refetch()}
                onResetFilters={() => {
                  resetFilters()
                  setTab('all')
                }}
                sort={sort}
                onSort={setSort}
                selected={sel.selected}
                dragging={dragIds}
                canDrag={access.canEdit}
                onRowClick={(r, e) => sel.click(r.id, e)}
                onRowOpen={open}
                onRowContext={(r) => !sel.selected.includes(r.id) && sel.selectOnly(r.id)}
              />
            </div>
          </ContextMenuTrigger>
          <ContextMenuContent className="w-[300px]">
            {one && (
              <>
                <ContextMenuItem onSelect={() => open(one)}>
                  <ExternalLink />
                  Відкрити картку
                </ContextMenuItem>
                <ContextMenuSeparator />
                <BasisItems P={CONTEXT} name={one.name} status={one.status} onPick={(kind) => setEvent({ kind, machine: one })} />
                <ContextMenuSeparator />
                <ContextMenuItem disabled={!access.canEdit} onSelect={() => dup(one)}>
                  <Copy />
                  Дублювати
                </ContextMenuItem>
                <ContextMenuItem onSelect={() => setHistory(one)}>
                  <History />
                  Хронологія змін
                </ContextMenuItem>
              </>
            )}
            {n > 1 && <ContextMenuLabel className="text-xs font-normal text-muted-foreground">Вибрано {n} — перетягніть рядки на папку</ContextMenuLabel>}
          </ContextMenuContent>
        </ContextMenu>
        <PhonePane label="Папки" pick={folderId}>
          <FoldersCard folders={folders.data ?? []} total={undefined} selected={folderId} onSelect={setFolder} canEdit={access.canEdit} />
        </PhonePane>
      </div>

      <DragOverlay dropAnimation={null}>
        {dragRow && (
          <div className="flex h-[34px] w-[220px] cursor-grabbing items-center gap-2.5 rounded-md border bg-card px-2.5 text-[13px] font-medium shadow-md">
            <EquipPicture imageUrl={dragRow.imageUrl} icon={dragRow.icon} className="size-6" iconClassName="size-3.5" />
            <span className="min-w-0 flex-1 truncate">{dragRow.name}</span>
            {dragIds.length > 1 && <span className="num text-xs text-muted-foreground">+{dragIds.length - 1}</span>}
          </div>
        )}
      </DragOverlay>

      <RailStack tabs={[{ label: 'Фільтри й налаштування', badge: nFilters || undefined, onClick: () => setPanelOpen(true) }]} />
      <EquipFiltersSidebar open={panelOpen} onOpenChange={setPanelOpen} total={first?.total} counts={first?.counts} />
      <DuplicateDialog machine={copying} onClose={() => setCopying(null)} onPick={(id) => copying && copy(copying, id)} />
      <EventDialog kind={event?.kind ?? null} machine={event?.machine ?? null} onClose={() => setEvent(null)} />
      <HistorySheet machine={history} onClose={() => setHistory(null)} showCost={access.canSeeFinance} />
    </DndContext>
  )
}

function IconButton({ label, hint, icon: Icon, disabled, onClick }: { label: string; hint: string; icon: typeof Plus; disabled: boolean; onClick: () => void }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span>
          <Button variant="ghost" size="icon" aria-label={label} disabled={disabled} onClick={onClick} className={cn(disabled && 'pointer-events-none')}>
            <Icon />
          </Button>
        </span>
      </TooltipTrigger>
      <TooltipContent>{disabled ? hint : label}</TooltipContent>
    </Tooltip>
  )
}
