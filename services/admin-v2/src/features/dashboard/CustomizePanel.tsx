import { GripVertical, X } from 'lucide-react'

import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { notImplemented } from '@/lib/notImplemented'
import { CAPABILITIES } from '@/lib/permissions'
import { useSortableList } from '@/lib/useSortableList'
import { cn } from '@/lib/utils'
import type { DashboardWidget, Role, WidgetId, WidgetWidth } from '@/types'

import { type WidgetCategory, WIDGETS } from './widgetRegistry'

/** Right panel «Віджети» of the customize mode (Dashboard-Customize artboard). */
export function CustomizePanel({
  role,
  widgets,
  onChange,
  onMove,
  onClose,
  onSave,
  onReset,
  saving,
}: {
  role: Role
  widgets: DashboardWidget[]
  onChange: (id: WidgetId, patch: Partial<DashboardWidget>) => void
  onMove: (id: WidgetId, beforeId: WidgetId) => void
  /** Closes the panel only; edit mode stays on the page. */
  onClose: () => void
  onSave: () => void
  onReset: () => void
  saving: boolean
}) {
  const isAdmin = CAPABILITIES[role].canSetRoleLayouts
  const sortable = useSortableList<WidgetId>({
    ids: widgets.map((w) => w.id),
    label: (id) => WIDGETS[id].panelTitle,
    onMove: (id, to) => {
      const target = widgets.filter((w) => w.id !== id)[to]
      if (target) onMove(id, target.id)
      else onMove(id, '__end__' as WidgetId)
    },
  })
  const groups: Array<{ id: WidgetCategory; title: string }> = [
    ...(CAPABILITIES[role].canSeeFinance ? [{ id: 'analytics' as const, title: 'Аналітика · лише admin' }] : []),
    { id: 'aux', title: 'Допоміжні' },
  ]

  return (
    <>
    {/* scrim + blur over the page, as on the Dashboard-Customize artboard; click closes the panel */}
    <div className="fixed inset-0 z-40 bg-scrim backdrop-blur-[6px]" aria-hidden="true" onClick={onClose} />
    <aside
      role="dialog"
      aria-modal="true"
      aria-labelledby="customize-title"
      onKeyDown={(e) => e.key === 'Escape' && onClose()}
      className="fixed top-0 right-0 bottom-0 z-50 flex w-[380px] flex-col border-l bg-background shadow-lg"
    >
      <div className="flex h-14 flex-none items-center gap-2 border-b pr-3 pl-5">
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="text-xs leading-[14px] text-muted-foreground">Налаштування дашборду</span>
          <h2 id="customize-title" className="m-0 text-[15px] leading-5 font-semibold">
            Віджети
          </h2>
        </div>
        <Button variant="ghost" size="icon-sm" aria-label="Закрити панель" onClick={onClose} autoFocus>
          <X />
        </Button>
      </div>

      <div className="min-h-0 flex-1 overflow-auto">
        <Accordion type="single" collapsible defaultValue={groups[0].id}>
          {groups.map((g) => {
            const items = widgets.filter((w) => WIDGETS[w.id].category === g.id)
            const shown = items.filter((w) => !w.hidden).length
            return (
              <AccordionItem key={g.id} value={g.id} className="border-b">
                <AccordionTrigger className="group min-h-14 items-center rounded-none px-5 py-2.5 hover:bg-accent hover:no-underline">
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="text-sm leading-5 font-medium">{g.title}</span>
                    <span className="num text-xs leading-4 font-normal text-muted-foreground group-data-[state=open]:hidden">
                      {shown} з {items.length} показано
                    </span>
                  </span>
                </AccordionTrigger>
                <AccordionContent className="flex flex-col gap-1 px-5 pb-[18px]">
                  {items.map((w) => (
                    <div
                      key={w.id}
                      {...sortable.itemProps(w.id)}
                      className={cn(
                        'flex min-h-9 items-center gap-2.5 rounded-md',
                        sortable.isDragging(w.id) && 'opacity-50',
                        sortable.isOver(w.id) && 'shadow-[inset_0_2px_0_var(--primary)]',
                        sortable.isGrabbed(w.id) && 'ring-2 ring-primary',
                      )}
                    >
                      <button type="button" {...sortable.handleProps(w.id)} className="grid cursor-grab place-items-center border-none bg-transparent p-0 text-muted-foreground" title="Перетягнути">
                        <GripVertical className="size-4" />
                      </button>
                      <span className="flex-1">{WIDGETS[w.id].panelTitle}</span>
                      <Select value={String(w.w)} onValueChange={(v) => onChange(w.id, { w: Number(v) as WidgetWidth })}>
                        <SelectTrigger size="sm" className="min-w-16 bg-background" aria-label={`Ширина: ${WIDGETS[w.id].panelTitle}`}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="1">1/3</SelectItem>
                          <SelectItem value="2">2/3</SelectItem>
                          <SelectItem value="3">3/3</SelectItem>
                        </SelectContent>
                      </Select>
                      <Switch
                        checked={!w.hidden}
                        aria-label={WIDGETS[w.id].panelTitle}
                        onCheckedChange={(on) => onChange(w.id, { hidden: !on })}
                      />
                    </div>
                  ))}
                </AccordionContent>
              </AccordionItem>
            )
          })}
          {isAdmin && (
            <AccordionItem value="roles" className="border-b">
              <AccordionTrigger className="group min-h-14 items-center rounded-none px-5 py-2.5 hover:bg-accent hover:no-underline">
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="text-sm leading-5 font-medium">Для ролей</span>
                  <span className="text-xs leading-4 font-normal text-muted-foreground group-data-[state=open]:hidden">Розкладки за замовчуванням</span>
                </span>
              </AccordionTrigger>
              <AccordionContent className="flex flex-col gap-3 px-5 pb-[18px]">
                <p className="m-0 text-[13px] leading-[18px] text-muted-foreground">
                  Розкладку за замовчуванням для кожної ролі задають у Налаштування → Права доступу.
                </p>
                <Button variant="outline" size="sm" className="self-start" onClick={() => notImplemented('Налаштування → Права доступу')}>
                  Відкрити права доступу
                </Button>
              </AccordionContent>
            </AccordionItem>
          )}
        </Accordion>
        <span className="sr-only" aria-live="polite">
          {sortable.announce}
        </span>
      </div>

      <div className="flex flex-none items-center justify-end gap-2 border-t px-6 py-4">
        <Button variant="ghost" onClick={onReset} disabled={saving}>
          Скинути
        </Button>
        <Button onClick={onSave} disabled={saving}>
          Зберегти вигляд
        </Button>
      </div>
    </aside>
    </>
  )
}
