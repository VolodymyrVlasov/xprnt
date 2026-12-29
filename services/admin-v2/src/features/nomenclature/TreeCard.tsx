import { DndContext, DragOverlay, PointerSensor, useDraggable, useDroppable, useSensor, useSensors, type DragMoveEvent, type Modifier } from '@dnd-kit/core'
import { Check, ChevronDown, ChevronRight, Folder, FolderInput, FolderPlus, MoreHorizontal, Pencil, Plus, SlidersHorizontal } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from '@/components/ui/context-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'

import { usePatchNode } from './api'
import type { TreeSelection } from './filters'
import { nInt } from './format'
import type { NomNode } from './types'

interface Row {
  node: NomNode
  level: number
  hasChildren: boolean
}

type DropMode = 'into' | 'before' | 'after'
interface DropTarget {
  id: string
  mode: DropMode
  valid: boolean
  parentId: string | null
  order: number
}

const ROW_H = 34

export interface TreeCardProps {
  nodes: NomNode[]
  selection: TreeSelection | null
  expanded: string[]
  canEdit: boolean
  onToggle: (id: string, open?: boolean) => void
  onSelectGroup: (id: string) => void
  onSettings: (n: NomNode) => void
  onNewGroup: (folderId: string) => void
  onNewFolder: (parentId: string | null) => void
  renaming: string | null
  onRenaming: (id: string | null) => void
}

const byOrder = (a: NomNode, b: NomNode) => a.order - b.order

