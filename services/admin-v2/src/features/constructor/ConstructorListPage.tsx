import { useQueryClient } from '@tanstack/react-query'
import { columnVisibilityFeature, createColumnHelper, tableFeatures, useTable } from '@tanstack/react-table'
import { CircleHelp, Copy, Download, History, LayoutGrid, Pencil, Plus, Power, RefreshCw, SearchX, Upload } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'

import { DateInput } from '@/components/shared/DateInput'
import { FilterPanel, FilterSection } from '@/components/shared/FilterPanel'
import { JournalFooter } from '@/components/shared/JournalFooter'
import { RailStack } from '@/components/shared/RightRail'
import { Segmented } from '@/components/shared/Segmented'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from '@/components/ui/context-menu'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { useSelection } from '@/features/orders/useSelection'
import { ApiError } from '@/lib/api'
import { formatInt, plural } from '@/lib/format'
import { useUiStore } from '@/lib/uiStore'
import { useVirtualRows } from '@/lib/useVirtualRows'
import { rowPress } from '@/lib/rowPress'
import { usePhone } from '@/lib/usePhone'
import { cn } from '@/lib/utils'
import { duplicateProduct, productKeys, setProductStatus, useCategories, useProductFacets, useProducts, useTemplates } from './api'
import { changedText } from './changed'
import { ConstructorTabs } from './ConstructorTabs'
import { useProductFilters } from './filters'
import { ProductHistory } from './ProductHistory'
import { productIcon, STATUS_LABEL, STATUSES } from './labels'
import { StatusPill } from './StatusPill'
import { ImportDialog, type OpenedFile } from './transfer/ImportDialog'
import { exportProducts } from './transfer/io'
import { FileError, parseFile } from './transfer/model'
import type { Issue, ProductRow, TemplateKey } from './types'

const ROW_H = 46
const THEAD = 40

const features = tableFeatures({ columnVisibilityFeature })
const helper = createColumnHelper<typeof features, ProductRow>()
/** places in the card on a phone (`mob-list` in globals.css) */
const PHONE_PLACE: Record<string, string> = { name: 'm-l1', status: 'm-r1', category: 'm-l2 m-one', changed: 'm-r2 m-one' }
const EMPTY: ProductRow[] = []

/** Spacer rows around the rendered window of a virtualized table body. */
const virtualRows = (rows: React.ReactNode[], v: { padTop: number; padBottom: number }) => (
  <>
    {v.padTop > 0 && <tr aria-hidden style={{ height: v.padTop }} />}
    {rows}
    {v.padBottom > 0 && <tr aria-hidden style={{ height: v.padBottom }} />}
  </>
)

