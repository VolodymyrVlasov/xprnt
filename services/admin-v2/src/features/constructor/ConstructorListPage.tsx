import { useQueryClient } from '@tanstack/react-query'
import { columnVisibilityFeature, createColumnHelper, tableFeatures, useTable } from '@tanstack/react-table'
import { Archive, CircleHelp, Copy, LayoutGrid, Pencil, Plus, Power, RefreshCw, SearchX } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'

import { DateInput } from '@/components/shared/DateInput'
import { FilterPanel, FilterSection } from '@/components/shared/FilterPanel'
import { Pagination } from '@/components/shared/Pagination'
import { RailStack } from '@/components/shared/RightRail'
import { Segmented } from '@/components/shared/Segmented'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from '@/components/ui/context-menu'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useElementHeight } from '@/features/orders/useJournalLayout'
import { useSelection } from '@/features/orders/useSelection'
import { ApiError } from '@/lib/api'
import { formatInt, plural } from '@/lib/format'
import { TEMPLATE_ICON } from '@/lib/templateIcons'
import { useUiStore } from '@/lib/uiStore'
import { cn } from '@/lib/utils'
import type { ProductListItem, ProductStatus, TemplateId, ValidationIssue } from '@/types/catalog'

import { archiveProduct, duplicateProduct, setCalculator, STATUS_LABEL, useCategories, useProductFacets, useProducts, useTemplates } from './api'
import { changedText } from './changed'
import { StatusPill } from './StatusPill'
import { defaultProductFilters, useProductFilters } from './filters'
import { NewProductDialog } from './NewProductDialog'

const ROW_MIN = 52
const THEAD = 40
const STATUSES: ProductStatus[] = ['draft', 'enabled', 'disabled', 'archived']

const features = tableFeatures({ columnVisibilityFeature })
const helper = createColumnHelper<typeof features, ProductListItem>()
const EMPTY: ProductListItem[] = []