/** «Папки й групи» (Nom-List, Nom-Tree-Menu, Nom-Tree-Menu-Folder, Nom-Tree-Drag). */
export function TreeCard(p: TreeCardProps) {
  const patch = usePatchNode()
  const children = useMemo(() => {
    const m = new Map<string | null, NomNode[]>()
    for (const n of p.nodes) m.set(n.parentId, [...(m.get(n.parentId) ?? []), n])
    for (const list of m.values()) list.sort(byOrder)
    return m
  }, [p.nodes])
  const byId = useMemo(() => new Map(p.nodes.map((n) => [n.id, n])), [p.nodes])

  const rows = useMemo(() => {
    const out: Row[] = []
    const walk = (parent: string | null, level: number) => {
      for (const n of children.get(parent) ?? []) {
        const kids = children.get(n.id) ?? []
        out.push({ node: n, level, hasChildren: kids.length > 0 })
        if (n.kind === 'folder' && p.expanded.includes(n.id)) walk(n.id, level + 1)
      }
    }
    walk(null, 0)
    return out
  }, [children, p.expanded])

  const isInside = (id: string, ancestor: string) => {
    for (let n = byId.get(id); n; n = n.parentId ? byId.get(n.parentId) : undefined) if (n.id === ancestor) return true
    return false
  }

  // ---------------------------------------------------------------- moving (menu + drag) with undo
  const move = (node: NomNode, parentId: string | null, order?: number) => {
    const before = { parentId: node.parentId, order: node.order }
    const target = parentId ? byId.get(parentId) : null
    patch.mutate(
      { id: node.id, parentId, order },
      {
        onError: (e) => toast.error('Не вдалося перемістити', { description: e.message }),
      },
    )
    if (target && before.parentId !== parentId) p.onToggle(target.id, true)
    if (before.parentId === parentId) return
    toast.success(`${node.kind === 'group' ? 'Групу' : 'Папку'} «${node.name}» переміщено в «${target?.name ?? 'корінь'}»`, {
      duration: 5000,
      action: { label: 'Скасувати', onClick: () => patch.mutate({ id: node.id, parentId: before.parentId, order: before.order }) },
    })
  }

  // ---------------------------------------------------------------- drag & drop
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }))
  const [activeId, setActiveId] = useState<string | null>(null)
  const [drop, setDrop] = useState<DropTarget | null>(null)
  const expandTimer = useRef<number | null>(null)
  const expandFor = useRef<string | null>(null)

  const clearExpand = () => {
    if (expandTimer.current) window.clearTimeout(expandTimer.current)
    expandTimer.current = null
    expandFor.current = null
  }

  const targetFor = (active: NomNode, over: NomNode, mode: DropMode): DropTarget => {
    if (mode === 'into') {
      const valid = over.kind === 'folder' && over.id !== active.id && !(active.kind === 'folder' && isInside(over.id, active.id))
      return { id: over.id, mode, valid, parentId: over.id, order: (children.get(over.id) ?? []).filter((n) => n.id !== active.id).length }
    }
    const parentId = over.parentId
    const siblings = (children.get(parentId) ?? []).filter((n) => n.id !== active.id)
    const idx = siblings.findIndex((n) => n.id === over.id)
    const valid =
      over.id !== active.id &&
      !(active.kind === 'group' && parentId === null) &&
      !(active.kind === 'folder' && parentId !== null && (parentId === active.id || isInside(parentId, active.id)))
    return { id: over.id, mode, valid, parentId, order: idx < 0 ? siblings.length : idx + (mode === 'after' ? 1 : 0) }
  }

  const onDragMove = (e: DragMoveEvent) => {
    const active = byId.get(String(e.active.id))
    const overNode = e.over ? byId.get(String(e.over.id)) : undefined
    if (!active || !overNode || !e.over) {
      setDrop(null)
      clearExpand()
      return
    }
    const startY = (e.activatorEvent as PointerEvent).clientY
    const y = startY + e.delta.y
    const r = e.over.rect
    const rel = (y - r.top) / r.height
    const mode: DropMode = overNode.kind === 'folder' ? (rel < 0.25 ? 'before' : rel > 0.75 ? 'after' : 'into') : rel < 0.5 ? 'before' : 'after'
    const t = targetFor(active, overNode, mode)
    setDrop((d) => (d && d.id === t.id && d.mode === t.mode && d.valid === t.valid ? d : t))
    // a collapsed folder opens after 600 ms of hovering
    if (t.mode === 'into' && t.valid && !p.expanded.includes(overNode.id)) {
      if (expandFor.current !== overNode.id) {
        clearExpand()
        expandFor.current = overNode.id
        expandTimer.current = window.setTimeout(() => p.onToggle(overNode.id, true), 600)
      }
    } else clearExpand()
  }

  const endDrag = () => {
    setActiveId(null)
    setDrop(null)
    clearExpand()
  }

  useEffect(() => {
    document.body.style.cursor = activeId ? (drop && !drop.valid ? 'not-allowed' : 'grabbing') : ''
    return () => {
      document.body.style.cursor = ''
    }
  }, [activeId, drop])

  const active = activeId ? byId.get(activeId) : null

  // ---------------------------------------------------------------- render
  const folderRows = (exclude?: NomNode) => {
    const out: { node: NomNode; level: number }[] = []
    const walk = (parent: string | null, level: number) => {
      for (const n of children.get(parent) ?? []) {
        if (n.kind !== 'folder') continue
        if (exclude && (n.id === exclude.id || isInside(n.id, exclude.id))) continue
        out.push({ node: n, level })
        walk(n.id, level + 1)
      }
    }
    walk(null, 0)
    return out
  }

  return (
    <section className="flex w-[236px] min-h-0 flex-none flex-col overflow-hidden rounded-lg border bg-card" aria-label="Папки й групи">
      <div className="card-head justify-between">
        <span>Папки й групи</span>
        <span className="flex items-center">
          {p.canEdit && (
            <>
              <HeadIcon label="Нова папка" onClick={() => p.onNewFolder(null)}>
                <FolderPlus />
              </HeadIcon>
              <HeadIcon
                label="Нова група"
                onClick={() => {
                  const sel = p.selection ? byId.get(p.selection.id) : undefined
                  const folder = sel?.kind === 'group' ? sel.parentId : (sel?.id ?? rows.find((r) => r.node.kind === 'folder')?.node.id)
                  if (folder) p.onNewGroup(folder)
                }}
              >
                <Plus />
              </HeadIcon>
            </>
          )}
        </span>
      </div>
      <DndContext
        sensors={sensors}
        onDragStart={(e) => setActiveId(String(e.active.id))}
        onDragMove={onDragMove}
        onDragCancel={endDrag}
        onDragEnd={() => {
          const a = active
          const d = drop
          endDrag()
          if (a && d?.valid) move(a, d.parentId, d.order)
        }}
      >
        <div role="tree" aria-label="Папки й групи" className="min-h-0 flex-1 overflow-auto py-1">
          {rows.map((r) => (
            <TreeRow
              canEdit={p.canEdit}
              key={r.node.id}
              row={r}
              open={p.expanded.includes(r.node.id)}
              selected={p.selection?.kind === 'group' && p.selection.id === r.node.id}
              dragging={activeId === r.node.id}
              drop={drop?.id === r.node.id && drop.valid ? drop.mode : null}
              renaming={p.renaming === r.node.id}
              onRenameDone={(name) => {
                p.onRenaming(null)
                if (name !== null && name.trim() && name.trim() !== r.node.name)
                  patch.mutate({ id: r.node.id, name: name.trim() }, { onError: (e) => toast.error('Не вдалося перейменувати', { description: e.message }) })
              }}
              onClick={() => (r.node.kind === 'folder' ? p.onToggle(r.node.id) : p.onSelectGroup(r.node.id))}
              onToggle={() => p.onToggle(r.node.id)}
              menu={
                <TreeMenu
                  node={r.node}
                  canEdit={p.canEdit}
                  folders={folderRows(r.node.kind === 'folder' ? r.node : undefined)}
                  onSettings={() => p.onSettings(r.node)}
                  onNewGroup={() => p.onNewGroup(r.node.kind === 'folder' ? r.node.id : r.node.parentId!)}
                  onNewFolder={() => p.onNewFolder(r.node.id)}
                  onRename={() => p.onRenaming(r.node.id)}
                  onMove={(folderId) => move(r.node, folderId)}
                />
              }
            />
          ))}
        </div>
        <DragOverlay dropAnimation={null} modifiers={[nearCursor]}>
          {active && (
            <div className="flex h-[34px] w-[160px] cursor-grabbing items-center gap-2.5 rounded-md border bg-card px-3 text-[13px] font-medium shadow-md">
              <span className="min-w-0 flex-1 truncate">{active.name}</span>
              {active.kind === 'group' && <span className="num text-xs text-muted-foreground">{active.count ?? 0}</span>}
            </div>
          )}
        </DragOverlay>
      </DndContext>
    </section>
  )
}