/** Product constructor — journal of products (Cnst-List, Cnst-List-Filters, Cnst-Empty). Admin only. */
export function ConstructorListPage() {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const { filters, set, reset } = useProductFilters()
  const templates = useTemplates()
  const categories = useCategories()
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null)
  const q = useProducts(filters)
  const facets = useProductFacets(filters)
  const [panel, setPanel] = useState<string | null>(null)

  const first = q.data?.pages[0]
  const items = useMemo(() => q.data?.pages.flatMap((pg) => pg.items) ?? EMPTY, [q.data])
  const phone = usePhone()
  const rowH = phone ? 64 : ROW_H
  const virt = useVirtualRows({ el: scroller, count: items.length, rowH, offset: phone ? 0 : THEAD })
  const canMore = q.hasNextPage && !q.isFetchingNextPage
  // auto-load the next portion when the end of the list comes into view
  useEffect(() => {
    if (virt.nearEnd && canMore) void q.fetchNextPage()
  }, [virt.nearEnd, canMore, q])
  const ids = useMemo(() => items.map((p) => p.id), [items])
  const sel = useSelection(ids)
  const selected = items.filter((p) => sel.selected.includes(p.id))

  const tplName = (key: TemplateKey) => templates.data?.find((t) => t.key === key)?.name ?? key
  const catName = (id: string | null) => categories.data?.find((c) => c.id === id)?.name ?? '—'
  const [historyOf, setHistoryOf] = useState<ProductRow | null>(null)
  const refresh = () => qc.invalidateQueries({ queryKey: productKeys.all })
  const input = useRef<HTMLInputElement>(null)
  const [opened, setOpened] = useState<OpenedFile[] | null>(null)
  const openFiles = async (list: FileList | null) => {
    const files = await Promise.all(
      [...(list ?? [])].map(async (f): Promise<OpenedFile> => {
        const base = { id: crypto.randomUUID(), fileName: f.name }
        try {
          return { ...base, file: parseFile(await f.text()) }
        } catch (e) {
          return { ...base, file: null, error: e instanceof FileError ? e.message : 'Не вдалося прочитати файл' }
        }
      }),
    )
    // the same file may be chosen again
    if (input.current) input.current.value = ''
    if (files.length) setOpened(files)
  }
  const exportSelected = async () => {
    try {
      const noPhoto = await exportProducts(selected.map((p) => p.id))
      if (noPhoto.length) toast.warning('Фото не потрапило у файл', { description: noPhoto.join(', ') })
    } catch (e) {
      toast.error('Не вдалося експортувати', { description: e instanceof ApiError ? e.detail : undefined })
    }
  }
  const create = () => navigate('/catalog/constructor/new')

  // «Калькулятор» and «Стан» are one field: on = Увімкнено (validated), off = Вимкнено
  const toggleCalc = async (p: ProductRow, on: boolean) => {
    try {
      await setProductStatus(p.id, on ? 'enabled' : 'disabled')
      toast.success(on ? `Калькулятор «${p.name}» увімкнено` : `Калькулятор «${p.name}» вимкнено`, { description: on ? 'Виріб зʼявився в калькуляторі «+ Додати»' : undefined })
      await refresh()
    } catch (e) {
      const errs = e instanceof ApiError ? ((e.data as { errors?: Issue[] } | null)?.errors ?? []) : []
      if (!errs.length) return void toast.error('Не вдалося змінити стан', { description: e instanceof ApiError ? e.detail : undefined })
      toast.error(`Виріб не можна ввімкнути — ${errs.length} ${plural(errs.length, ['помилка', 'помилки', 'помилок'])}`, {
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
            const Icon = productIcon(p.icon, p.templateKey)
            return (
              <span className="flex min-w-0 items-center gap-2.5">
                {p.imageUrl ? (
                  <img src={p.imageUrl} alt="" className="size-7 flex-none rounded-md object-cover" />
                ) : (
                  <span className={cn('grid size-7 flex-none place-items-center rounded-md', p.status === 'enabled' ? 'bg-primary/12 text-primary' : 'bg-muted text-muted-foreground')}>
                    <Icon className="size-4" />
                  </span>
                )}
                <span className="truncate font-medium">{p.name}</span>
              </span>
            )
          },
        }),
        helper.display({ id: 'template', header: 'Шаблон', cell: ({ row }) => tplName(row.original.templateKey) }),
        helper.display({ id: 'category', header: 'Категорія', cell: ({ row }) => <span className="truncate">{catName(row.original.categoryId)}</span> }),
        helper.display({ id: 'params', header: 'Параметрів', cell: ({ row }) => <span className="num">{row.original.paramsCount}</span> }),
        helper.display({
          id: 'calc',
          header: 'Калькулятор',
          cell: ({ row }) => {
            const p = row.original
            return (
              <Switch
                checked={p.status === 'enabled'}
                aria-label="Калькулятор"
                onClick={(e) => e.stopPropagation()}
                onCheckedChange={(v) => toggleCalc(p, v)}
              />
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

  const groups = [filters.templates.length > 0, filters.categories.length > 0, filters.statuses.length > 0, filters.calculator !== 'all', Boolean(filters.from || filters.to)].filter(Boolean).length
  const noProducts = facets.data?.total === 0
  const empty = first && first.total === 0

  return (
    <>
      <div className="flex min-h-9 flex-wrap items-center gap-2">
        <Button size="main" onClick={create}>
          <Plus />
          Новий виріб
        </Button>
        <Button variant="outline" onClick={() => input.current?.click()}>
          <Upload />
          Імпорт
        </Button>
        {selected.length > 0 && (
          <Button variant="outline" onClick={() => void exportSelected()}>
            <Download />
            Експорт {selected.length}
          </Button>
        )}
        <input ref={input} type="file" accept=".json,application/json" multiple hidden onChange={(e) => void openFiles(e.target.files)} />
        <ConstructorTabs active="products" />
      </div>

      {noProducts ? (
        <section className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 rounded-lg border bg-card text-center">
          <div className="grid size-[88px] place-items-center rounded-3xl bg-primary/10 text-primary">
            <LayoutGrid className="size-9" />
          </div>
          <h2 className="m-0 text-xl leading-7 font-semibold">Ще немає жодного виробу</h2>
          <p className="m-0 max-w-[460px] text-muted-foreground">
            Виріб — це набір параметрів і код розрахунку на основі шаблону. Варіанти параметрів беруться з груп номенклатури; друк, порізка й покриття — з вибраних матеріалів.
          </p>
          <div className="flex gap-2">
            <Button onClick={create}>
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
              <div ref={setScroller} className="relative min-h-0 flex-1 overflow-auto">
                <table className="tbl mob-list num w-full table-fixed border-collapse text-sm" aria-multiselectable="true">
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
                      ? Array.from({ length: 12 }, (_, i) => (
                          <tr key={i} style={{ height: rowH }} className="[&>td]:border-b [&>td]:px-3">
                            {Array.from({ length: 7 }, (__, j) => (
                              <td key={j}>
                                <Skeleton className="h-3 w-3/4" />
                              </td>
                            ))}
                          </tr>
                        ))
                      : virtualRows(table.getRowModel().rows.slice(virt.start, virt.end).map((row) => {
                          const p = row.original
                          const isSel = sel.selected.includes(p.id)
                          return (
                            <tr
                              key={row.id}
                              data-id={p.id}
                              aria-selected={isSel}
                              style={{ height: rowH }}
                              onClick={(e) => (e.metaKey || e.ctrlKey || e.shiftKey ? sel.click(p.id, e) : navigate(`/catalog/constructor/${p.id}`))}
                              onContextMenu={() => !isSel && sel.selectOnly(p.id)}
                              {...rowPress(phone, () => sel.selectOnly(p.id), () => void navigate(`/catalog/constructor/${p.id}`))}
                              className={cn(
                                'cursor-pointer select-none [&>td]:border-b [&>td]:px-3 [&>td]:py-1.5',
                                isSel ? '[&>td]:bg-accent [&>td:first-child]:shadow-[inset_3px_0_0_var(--primary)]' : 'hover:[&>td]:bg-accent/60',
                              )}
                            >
                              {row.getVisibleCells().map((c) => (
                                <td key={c.id} className={cn('min-w-0 overflow-hidden', c.column.id === 'params' && 'text-right', PHONE_PLACE[c.column.id])}>
                                  <table.FlexRender cell={c} />
                                </td>
                              ))}
                            </tr>
                          )
                        }), virt)}
                  </tbody>
                </table>
                {empty && (
                  <div role="status" className="absolute inset-x-0 top-10 bottom-0 grid phone:top-0 place-items-center bg-card/85">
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
                        <Button onClick={create}>
                          <Plus />
                          Новий виріб
                        </Button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
              <JournalFooter
                total={first?.total ?? 0}
                forms={['виріб', 'вироби', 'виробів']}
                loading={!q.data}
                hasMore={Boolean(q.hasNextPage)}
                fetchingMore={q.isFetchingNextPage}
                onMore={() => void q.fetchNextPage()}
              />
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
                    sel.clear()
                    await refresh()
                  }}
                >
                  <Copy />
                  Дублювати
                </ContextMenuItem>
                <ContextMenuItem onSelect={() => setHistoryOf(selected[0])}>
                  <History />
                  Хронологія змін
                </ContextMenuItem>
              </>
            )}
            <ContextMenuItem disabled={!selected.length} onSelect={() => void exportSelected()}>
              <Download />
              Експортувати у файл{selected.length > 1 ? `и (${selected.length})` : ''}
            </ContextMenuItem>
            <ContextMenuItem disabled={!selected.length} onSelect={() => selected.forEach((p) => toggleCalc(p, p.status !== 'enabled'))}>
              <Power />
              {selected.length === 1 && selected[0].status === 'enabled' ? 'Вимкнути калькулятор' : 'Увімкнути калькулятор'}
            </ContextMenuItem>
          </ContextMenuContent>
        </ContextMenu>
      )}

      {opened && <ImportDialog opened={opened} onClose={() => setOpened(null)} />}
      <ProductHistory product={historyOf} onClose={() => setHistoryOf(null)} />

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
            <label key={t.key} className="flex min-h-7 cursor-pointer items-center gap-2.5 text-[13px]">
              <Checkbox checked={filters.templates.includes(t.key)} onCheckedChange={(v) => set({ templates: v ? [...filters.templates, t.key] : filters.templates.filter((x) => x !== t.key) })} />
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
          changed={filters.statuses.length > 0}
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
