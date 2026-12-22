import { useDroppable } from '@dnd-kit/core'
import { Folder, FolderPlus, List, MoreHorizontal, Pencil, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from '@/components/ui/context-menu'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { ApiError } from '@/lib/api'
import { cn } from '@/lib/utils'

import { useFolderMutations } from './api'
import { ALL_DROP } from './filters'
import type { EquipmentFolder } from './types'

/**
 * «Папки» (Equip-List): «Усе обладнання», nested folders with counters, «Нова папка»; context menu
 * Нова папка · Перейменувати · Видалити. A table row dropped on a folder moves the machine(s);
 * dropped on «Усе обладнання» — clears the folder. Folders only sort the journal.
 */
export function FoldersCard({ folders, total, selected, onSelect, canEdit }: { folders: EquipmentFolder[]; total: number | undefined; selected: string | null; onSelect: (id: string | null) => void; canEdit: boolean }) {
  const m = useFolderMutations()
  const [renaming, setRenaming] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<EquipmentFolder | null>(null)

  const rows = useMemo(() => {
    const out: { f: EquipmentFolder; level: number }[] = []
    const walk = (parent: string | null, level: number) =>
      folders
        .filter((f) => f.parentId === parent)
        .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, 'uk'))
        .forEach((f) => {
          out.push({ f, level })
          walk(f.id, level + 1)
        })
    walk(null, 0)
    return out
  }, [folders])

  const create = (parentId: string | null) =>
    m.create.mutate(
      { name: 'Нова папка', parentId },
      { onSuccess: (f) => setRenaming(f.id), onError: (e) => toast.error('Не вдалося створити папку', { description: e instanceof ApiError ? e.detail : undefined }) },
    )

  return (
    <section className="flex min-h-0 w-[236px] flex-none flex-col overflow-hidden rounded-lg border bg-card" aria-label="Папки">
      <div className="flex h-10 flex-none items-center justify-between border-b bg-muted pr-1.5 pl-3 text-[13px] leading-[18px] font-medium text-muted-foreground">
        <span>Папки</span>
        {canEdit && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label="Нова папка" className="text-muted-foreground" onClick={() => create(null)}>
                <FolderPlus />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Нова папка</TooltipContent>
          </Tooltip>
        )}
      </div>
      <div role="tree" aria-label="Папки" className="min-h-0 flex-1 overflow-auto py-1">
        <FolderRow dropId={ALL_DROP} level={0} label="Усе обладнання" icon={<List className="size-4 flex-none" />} count={total} active={selected === null} onClick={() => onSelect(null)} />
        {rows.map(({ f, level }) => {
          const row = (
            <FolderRow
              dropId={`folder:${f.id}`}
              level={level}
              label={f.name}
              icon={<Folder className="size-4 flex-none" strokeWidth={1.75} />}
              count={f.count}
              active={selected === f.id}
              onClick={() => onSelect(f.id)}
              renaming={renaming === f.id}
              onRenameDone={(name) => {
                setRenaming(null)
                if (name && name.trim() && name.trim() !== f.name) m.rename.mutate({ id: f.id, name: name.trim() }, { onError: (e) => toast.error('Не вдалося перейменувати', { description: e instanceof ApiError ? e.detail : undefined }) })
              }}
              menu={canEdit}
            />
          )
          if (!canEdit) return <div key={f.id}>{row}</div>
          return (
            <ContextMenu key={f.id}>
              <ContextMenuTrigger asChild>{row}</ContextMenuTrigger>
              <ContextMenuContent className="w-56" onCloseAutoFocus={(e) => e.preventDefault()}>
                <ContextMenuItem onSelect={() => create(f.id)}>
                  <FolderPlus />
                  Нова папка
                </ContextMenuItem>
                <ContextMenuItem onSelect={() => setRenaming(f.id)}>
                  <Pencil />
                  Перейменувати
                </ContextMenuItem>
                <ContextMenuSeparator />
                <ContextMenuItem variant="destructive" onSelect={() => setDeleting(f)}>
                  <Trash2 />
                  Видалити
                </ContextMenuItem>
              </ContextMenuContent>
            </ContextMenu>
          )
        })}
      </div>
      <Dialog open={deleting !== null} onOpenChange={(v) => !v && setDeleting(null)}>
        <DialogContent className="w-[440px] sm:max-w-[440px]" showCloseButton={false}>
          <DialogTitle className="text-xl leading-7">Видалити папку «{deleting?.name}»?</DialogTitle>
          <DialogDescription>Обладнання з неї лишиться без папки, вкладені папки перейдуть на рівень вище.</DialogDescription>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDeleting(null)}>
              Скасувати
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                const f = deleting!
                setDeleting(null)
                if (selected === f.id) onSelect(null)
                m.remove.mutate(f.id, { onSuccess: () => toast.success(`Папку «${f.name}» видалено`) })
              }}
            >
              Видалити
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  )
}

function FolderRow({
  dropId,
  level,
  label,
  icon,
  count,
  active,
  onClick,
  renaming,
  onRenameDone,
  menu,
  ...rest
}: {
  dropId: string
  level: number
  label: string
  icon: React.ReactNode
  count: number | undefined
  active: boolean
  onClick: () => void
  renaming?: boolean
  onRenameDone?: (v: string | null) => void
  menu?: boolean
} & React.HTMLAttributes<HTMLDivElement>) {
  const drop = useDroppable({ id: dropId })
  const ref = useRef<HTMLDivElement | null>(null)
  return (
    <div
      {...rest}
      ref={(el) => {
        ref.current = el
        drop.setNodeRef(el)
      }}
      role="treeitem"
      aria-selected={active}
      tabIndex={active ? 0 : -1}
      onClick={renaming ? undefined : onClick}
      onKeyDown={(e) => {
        if (!renaming && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault()
          onClick()
        }
      }}
      style={{ paddingLeft: 8 + level * 18 }}
      className={cn(
        'group/row flex h-[34px] cursor-pointer items-center gap-2 pr-2 text-[13px] outline-none select-none focus-visible:bg-muted',
        active ? 'bg-accent font-semibold shadow-[inset_3px_0_0_var(--primary)]' : 'hover:bg-muted',
        drop.isOver && 'bg-primary/8 shadow-[inset_0_0_0_1px_var(--primary)]',
      )}
    >
      {icon}
      {renaming ? <RenameInput initial={label} onDone={(v) => onRenameDone?.(v)} /> : <span className="min-w-0 flex-1 truncate">{label}</span>}
      {!renaming && count !== undefined && <span className={cn('num text-xs font-normal text-muted-foreground', menu && 'group-hover/row:hidden')}>{count}</span>}
      {!renaming && menu && (
        <button
          type="button"
          tabIndex={-1}
          aria-label="Дії"
          onClick={(e) => {
            e.stopPropagation()
            const r = e.currentTarget.getBoundingClientRect()
            ref.current?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: r.left, clientY: r.bottom + 2 }))
          }}
          className="hidden size-5 flex-none cursor-pointer items-center justify-center rounded-sm border-none bg-transparent p-0 text-muted-foreground group-hover/row:inline-flex hover:text-foreground"
        >
          <MoreHorizontal className="size-4" />
        </button>
      )}
    </div>
  )
}

function RenameInput({ initial, onDone }: { initial: string; onDone: (v: string | null) => void }) {
  const [v, setV] = useState(initial)
  const done = useRef(false)
  const ready = useRef(false)
  const ref = useRef<HTMLInputElement | null>(null)
  // focus once the context menu has closed; blurs before that are ignored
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
      aria-label="Назва папки"
      value={v}
      onChange={(e) => setV(e.target.value)}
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