/** The ghost row sits next to the pointer instead of over the source row. */
const nearCursor: Modifier = ({ activatorEvent, draggingNodeRect, transform }) => {
  if (!activatorEvent || !draggingNodeRect || !('clientX' in activatorEvent)) return transform
  const ev = activatorEvent as PointerEvent
  return { ...transform, x: transform.x + ev.clientX - draggingNodeRect.left + 12, y: transform.y + ev.clientY - draggingNodeRect.top - 6 }
}

function HeadIcon({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={label} onClick={onClick} className="text-muted-foreground">
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

function TreeRow({
  row,
  canEdit,
  open,
  selected,
  dragging,
  drop,
  renaming,
  onRenameDone,
  onClick,
  onToggle,
  menu,
}: {
  row: Row
  canEdit: boolean
  open: boolean
  selected: boolean
  dragging: boolean
  drop: DropMode | null
  renaming: boolean
  onRenameDone: (name: string | null) => void
  onClick: () => void
  onToggle: () => void
  menu: React.ReactNode
}) {
  const { node, level } = row
  const drag = useDraggable({ id: node.id, disabled: renaming || !canEdit })
  const dropZone = useDroppable({ id: node.id })
  const ref = useRef<HTMLDivElement | null>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const folder = node.kind === 'folder'

  const openMenuFromButton = (e: React.MouseEvent) => {
    e.stopPropagation()
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
    ref.current?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: r.left, clientY: r.bottom + 2 }))
  }

  return (
    <ContextMenu onOpenChange={setMenuOpen}>
      <ContextMenuTrigger asChild disabled={renaming}>
        <div
          ref={(el) => {
            ref.current = el
            drag.setNodeRef(el)
            dropZone.setNodeRef(el)
          }}
          {...drag.attributes}
          {...drag.listeners}
          // dnd-kit marks a row that cannot be dragged, but it can still be opened
          aria-disabled={undefined}
          role="treeitem"
          aria-level={level + 1}
          aria-expanded={folder ? open : undefined}
          aria-selected={selected}
          tabIndex={selected ? 0 : -1}
          title={!folder && node.description ? node.description : undefined}
          onClick={renaming ? undefined : onClick}
          onKeyDown={(e) => {
            if (renaming) return
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              onClick()
            }
          }}
          style={{ height: ROW_H, paddingLeft: 8 + level * 18 }}
          className={cn(
            'group/row relative flex items-center gap-1.5 pr-2 text-[13px] text-foreground outline-none select-none focus-visible:bg-muted',
            canEdit ? 'cursor-grab' : 'cursor-pointer',
            folder && 'font-semibold',
            selected ? 'bg-accent font-semibold shadow-[inset_3px_0_0_var(--primary)]' : menuOpen ? 'bg-muted' : 'hover:bg-muted',
            dragging && 'opacity-40',
            drop === 'into' && 'bg-primary/8 shadow-[inset_0_0_0_1px_var(--primary)]',
          )}
        >
          {drop === 'before' && <span className="pointer-events-none absolute inset-x-0 -top-px h-0.5 bg-primary" />}
          {drop === 'after' && <span className="pointer-events-none absolute inset-x-0 -bottom-px h-0.5 bg-primary" />}
          {folder ? (
            <button
              type="button"
              tabIndex={-1}
              aria-label={open ? 'Згорнути' : 'Розгорнути'}
              onClick={(e) => {
                e.stopPropagation()
                onToggle()
              }}
              className="inline-flex size-3.5 flex-none cursor-pointer items-center justify-center border-none bg-transparent p-0 text-muted-foreground"
            >
              {open ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
            </button>
          ) : (
            <span className="w-3.5 flex-none" />
          )}
          {folder && <Folder className="size-4 flex-none text-foreground" strokeWidth={1.75} />}
          {renaming ? (
            <RenameInput initial={node.name} onDone={onRenameDone} />
          ) : (
            <span className="min-w-0 flex-1 truncate">{node.name}</span>
          )}
          {!renaming && (
            <>
              {!folder && (
                <span className={cn('num text-xs font-normal text-muted-foreground group-hover/row:hidden', (selected || menuOpen) && 'hidden')}>{nInt(node.count ?? 0)}</span>
              )}
              <button
                type="button"
                tabIndex={-1}
                aria-label="Дії"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={openMenuFromButton}
                className={cn(
                  'hidden size-5 flex-none cursor-pointer items-center justify-center rounded-sm border-none bg-transparent p-0 text-muted-foreground group-hover/row:inline-flex hover:text-foreground',
                  (selected || menuOpen) && 'inline-flex',
                )}
              >
                <MoreHorizontal className="size-4" />
              </button>
            </>
          )}
        </div>
      </ContextMenuTrigger>
      {menu}
    </ContextMenu>
  )
}

