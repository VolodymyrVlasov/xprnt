import { CircleAlert, PanelRight, Settings } from 'lucide-react'
import { Fragment, useState } from 'react'
import { toast } from 'sonner'

import { PageHead } from '@/components/shared/PageHead'
import { RightRail } from '@/components/shared/RightRail'
import { StateBlock } from '@/components/shared/StateBlock'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useCurrentUser } from '@/features/auth/authStore'
import { CartRail } from '@/features/products/CartRail'
import { ApiError } from '@/lib/api'
import { now } from '@/lib/clock'
import { formatLongDate } from '@/lib/format'
import { notImplemented } from '@/lib/notImplemented'
import { canAccessPath, CAPABILITIES, ROLE_LABEL } from '@/lib/permissions'
import type { DashboardWidget, WidgetId, WidgetWidth } from '@/types'

import { useDashboardLayout, useResetDashboardLayout, useSaveDashboardLayout } from './api'
import { CustomizePanel } from './CustomizePanel'
import { Home } from './Home'
import { presetPeriod, usePeriodStore } from './period'
import { ChannelsWidget } from './widgets/ChannelsWidget'
import { FinanceWidget } from './widgets/FinanceWidget'
import { RevenueWidget } from './widgets/RevenueWidget'
import { ScheduleWidget } from './widgets/ScheduleWidget'
import { TopWidget } from './widgets/TopWidget'
import type { WidgetProps } from './widgets/types'
import { normalizeLayout, sectionOf, type WidgetCategory, WIDGETS } from './widgetRegistry'

/** the panel of the dashboard is a later stage; it stands beside «Кошик» */
const FILTERS = { label: 'Фільтри й налаштування', onClick: () => notImplemented('Права панель «Фільтри й налаштування»') }

/** these two are the top of the page now (`Home`): they are not placed, hidden or resized */
const FIXED: WidgetId[] = ['attention', 'orders']

const RENDER: Partial<Record<WidgetId, (p: WidgetProps) => React.ReactNode>> = {
  finance: (p) => <FinanceWidget {...p} />,
  revenue: (p) => <RevenueWidget {...p} />,
  top: (p) => <TopWidget {...p} />,
  channels: (p) => <ChannelsWidget {...p} />,
  schedule: (p) => <ScheduleWidget {...p} initialScope="day" />,
  schedule_week: (p) => <ScheduleWidget {...p} initialScope="week" />,
}

const SECTION_LABEL: Record<WidgetCategory, string> = { analytics: 'Аналітика', aux: 'Допоміжні' }

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3 after:h-px after:flex-1 after:bg-border">
      <span className="anno">{children}</span>
    </div>
  )
}

