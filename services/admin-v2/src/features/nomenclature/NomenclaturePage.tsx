import { Copy, Folder, History, ListChecks, Plus, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'

import { PhonePane } from '@/components/shared/PhonePane'
import { RailStack } from '@/components/shared/RightRail'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useSelection } from '@/features/orders/useSelection'
import { notImplemented } from '@/lib/notImplemented'
import { cn } from '@/lib/utils'

import { useNomAccess } from './access'
import { useCreateNode, useDuplicateItem, useItems, useTree } from './api'
import { BulkAssignDialog } from './BulkAssignDialog'
import { activeFilterCount, type NomTab, useNomPrefs, useNomStore } from './filters'
import { FiltersSidebar } from './FiltersSidebar'
import { footerText, nInt } from './format'
import { GroupPanel, type PanelTarget } from './GroupPanel'
import { ItemsTable } from './ItemsTable'
import { TreeCard } from './TreeCard'

const TABS: { key: NomTab; label: string }[] = [
  { key: 'all', label: 'Усі' },
  { key: 'in_stock', label: 'В наявності' },
  { key: 'none', label: 'Немає' },
  { key: 'under_order', label: 'Під замовлення' },
]

const ADMIN_ONLY = 'Лише для адміністратора'

const isTyping = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))

/** /catalog/nomenclature — Nom-List: action row, then the table card + the tree card «Папки й групи». */
export function NomenclaturePage() {
  const navigate = useNavigate()
  const { filters, tab, selection, setTab, select, resetFilters } = useNomStore()
  const prefs = useNomPrefs()
  const { canEdit } = useNomAccess()
  const tree = useTree()
  const q = useItems(filters, selection, tab)
  const createNode = useCreateNode()
  const duplicate = useDuplicateItem()

  const [panelOpen, setPanelOpen] = useState(false)
  const [target, setTarget] = useState<PanelTarget>(null)
  const [bulkOpen, setBulkOpen] = useState(false)
  const [renaming, setRenaming] = useState<string | null>(null)

  const nodes = useMemo(() => tree.data ?? [], [tree.data])
  const selNode = selection ? nodes.find((n) => n.id === selection.id) : undefined
  // the selected group was deleted / unknown → whole nomenclature
  useEffect(() => {
    if (tree.data && selection && !selNode) select(null)
  }, [tree.data, selection, selNode, select])

  const rows = useMemo(() => q.data?.pages.flatMap((p) => p.items) ?? [], [q.data])
  const first = q.data?.pages[0]
  const ids = useMemo(() => rows.map((r) => String(r.id)), [rows])
  const sel = useSelection(ids, `${selection?.id ?? 'all'}:${tab}`)
  const selectedRows = rows.filter((r) => sel.selected.includes(String(r.id)))
  const n = selectedRows.length
  const one = n === 1 ? selectedRows[0] : null

  const columns = prefs.columns.filter((c) => c.visible).map((c) => c.id)
  const nFilters = activeFilterCount(filters)
  const state = q.isError && !q.data ? 'error' : !q.data ? 'loading' : first!.total === 0 ? 'empty' : 'ready'
  const footer = first ? footerText(first.total, selNode ? { kind: selNode.kind, name: selNode.name } : { kind: 'all' }) : ''

  const openItem = (id: number) => navigate(`/catalog/nomenclature/${id}`)
  const folderForNew = selNode?.kind === 'group' ? selNode.parentId : selNode?.kind === 'folder' ? selNode.id : (nodes.find((x) => x.kind === 'folder')?.id ?? null)

  const newFolder = (parentId: string | null) =>
    createNode.mutate(
      { kind: 'folder', name: 'Нова папка', parentId },
      {
        onSuccess: (node) => {
          if (parentId) prefs.toggleFolder(parentId, true)
          setRenaming(node.id)
        },
        onError: (e) => toast.error('Не вдалося створити папку', { description: e.message }),
      },
    )

  // a new base has no groups yet, and a position lives only in a group
  const needs = !tree.data || nodes.some((x) => x.kind === 'group') ? null : folderForNew ? 'group' : 'folder'

  // ---- keyboard: Esc — clear; ↑/↓; Enter — open; ⌘A
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target) || document.querySelector('[role="dialog"], [role="menu"]')) return
      const mod = e.metaKey || e.ctrlKey
      if (e.key === 'Escape') sel.clear()
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        const id = sel.step(e.key === 'ArrowDown' ? 1 : -1)
        if (id) document.querySelector(`tr[data-id="${id}"]`)?.scrollIntoView({ block: 'nearest' })
      } else if (e.key === 'Enter' && one) {
        e.preventDefault()
        openItem(one.id)
      } else if (mod && e.key.toLowerCase() === 'a') {
        e.preventDefault()
        sel.selectAll()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  return (
    <>
      {/* ---- action row ---- */}
      <div className="flex min-h-9 flex-wrap items-center gap-2">
        {canEdit && (
          <>
            <Button size="main" disabled={!nodes.some((x) => x.kind === 'group')} onClick={() => navigate(`/catalog/nomenclature/new${selNode?.kind === 'group' ? `?groupId=${selNode.id}` : ''}`)}>
              <Plus />
              Нова позиція
            </Button>
            <Button variant="outline" disabled={!folderForNew} onClick={() => folderForNew && setTarget({ kind: 'new-group', folderId: folderForNew })}>
              <Folder />
              Група
            </Button>
          </>
        )}
        <div role="tablist" aria-label="Залишок" className="ml-1 inline-flex h-9 items-center gap-0.5 rounded-lg bg-muted p-[3px]">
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
                  {count === undefined ? '…' : nInt(count)}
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
        <div className="ml-auto flex items-center gap-1" role="group" aria-label="Дії з позиціями">
          <IconButton label="Масове призначення" hint={canEdit ? 'Виберіть позиції' : ADMIN_ONLY} icon={ListChecks} disabled={n === 0 || !canEdit} onClick={() => setBulkOpen(true)} />
          <IconButton
            label="Дублювати"
            hint={canEdit ? 'Виберіть одну позицію' : ADMIN_ONLY}
            icon={Copy}
            disabled={!one || !canEdit}
            onClick={() =>
              one &&
              duplicate.mutate(one.id, {
                onSuccess: (copy) => {
                  toast.success(`Створено копію «${one.name}»`)
                  navigate(`/catalog/nomenclature/${copy.id}`)
                },
                onError: (e) => toast.error('Не вдалося дублювати', { description: e.message }),
              })
            }
          />
          <IconButton label="Хронологія змін" hint="Виберіть одну позицію" icon={History} disabled={!one} onClick={() => one && notImplemented(`Хронологія змін «${one.name}»`)} />
        </div>
      </div>

      {/* ---- table card + tree card ---- */}
      <div className="flex min-h-0 flex-1 gap-[14px]">
        <ItemsTable
          rows={rows}
          columns={columns}
          state={state}
          footer={footer}
          hasMore={Boolean(q.hasNextPage)}
          fetchingMore={q.isFetchingNextPage}
          onMore={() => void q.fetchNextPage()}
          selected={sel.selected}
          onRowClick={(r, e) => sel.click(String(r.id), e)}
          onRowOpen={(r) => openItem(r.id)}
          onResetFilters={resetFilters}
          hasFilters={nFilters > 0 || tab !== 'all'}
          emptyText={needs === 'folder' ? 'Спочатку створіть папку, а в ній групу' : needs === 'group' ? 'Створіть групу, щоб додати позиції' : selNode?.kind === 'group' ? 'У групі ще немає позицій' : 'Позицій ще немає'}
          emptyAction={
            canEdit && needs ? (
              <Button variant="outline" disabled={createNode.isPending} onClick={() => (folderForNew ? setTarget({ kind: 'new-group', folderId: folderForNew }) : newFolder(null))}>
                <Folder />
                {needs === 'folder' ? 'Нова папка' : 'Нова група'}
              </Button>
            ) : undefined
          }
        />
        <PhonePane label="Папки й групи" pick={selection ? `${selection.kind}:${selection.id}` : null}>
          <TreeCard
            nodes={nodes}
            selection={selection}
            expanded={prefs.expanded}
            canEdit={canEdit}
            onToggle={prefs.toggleFolder}
            onSelectGroup={(id) => select({ kind: 'group', id })}
            onSettings={(node) => setTarget(node.kind === 'folder' ? { kind: 'folder', id: node.id } : { kind: 'group', id: node.id })}
            onNewGroup={(folderId) => setTarget({ kind: 'new-group', folderId })}
            onNewFolder={newFolder}
            renaming={renaming}
            onRenaming={setRenaming}
          />
        </PhonePane>
      </div>

      <RailStack tabs={[{ label: 'Фільтри й налаштування', badge: nFilters || undefined, onClick: () => setPanelOpen(true) }]} />
      <FiltersSidebar open={panelOpen} onOpenChange={setPanelOpen} total={first?.total} />
      <GroupPanel
        target={target}
        onClose={() => setTarget(null)}
        onCreated={(id) => {
          select({ kind: 'group', id })
          setTarget({ kind: 'group', id })
        }}
      />
      <BulkAssignDialog open={bulkOpen} onOpenChange={setBulkOpen} rows={selectedRows} groupName={selNode?.kind === 'group' ? selNode.name : null} />
    </>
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