function RenameInput({ initial, onDone }: { initial: string; onDone: (v: string | null) => void }) {
  const [v, setV] = useState(initial)
  const done = useRef(false)
  // focus once the context menu has closed and returned focus; blurs before that are ignored
  const ready = useRef(false)
  const ref = useRef<HTMLInputElement | null>(null)
  useEffect(() => {
    const t = window.setTimeout(() => {
      ref.current?.focus()
      ref.current?.select()
      ready.current = true
    }, 50)
    return () => window.clearTimeout(t)
  }, [])
  const finish = (x: string | null) => {
    if (done.current) return
    done.current = true
    onDone(x)
  }
  return (
    <input
      ref={ref}
      aria-label="Назва"
      value={v}
      onChange={(e) => setV(e.target.value)}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Enter') finish(v)
        else if (e.key === 'Escape') finish(null)
      }}
      onBlur={() => ready.current && finish(v)}
      className="h-7 min-w-0 flex-1 rounded-sm border border-ring bg-background px-1.5 text-[13px] font-normal outline-none"
    />
  )
}

function TreeMenu({
  node,
  canEdit,
  folders,
  onSettings,
  onNewGroup,
  onNewFolder,
  onRename,
  onMove,
}: {
  node: NomNode
  canEdit: boolean
  folders: { node: NomNode; level: number }[]
  onSettings: () => void
  onNewGroup: () => void
  onNewFolder: () => void
  onRename: () => void
  onMove: (folderId: string) => void
}) {
  const folder = node.kind === 'folder'
  return (
    <ContextMenuContent className="w-[248px]" onCloseAutoFocus={(e) => e.preventDefault()}>
      <ContextMenuItem onSelect={onSettings}>
        <SlidersHorizontal />
        {folder ? 'Налаштування папки' : 'Налаштування групи'}
      </ContextMenuItem>
      {canEdit && (
        <>
          <ContextMenuItem onSelect={onNewGroup}>
            <Plus />
            Нова група
          </ContextMenuItem>
          {folder && (
            <ContextMenuItem onSelect={onNewFolder}>
              <FolderPlus />
              Нова папка
            </ContextMenuItem>
          )}
          <ContextMenuSeparator />
          <ContextMenuItem onSelect={onRename}>
            <Pencil />
            Перейменувати
          </ContextMenuItem>
          <ContextMenuSub>
            <ContextMenuSubTrigger>
              <FolderInput className="size-4 text-muted-foreground" />
              Перемістити в папку
            </ContextMenuSubTrigger>
            <ContextMenuSubContent className="max-h-[420px] w-[240px] overflow-auto">
              {folders.map(({ node: f, level }) => {
                const current = f.id === node.parentId
                return (
                  <ContextMenuItem key={f.id} disabled={current} onSelect={() => onMove(f.id)} style={{ paddingLeft: 8 + level * 18 }}>
                    <Folder />
                    <span className="min-w-0 flex-1 truncate">{f.name}</span>
                    {current && <Check className="ml-auto" />}
                  </ContextMenuItem>
                )
              })}
            </ContextMenuSubContent>
          </ContextMenuSub>
        </>
      )}
    </ContextMenuContent>
  )
}