/** Dashboard (screens/03-dashboard): widget grid by role + customize mode. */
export function DashboardPage() {
  const user = useCurrentUser()
  const role = user.role.role
  const caps = CAPABILITIES[role]
  const layout = useDashboardLayout()
  const save = useSaveDashboardLayout()
  const reset = useResetDashboardLayout()
  const [draft, setDraft] = useState<DashboardWidget[] | null>(null)
  const [dragId, setDragId] = useState<WidgetId | null>(null)
  const [panelOpen, setPanelOpen] = useState(false)
  const editing = draft !== null

  const storedPeriod = usePeriodStore((s) => s.global[user.id])
  const setGlobal = usePeriodStore((s) => s.setGlobal)
  const period = storedPeriod ?? presetPeriod('week')

  const widgets = normalizeLayout(role, draft ?? layout.data?.widgets ?? [])
  const configurable = widgets.filter((w) => !FIXED.includes(w.id))
  const visible = configurable.filter((w) => !w.hidden)
  const hasAnalytics = visible.some((w) => WIDGETS[w.id].category === 'analytics')

  const patch = (id: WidgetId, p: Partial<DashboardWidget>) => setDraft(widgets.map((w) => (w.id === id ? { ...w, ...p } : w)))
  const move = (id: WidgetId, beforeId: WidgetId) => {
    const list = widgets.filter((w) => w.id !== id)
    const idx = list.findIndex((w) => w.id === beforeId)
    list.splice(idx < 0 ? list.length : idx, 0, widgets.find((w) => w.id === id)!)
    setDraft(list.map((w, order) => ({ ...w, order })))
  }

  const startEdit = () => {
    setDraft(widgets)
    setPanelOpen(true)
  }
  const cancel = () => {
    setDraft(null)
    setPanelOpen(false)
  }
  const onSave = () =>
    save.mutate(
      { widgets },
      {
        onSuccess: () => {
          setDraft(null)
          setPanelOpen(false)
          toast.success('Вигляд дашборду збережено', { id: 'dash-save' })
        },
        onError: (e) => toast.error('Не вдалося зберегти вигляд', { id: 'dash-save', description: e instanceof ApiError ? e.detail : undefined }),
      },
    )
  const onReset = () =>
    reset.mutate(undefined, {
      onSuccess: (data) => setDraft(normalizeLayout(role, data.widgets)),
      onError: (e) => toast.error('Не вдалося скинути', { description: e instanceof ApiError ? e.detail : undefined }),
    })

  const dateText = caps.isWorker ? `${ROLE_LABEL[role]} · ${formatLongDate(now()).toLowerCase()}` : formatLongDate(now())

  const widgetProps = (w: DashboardWidget): WidgetProps => ({
    w: w.w,
    period,
    setPeriod: (p) => setGlobal(user.id, p),
    edit: {
      editing,
      dragging: dragId === w.id,
      onHide: () => patch(w.id, { hidden: true }),
      onCycleWidth: () => patch(w.id, { w: ((w.w % 3) + 1) as WidgetWidth }),
      dragHandlers: {
        onDragStart: (e) => {
          setDragId(w.id)
          e.dataTransfer.effectAllowed = 'move'
        },
        onDragOver: (e) => e.preventDefault(),
        onDrop: (e) => {
          e.preventDefault()
          if (dragId && dragId !== w.id) move(dragId, w.id)
          setDragId(null)
        },
        onDragEnd: () => setDragId(null),
      },
    },
  })

  const sections = (['analytics', 'aux'] as const)
    .map((s) => ({ id: s, items: visible.filter((w) => sectionOf(w.id, hasAnalytics) === s) }))
    .filter((s) => s.items.length > 0)

  return (
    <>
      {editing ? (
        // The customize panel covers the right edge, so in this mode the actions sit on the left
        // (main action first — layout rule from logic/02-layout.md).
        <PageHead
          title={
            <div className="flex items-center gap-2">
              <Button onClick={onSave} disabled={save.isPending}>
                Зберегти вигляд
              </Button>
              <Button variant="ghost" onClick={cancel}>
                Скасувати
              </Button>
              <Button variant="outline" onClick={() => setPanelOpen(true)}>
                <PanelRight />
                Віджети
              </Button>
              <span className="ml-2 text-muted-foreground">Режим налаштування: перетягуйте, змінюйте ширину, ховайте віджети</span>
            </div>
          }
        />
      ) : (
        <PageHead
          title={<span className="text-muted-foreground">{dateText}</span>}
          actions={
            <>
              {!caps.isWorker && <span className="text-xs leading-4 text-muted-foreground">Оновлено щойно</span>}
              <Button variant="outline" onClick={startEdit} disabled={!layout.data}>
                <Settings />
                Налаштувати
              </Button>
            </>
          }
        />
      )}

      {!editing && <Home />}

      {/* Full-page error only without any layout; a failed refetch keeps the widgets (each shows its own error). */}
      {layout.isError && !layout.data ? (
        <section className="rounded-lg border bg-card">
          <StateBlock
            className="min-h-[360px]"
            tone="error"
            icon={<CircleAlert />}
            title="Не вдалося завантажити дашборд"
            text={layout.error instanceof ApiError ? layout.error.detail : undefined}
          >
            <Button variant="outline" onClick={() => layout.refetch()}>
              Повторити
            </Button>
          </StateBlock>
        </section>
      ) : !layout.data ? (
        <Skeleton className="h-[260px]" />
      ) : (
        sections.map((s) => (
          <Fragment key={s.id}>
            <SectionLabel>{SECTION_LABEL[s.id]}</SectionLabel>
            <div className="grid grid-cols-3 gap-4 phone:grid-cols-1 phone:gap-3">
              {s.items.map((w) => (
                <Fragment key={w.id}>{RENDER[w.id]?.(widgetProps(w))}</Fragment>
              ))}
            </div>
          </Fragment>
        ))
      )}

      {!editing &&
        (canAccessPath(role, '/catalog/products') && caps.canSeePrices ? (
          <CartRail tabs={[FILTERS]} />
        ) : (
          <RightRail />
        ))}
      {editing && panelOpen && (
        <CustomizePanel
          role={role}
          widgets={configurable}
          onChange={patch}
          onMove={move}
          onClose={() => setPanelOpen(false)}
          onSave={onSave}
          onReset={onReset}
          saving={save.isPending || reset.isPending}
        />
      )}
    </>
  )
}