/** Product constructor — journal of products (Cnst-List, Cnst-List-Filters, Cnst-Empty). Admin only. */
export function ConstructorListPage() {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const { filters, offset, set, reset, setOffset } = useProductFilters()
  const templates = useTemplates()
  const categories = useCategories()
  const [wrapper, setWrapper] = useState<HTMLDivElement | null>(null)
  const h = useElementHeight(wrapper)
  const rows = Math.max(5, Math.floor((h - THEAD) / ROW_MIN))
  const rowH = h ? (h - THEAD) / rows : ROW_MIN
  const page = Math.floor(offset / rows) + 1
  const q = useProducts(filters, page, rows, h > 0)
  const facets = useProductFacets(filters)
  const [panel, setPanel] = useState<string | null>(null)
  const [newOpen, setNewOpen] = useState(false)

  const items = q.data?.items ?? EMPTY
  const ids = useMemo(() => items.map((p) => p.id), [items])
  const sel = useSelection(ids)
  const selected = items.filter((p) => sel.selected.includes(p.id))

  const tplName = (id: TemplateId) => templates.data?.find((t) => t.id === id)?.name ?? id
  const catName = (id: string) => categories.data?.find((c) => c.id === id)?.name ?? '—'
  const refresh = () => qc.invalidateQueries({ queryKey: ['catalog'] })

  const toggleCalc = async (p: ProductListItem, on: boolean) => {
    try {
      await setCalculator(p.id, on)
      toast.success(on ? `Калькулятор «${p.name}» увімкнено` : `Калькулятор «${p.name}» вимкнено`, { description: on ? 'Виріб зʼявився в калькуляторі «+ Додати»' : undefined })
      await refresh()
    } catch (e) {
      const errs = e instanceof ApiError ? ((e.data as { errors?: ValidationIssue[] })?.errors ?? []) : []
      toast.error(`Калькулятор не можна ввімкнути — ${errs.length} ${plural(errs.length, ['помилка', 'помилки', 'помилок'])}`, {
        description: errs[0]?.text,
        action: { label: 'Відкрити', onClick: () => navigate(`/catalog/constructor/${p.id}?validate=1`) },
      })
    }
  }

  const columns = useMemo(
    () =>
      helper.columns([
        helper.display({
          id: 'name',
          header: 'Виріб',
          cell: ({ row }) => {
            const p = row.original
            const Icon = TEMPLATE_ICON[p.templateId]
            return (
              <span className="flex min-w-0 items-center gap-2.5">
                <span className={cn('grid size-7 flex-none place-items-center rounded-lg', p.status === 'enabled' ? 'bg-primary/12 text-primary' : 'bg-muted text-muted-foreground')}>
                  <Icon className="size-4" />
                </span>
                <span className="truncate font-medium">{p.name}</span>
              </span>
            )
          },
        }),
        helper.display({ id: 'template', header: 'Шаблон', cell: ({ row }) => tplName(row.original.templateId) }),
        helper.display({ id: 'category', header: 'Категорія', cell: ({ row }) => <span className="truncate">{catName(row.original.categoryId)}</span> }),
        helper.display({ id: 'params', header: 'Параметрів', cell: ({ row }) => <span className="num">{row.original.paramsCount}</span> }),
        helper.display({
          id: 'calc',
          header: 'Калькулятор',
          cell: ({ row }) => {
            const p = row.original
            const sw = (
              <Switch
                checked={p.calculator}
                disabled={p.status === 'draft' || p.status === 'archived'}
                aria-label="Калькулятор"
                onClick={(e) => e.stopPropagation()}
                onCheckedChange={(v) => toggleCalc(p, v)}
              />
            )
            return p.status === 'draft' ? (
              <Tooltip>
                <TooltipTrigger asChild>
                  <span onClick={(e) => e.stopPropagation()}>{sw}</span>
                </TooltipTrigger>
                <TooltipContent>Чернетку вмикають у редакторі — після перевірки</TooltipContent>
              </Tooltip>
            ) : (
              sw
            )
          },
        }),
        helper.display({ id: 'status', header: 'Стан', cell: ({ row }) => <StatusPill s={row.original.status} /> }),
        helper.display({ id: 'changed', header: 'Змінено', cell: ({ row }) => <span className="text-muted-foreground">{changedText(row.original.updatedAt, row.original.updatedBy)}</span> }),
      ]),
    // names resolve once templates / categories load
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [templates.data, categories.data],
  )
  const table = useTable({ features, columns, data: items, getRowId: (p) => p.id })

  const defaults = defaultProductFilters()
  const groups = [filters.templates.length > 0, filters.categories.length > 0, filters.statuses.length > 0, filters.calculator !== 'all', Boolean(filters.from || filters.to)].filter(Boolean).length
  const noProducts = q.data && q.data.all_total === 0
  const empty = q.data && q.data.total === 0
  const last = Math.max(1, Math.ceil((q.data?.total ?? 0) / rows))

  const chip = (label: string, value: string, on: boolean, section: string) => (
    <button
      type="button"
      onClick={() => setPanel(section)}
      className={cn('inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-dashed border-input bg-background px-2.5 text-[13px] font-medium whitespace-nowrap', on && 'border-solid')}
    >
      {label}
      <span className={cn('num', on ? 'text-primary' : 'text-muted-foreground')}>{value}</span>
    </button>
  )

  return (
    <>
      <div className="flex min-h-9 flex-wrap items-center gap-2">
        <Button onClick={() => setNewOpen(true)}>
          <Plus />
          Новий виріб
        </Button>
        <div className="flex items-center gap-2">
          {chip('Шаблон', filters.templates.length ? String(filters.templates.length) : 'усі', filters.templates.length > 0, 'template')}
          {chip('Категорія', filters.categories.length ? String(filters.categories.length) : 'усі', filters.categories.length > 0, 'category')}
          {chip('Стан', filters.statuses.length ? String(filters.statuses.length) : 'усі', filters.statuses.length > 0, 'status')}
          {filters.calculator !== 'all' && chip('Калькулятор', filters.calculator === 'on' ? 'увімкнено' : 'вимкнено', true, 'calc')}
          {(filters.from || filters.to) && chip('Змінено', 'період', true, 'changed')}
        </div>
      </div>

      {noProducts ? (
        <section className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 rounded-lg border bg-card text-center">
          <div className="grid size-[88px] place-items-center rounded-3xl bg-primary/10 text-primary">
            <LayoutGrid className="size-9" />
          </div>
          <h2 className="m-0 text-xl leading-7 font-semibold">Ще немає жодного виробу</h2>
          <p className="m-0 max-w-[460px] text-muted-foreground">
            Виріб — це набір параметрів на основі шаблону: матеріал, друк, покриття, розміри, кількість. Значення підтягуються з номенклатури автоматично.
          </p>
          <div className="flex gap-2">
            <Button onClick={() => setNewOpen(true)}>
              <Plus />
              Створити перший виріб
            </Button>
            <Button variant="ghost" onClick={() => useUiStore.getState().setHelpOpen(true)}>
              <CircleHelp />
              Як це працює
            </Button>
          </div>
        </section>
      ) : (
        <ContextMenu>
          <ContextMenuTrigger asChild>
            <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border bg-card" aria-busy={!q.data || undefined}>
              <div ref={setWrapper} className="relative min-h-0 flex-1 overflow-auto">
                <table className="num w-full table-fixed border-collapse text-sm" aria-multiselectable="true">
                  <colgroup>
                    <col />
                    <col style={{ width: 170 }} />
                    <col style={{ width: 190 }} />
                    <col style={{ width: 110 }} />
                    <col style={{ width: 120 }} />
                    <col style={{ width: 130 }} />
                    <col style={{ width: 190 }} />
                  </colgroup>
                  <thead>
                    {table.getHeaderGroups().map((g) => (
                      <tr key={g.id}>
                        {g.headers.map((hd) => (
                          <th key={hd.id} className={cn('sticky top-0 z-[1] h-10 border-b bg-muted px-3 text-left text-[13px] font-medium whitespace-nowrap text-muted-foreground', hd.column.id === 'params' && 'text-right')}>
                            <table.FlexRender header={hd} />
                          </th>
                        ))}
                      </tr>
                    ))}
                  </thead>
                  <tbody>
                    {!q.data
                      ? Array.from({ length: rows }, (_, i) => (
                          <tr key={i} style={{ height: rowH }} className="[&>td]:border-b [&>td]:px-3">
                            {Array.from({ length: 7 }, (__, j) => (
                              <td key={j}>
                                <Skeleton className="h-3 w-3/4" />
                              </td>
                            ))}
                          </tr>
                        ))
                      : table.getRowModel().rows.map((row) => {
                          const p = row.original
                          const isSel = sel.selected.includes(p.id)
                          return (
                            <tr
                              key={row.id}
                              data-id={p.id}
                              aria-selected={isSel}
                              style={{ height: items.length < rows ? ROW_MIN : rowH }}
                              onClick={(e) => (e.metaKey || e.ctrlKey || e.shiftKey ? sel.click(p.id, e) : navigate(`/catalog/constructor/${p.id}`))}
                              onContextMenu={() => !isSel && sel.selectOnly(p.id)}
                              className={cn(
                                'cursor-pointer select-none [&>td]:border-b [&>td]:px-3 [&>td]:py-1.5',
                                isSel ? '[&>td]:bg-accent [&>td:first-child]:shadow-[inset_3px_0_0_var(--primary)]' : 'hover:[&>td]:bg-accent/60',
                              )}
                            >
                              {row.getVisibleCells().map((c) => (
                                <td key={c.id} className={cn('min-w-0 overflow-hidden', c.column.id === 'params' && 'text-right')}>
                                  <table.FlexRender cell={c} />
                                </td>
                              ))}
                            </tr>
                          )
                        })}
                  </tbody>
                </table>
                {empty && (
                  <div role="status" className="absolute inset-x-0 top-10 bottom-0 grid place-items-center bg-card/85">
                    <div className="flex max-w-[420px] flex-col items-center gap-3 text-center">
                      <div className="grid size-16 place-items-center rounded-full bg-muted text-muted-foreground">
                        <SearchX className="size-7" />
                      </div>
                      <h2 className="m-0 text-base font-semibold">Немає виробів за вибраними критеріями</h2>
                      <p className="m-0 text-muted-foreground">Змініть або скиньте фільтри, або створіть новий виріб.</p>
                      <div className="flex gap-2">
                        <Button variant="outline" onClick={reset}>
                          <RefreshCw />
                          Скинути фільтри
                        </Button>
                        <Button onClick={() => setNewOpen(true)}>
                          <Plus />
                          Новий виріб
                        </Button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
              <nav aria-label="Сторінки" className="flex h-12 flex-none items-center justify-between gap-3 border-t px-4 text-[13px] text-muted-foreground">
                {q.data ? (
                  <>
                    <span className="num">
                      {q.data.total
                        ? `${(page - 1) * rows + 1}–${(page - 1) * rows + items.length} з ${formatInt(q.data.total)} ${plural(q.data.total, ['виробу', 'виробів', 'виробів'])}`
                        : `0 з ${formatInt(q.data.all_total)} виробів`}
                    </span>
                    <Pagination page={page} last={last} onPage={(n) => setOffset((n - 1) * rows)} disabled={!q.data.total} />
                  </>
                ) : (
                  <Skeleton className="h-3 w-36" />
                )}
              </nav>
            </section>
          </ContextMenuTrigger>
          <ContextMenuContent className="w-64">
            {selected.length === 1 && (
              <>
                <ContextMenuItem onSelect={() => navigate(`/catalog/constructor/${selected[0].id}`)}>
                  <Pencil />
                  Редагувати
                </ContextMenuItem>
                <ContextMenuItem
                  onSelect={async () => {
                    const c = await duplicateProduct(selected[0].id)
                    toast.success(`Створено «${c.name}»`, { description: 'Чернетка — увімкніть калькулятор після перевірки' })
                    await refresh()
                  }}
                >
                  <Copy />
                  Дублювати
                </ContextMenuItem>
              </>
            )}
            <ContextMenuItem
              disabled={selected.some((p) => p.status === 'draft' || p.status === 'archived')}
              onSelect={() => selected.forEach((p) => toggleCalc(p, !p.calculator))}
            >
              <Power />
              {selected.length === 1 && selected[0].calculator ? 'Вимкнути калькулятор' : 'Увімкнути калькулятор'}
            </ContextMenuItem>
            <ContextMenuSeparator />
            <ContextMenuItem
              disabled={selected.every((p) => p.status === 'archived')}
              onSelect={async () => {
                for (const p of selected) await archiveProduct(p.id)
                toast.success(selected.length === 1 ? `«${selected[0].name}» перенесено в архів` : `${selected.length} вироби перенесено в архів`)
                sel.clear()
                await refresh()
              }}
            >
              <Archive />
              В архів
            </ContextMenuItem>
          </ContextMenuContent>
        </ContextMenu>
      )}

      <RailStack tabs={[{ label: 'Фільтри й налаштування', badge: groups || undefined, onClick: () => setPanel('template') }]} />

      <FilterPanel
        context="Конструктор виробів"
        open={panel !== null}
        onOpenChange={(v) => !v && setPanel(null)}
        section={panel ?? ''}
        onSectionChange={setPanel}
        onReset={reset}
        resetLabel="Скинути"
        showLabel={`Показати ${facets.data ? formatInt(facets.data.total) : '…'}`}
      >
        <FilterSection value="template" title="Шаблон" summary={filters.templates.length ? filters.templates.map(tplName).join(', ') : 'усі'} changed={filters.templates.length > 0}>
          {(templates.data ?? []).map((t) => (
            <label key={t.id} className="flex min-h-7 cursor-pointer items-center gap-2.5 text-[13px]">
              <Checkbox checked={filters.templates.includes(t.id)} onCheckedChange={(v) => set({ templates: v ? [...filters.templates, t.id] : filters.templates.filter((x) => x !== t.id) })} />
              {t.name}
            </label>
          ))}
        </FilterSection>
        <FilterSection value="category" title="Категорія" summary={filters.categories.length ? filters.categories.map(catName).join(', ') : 'усі'} changed={filters.categories.length > 0}>
          <CategoryFilter value={filters.categories} onChange={(categories) => set({ categories })} options={categories.data ?? []} />
        </FilterSection>
        <FilterSection
          value="status"
          title="Стан"
          summary={filters.statuses.length ? filters.statuses.map((s) => STATUS_LABEL[s]).join(', ') : 'усі'}
          changed={JSON.stringify(filters.statuses) !== JSON.stringify(defaults.statuses)}
        >
          {STATUSES.map((s) => (
            <label key={s} className="flex min-h-7 cursor-pointer items-center gap-2.5 text-[13px]">
              <Checkbox checked={filters.statuses.includes(s)} onCheckedChange={(v) => set({ statuses: v ? STATUSES.filter((x) => x === s || filters.statuses.includes(x)) : filters.statuses.filter((x) => x !== s) })} />
              {STATUS_LABEL[s]}
              <span className="num ml-auto text-xs text-muted-foreground">{facets.data?.status[s] ?? '…'}</span>
            </label>
          ))}
        </FilterSection>
        <FilterSection value="calc" title="Калькулятор" summary={{ all: 'усі', on: 'увімкнено', off: 'вимкнено' }[filters.calculator]} changed={filters.calculator !== 'all'}>
          <Segmented
            ariaLabel="Калькулятор"
            value={filters.calculator}
            onChange={(calculator) => set({ calculator })}
            className="w-full [&>button]:flex-1 [&>button]:justify-center"
            options={[
              { value: 'all', label: 'Усі' },
              { value: 'on', label: 'Увімкнено' },
              { value: 'off', label: 'Вимкнено' },
            ]}
          />
        </FilterSection>
        <FilterSection value="changed" title="Змінено" summary={filters.from || filters.to ? `${filters.from ?? '…'} – ${filters.to ?? '…'}` : 'будь-коли'} changed={Boolean(filters.from || filters.to)}>
          <div className="grid grid-cols-2 gap-3">
            <DateInput ariaLabel="Від" value={filters.from} onChange={(from) => set({ from })} />
            <DateInput ariaLabel="До" value={filters.to} onChange={(to) => set({ to })} />
          </div>
        </FilterSection>
      </FilterPanel>

      <NewProductDialog
        open={newOpen}
        onOpenChange={setNewOpen}
        onCreated={(p) => {
          setNewOpen(false)
          void refresh()
          toast.success(`Виріб «${p.name}» створено`, { description: 'Чернетка · налаштуйте параметри й увімкніть калькулятор' })
          navigate(`/catalog/constructor/${p.id}`)
        }}
      />
    </>
  )
}

function CategoryFilter({ value, onChange, options }: { value: string[]; onChange: (v: string[]) => void; options: Array<{ id: string; name: string }> }) {
  const [q, setQ] = useState('')
  const list = options.filter((o) => o.name.toLowerCase().includes(q.toLowerCase()))
  return (
    <>
      <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Пошук категорії" aria-label="Пошук категорії" className="h-8" />
      {list.map((c) => (
        <label key={c.id} className="flex min-h-7 cursor-pointer items-center gap-2.5 text-[13px]">
          <Checkbox checked={value.includes(c.id)} onCheckedChange={(v) => onChange(v ? [...value, c.id] : value.filter((x) => x !== c.id))} />
          {c.name}
        </label>
      ))}
    </>
  )
}
