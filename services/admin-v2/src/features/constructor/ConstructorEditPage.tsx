import { useQueryClient } from '@tanstack/react-query'
import { format } from 'date-fns'
import { Archive, Calculator as CalcIcon, Check, CircleAlert, Copy, Eye, FileCheck2, GripVertical, Grid3x3, Hash, LoaderCircle, Pencil, Plus, RotateCcw, Trash2, TriangleAlert, Wrench } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useBlocker, useNavigate, useParams, useSearchParams } from 'react-router'
import { toast } from 'sonner'

import { StateBlock } from '@/components/shared/StateBlock'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useCalculate, useNomenclature } from '@/features/calculator/api'
import { ParamsForm } from '@/features/calculator/ParamsForm'
import { api, ApiError } from '@/lib/api'
import { defaultConfig, normalizeConfig, PARAM_LABEL } from '@/lib/catalog'
import { formatInt, formatMoney } from '@/lib/format'
import { notImplemented } from '@/lib/notImplemented'
import { TEMPLATE_ICON } from '@/lib/templateIcons'
import { moveItem, useSortableList } from '@/lib/useSortableList'
import { cn } from '@/lib/utils'
import type { CalcConfig, CatalogProduct, Nomenclature, ParamType, ProductTech, ValidationResult } from '@/types/catalog'

import { archiveProduct, duplicateProduct, saveProduct, setCalculator, useCategories, useProduct, useTemplates } from './api'
import { StatusPill } from './StatusPill'
import { blankParam, PARAM_ICON, paramChips, paramMode } from './paramMeta'
import { ParamPanel } from './ParamPanels'

type Tab = 'main' | 'params' | 'custom' | 'tech'

/** /catalog/constructor/:id — product editor (Cnst-Params … Cnst-Validate). Admin only. */
export function ConstructorEditPage() {
  const { id = '' } = useParams()
  const q = useProduct(id)
  const nom = useNomenclature()
  const navigate = useNavigate()
  if (q.isError)
    return (
      <section className="rounded-lg border bg-card">
        <StateBlock className="min-h-[420px]" tone="error" icon={<CircleAlert />} title="Виріб не знайдено" text={q.error instanceof ApiError ? q.error.detail : undefined}>
          <Button variant="outline" onClick={() => navigate('/catalog/constructor')}>
            До журналу виробів
          </Button>
        </StateBlock>
      </section>
    )
  if (!q.data || !nom.data)
    return (
      <div className="grid flex-1 grid-cols-[minmax(0,1fr)_380px] gap-4">
        <Skeleton className="h-[560px]" />
        <Skeleton className="h-[480px]" />
      </div>
    )
  // remount on a server version change (save, calculator switch)
  return <Editor key={`${q.data.id}:${q.data.updatedAt}`} initial={q.data} nom={nom.data} />
}

function Editor({ initial, nom }: { initial: CatalogProduct; nom: Nomenclature }) {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const [params] = useSearchParams()
  const templates = useTemplates()
  const categories = useCategories()
  const [draft, setDraft] = useState<CatalogProduct>(() => structuredClone(initial))
  const [tab, setTab] = useState<Tab>('params')
  const [openParam, setOpenParam] = useState<string | null>(null)
  const [validation, setValidation] = useState<ValidationResult | null>(null)
  const [busy, setBusy] = useState<'save' | 'calc' | null>(null)
  const [previewCfg, setPreviewCfg] = useState<CalcConfig | null>(null)
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial)

  // list → «Відкрити» after a failed switch: show the errors right away
  useEffect(() => {
    if (params.get('validate') !== '1') return
    let alive = true
    void api.post<ValidationResult>(`/catalog/products/${initial.id}/validate`, initial).then((v) => alive && setValidation(v))
    return () => {
      alive = false
    }
  }, [params, initial])

  // ---- unsaved changes guard ----
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && busy === null && currentLocation.pathname !== nextLocation.pathname)
  useEffect(() => {
    if (!dirty) return
    const h = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', h)
    return () => window.removeEventListener('beforeunload', h)
  }, [dirty])

  const refresh = () => qc.invalidateQueries({ queryKey: ['catalog'] })
  const tpl = templates.data?.find((t) => t.id === draft.templateId)
  const cat = categories.data?.find((c) => c.id === draft.categoryId)
  const Icon = TEMPLATE_ICON[draft.templateId]

  const save = async () => {
    setBusy('save')
    try {
      const p = await saveProduct(draft)
      if (initial.status === 'enabled' && p.status === 'disabled') toast.warning('Виріб збережено, але калькулятор вимкнено', { description: 'Після змін виріб не проходить перевірку — увімкніть калькулятор, щоб побачити помилки' })
      else toast.success('Виріб збережено', { description: 'Зміни не впливають на вже створені замовлення' })
      qc.setQueryData(['catalog', 'product', p.id], p)
      void refresh()
    } catch (e) {
      toast.error('Не вдалося зберегти', { description: e instanceof ApiError ? e.detail : undefined })
    } finally {
      setBusy(null)
    }
  }

  const toggleCalc = async (on: boolean) => {
    setBusy('calc')
    try {
      const r = await setCalculator(draft.id, on, draft)
      setValidation(r.warnings.length ? { errors: [], warnings: r.warnings } : null)
      toast.success(on ? 'Калькулятор увімкнено' : 'Калькулятор вимкнено', { description: on ? 'Виріб зʼявився в «+ Додати» нового замовлення' : 'Виріб зник з калькулятора' })
      qc.setQueryData(['catalog', 'product', r.product.id], r.product)
      void refresh()
    } catch (e) {
      if (e instanceof ApiError && e.status === 422) {
        setValidation(e.data as ValidationResult)
        setTab('params')
      } else toast.error('Не вдалося змінити калькулятор')
    } finally {
      setBusy(null)
    }
  }

  const jump = (issue: ValidationResult['errors'][number]) => {
    if (issue.tab !== 'params') return setTab(issue.tab)
    setTab('params')
    if (issue.paramId) setOpenParam(issue.paramId)
  }

  const errors = validation?.errors ?? []
  const warnings = validation?.warnings ?? []
  const setTech = (patch: Partial<ProductTech>) => setDraft((d) => ({ ...d, tech: { ...d.tech, ...patch } }))

  return (
    <>
      {/* actions row */}
      <div className="flex min-h-9 flex-none flex-wrap items-center gap-2">
        <Button onClick={save} disabled={busy !== null || !dirty}>
          {busy === 'save' ? <LoaderCircle className="animate-spin" /> : <Check />}
          {busy === 'save' ? 'Зберігаємо…' : 'Зберегти'}
        </Button>
        <Button variant="ghost" disabled={busy !== null} onClick={() => (dirty ? (setDraft(structuredClone(initial)), setValidation(null)) : navigate('/catalog/constructor'))}>
          Скасувати
        </Button>
        <span className="ml-2 flex items-center gap-3">
          <StatusPill s={initial.status} />
          <label className={cn('flex items-center gap-2 text-[13px]', errors.length > 0 && 'font-medium text-destructive')}>
            Калькулятор
            {busy === 'calc' ? (
              <LoaderCircle className="size-4 animate-spin" />
            ) : (
              <Switch checked={initial.calculator} disabled={busy !== null || initial.status === 'archived'} onCheckedChange={toggleCalc} aria-label="Калькулятор" />
            )}
          </label>
        </span>
        <div className="ml-auto flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Дублювати виріб"
            title="Дублювати виріб"
            onClick={async () => {
              const c = await duplicateProduct(initial.id)
              void refresh()
              toast.success(`Створено «${c.name}»`)
              navigate(`/catalog/constructor/${c.id}`)
            }}
          >
            <Copy />
          </Button>
          <Button variant="ghost" size="icon" aria-label="Хронологія змін" title="Хронологія змін" onClick={() => notImplemented('Хронологія змін виробу')}>
            <RotateCcw />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label="В архів"
            title="В архів"
            disabled={initial.status === 'archived'}
            onClick={async () => {
              await archiveProduct(initial.id)
              setDraft(structuredClone(initial))
              void refresh()
              toast.success(`«${initial.name}» перенесено в архів`)
              navigate('/catalog/constructor')
            }}
          >
            <Archive />
          </Button>
        </div>
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_380px] items-start gap-4 overflow-auto">
        <div className="flex min-w-0 flex-col gap-4">
          <div className="flex items-center gap-3">
            <span className="grid size-7 place-items-center rounded-lg bg-primary/12 text-primary">
              <Icon className="size-4" />
            </span>
            <div className="flex flex-col">
              <span className="text-base leading-6 font-semibold">{draft.name}</span>
              <span className="text-xs text-muted-foreground">
                Шаблон «{tpl?.name}» · категорія «{cat?.name}» · змінено {format(new Date(initial.updatedAt), 'dd.MM')} {initial.updatedBy}
              </span>
            </div>
          </div>

          {errors.length > 0 && (
            <div role="alert" className="flex items-start gap-2.5 rounded-lg border border-destructive/30 bg-destructive/8 px-4 py-3 text-destructive">
              <CircleAlert className="mt-0.5 size-4 flex-none" />
              <div className="flex flex-col gap-1">
                <b className="font-semibold">
                  Калькулятор не можна ввімкнути — {errors.length} {errors.length === 1 ? 'помилка' : errors.length < 5 ? 'помилки' : 'помилок'}
                </b>
                {errors.map((e) => (
                  <button key={e.text} type="button" onClick={() => jump(e)} className="cursor-pointer border-none bg-transparent p-0 text-left text-destructive underline-offset-2 hover:underline">
                    {e.text}
                  </button>
                ))}
                {warnings.map((w) => (
                  <span key={w.text} className="inline-flex items-center gap-1 text-warning">
                    <TriangleAlert className="size-4" />
                    Попередження: {w.text}
                  </span>
                ))}
              </div>
            </div>
          )}
          {!errors.length && warnings.length > 0 && (
            <div className="flex flex-col gap-1 rounded-lg bg-warning-soft px-4 py-3 text-warning">
              {warnings.map((w) => (
                <span key={w.text} className="inline-flex items-center gap-1.5">
                  <TriangleAlert className="size-4 flex-none" />
                  {w.text}
                </span>
              ))}
            </div>
          )}

          <div role="tablist" className="inline-flex gap-0.5 self-start rounded-lg bg-muted p-[3px]">
            {(
              [
                ['main', 'Основне'],
                ['params', 'Параметри'],
                ['custom', 'Кастомізація'],
                ['tech', 'Тех. вимоги й розрахунок'],
              ] as Array<[Tab, string]>
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={tab === k}
                onClick={() => setTab(k)}
                className={cn('inline-flex h-[30px] cursor-pointer items-center gap-1.5 rounded-md border-none bg-transparent px-3 text-sm font-medium text-muted-foreground', tab === k && 'bg-background text-foreground shadow-xs')}
              >
                {label}
                {k === 'params' && <span className="num text-xs text-muted-foreground">{draft.params.length}</span>}
                {k === 'tech' && errors.some((e) => e.tab === 'tech') && <span className="size-1.5 rounded-full bg-destructive" />}
              </button>
            ))}
          </div>

          {tab === 'main' && (
            <section className="grid grid-cols-2 gap-4 rounded-lg border bg-card p-6">
              <label className="flex flex-col gap-1.5">
                <span className="text-[13px] font-medium">Назва виробу</span>
                <Input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
                <span className="text-xs text-muted-foreground">Унікальна в категорії</span>
              </label>
              <div className="flex flex-col gap-1.5">
                <span className="text-[13px] font-medium">Категорія</span>
                <Select value={draft.categoryId} onValueChange={(categoryId) => setDraft({ ...draft, categoryId })}>
                  <SelectTrigger className="w-full" aria-label="Категорія">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(categories.data ?? []).map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="col-span-2 text-[13px] text-muted-foreground">
                Шаблон розрахунку «{tpl?.name}» ({tpl?.examples}) — змінити не можна, лише «Дублювати як…» з іншим шаблоном.
              </div>
            </section>
          )}

          {tab === 'params' && <ParamsList draft={draft} setDraft={setDraft} nom={nom} highlight={openParam} required={tpl?.required ?? []} onEdit={setOpenParam} errorIds={errors.map((e) => e.paramId).filter(Boolean) as string[]} />}

          {tab === 'custom' && <CustomTab draft={draft} setDraft={setDraft} />}

          {tab === 'tech' && <TechTab tech={draft.tech} setTech={setTech} errors={errors.filter((e) => e.tab === 'tech').map((e) => e.text)} />}
        </div>

        <Preview draft={draft} nom={nom} cfg={previewCfg} setCfg={setPreviewCfg} highlight={openParam} />
      </div>

      <ParamPanel
        product={draft}
        nom={nom}
        param={draft.params.find((p) => p.id === openParam) ?? null}
        onClose={() => setOpenParam(null)}
        onApply={(ps) => {
          setDraft((d) => ({ ...d, params: d.params.map((p) => ps.find((x) => x.id === p.id) ?? p) }))
          setOpenParam(null)
        }}
      />

      <Dialog open={blocker.state === 'blocked'} onOpenChange={(v) => !v && blocker.reset?.()}>
        <DialogContent className="w-[440px] sm:max-w-[440px]" showCloseButton={false}>
          <DialogTitle className="text-xl leading-7">Вийти без збереження?</DialogTitle>
          <DialogDescription>Зміни виробу «{draft.name}» буде втрачено.</DialogDescription>
          <DialogFooter>
            <Button variant="ghost" onClick={() => blocker.reset?.()} autoFocus>
              Залишитись
            </Button>
            <Button variant="destructive" onClick={() => blocker.proceed?.()}>
              Вийти без збереження
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

// ---------------------------------------------------------------- Параметри

const ADDABLE: ParamType[] = ['size', 'material', 'print', 'chroma', 'coating', 'cut', 'post', 'qty', 'sets', 'pages']

function ParamsList({
  draft,
  setDraft,
  nom,
  highlight,
  required,
  onEdit,
  errorIds,
}: {
  draft: CatalogProduct
  setDraft: (fn: (d: CatalogProduct) => CatalogProduct) => void
  nom: Nomenclature
  highlight: string | null
  required: ParamType[]
  onEdit: (id: string) => void
  errorIds: string[]
}) {
  const sortable = useSortableList<string>({
    ids: draft.params.map((p) => p.id),
    label: (id) => PARAM_LABEL[draft.params.find((p) => p.id === id)!.type],
    onMove: (id, to) => setDraft((d) => ({ ...d, params: moveItem(d.params, (p) => p.id === id, to) })),
  })
  const free = ADDABLE.filter((t) => !draft.params.some((p) => p.type === t))

  return (
    <section className="overflow-hidden rounded-lg border bg-card">
      {draft.params.map((p) => {
        const PIcon = PARAM_ICON[p.type]
        const isReq = required.includes(p.type)
        return (
          <div key={p.id}>
            {sortable.isOver(p.id) && <div className="mx-4 h-0.5 rounded-[1px] bg-primary" />}
            <div
              {...sortable.itemProps(p.id)}
              data-param={p.type}
              className={cn(
                'flex items-center gap-3 border-b py-2.5 pr-4 pl-2 text-[13px]',
                highlight === p.id && 'bg-primary/6 shadow-[inset_3px_0_0_var(--primary)]',
                errorIds.includes(p.id) && 'bg-destructive/6 shadow-[inset_3px_0_0_var(--destructive)]',
                sortable.isDragging(p.id) && 'opacity-50',
                sortable.isGrabbed(p.id) && 'ring-2 ring-primary ring-inset',
              )}
            >
              <button type="button" {...sortable.handleProps(p.id)} className="grid h-7 w-6 flex-none cursor-grab place-items-center rounded-sm border-none bg-transparent p-0 text-muted-foreground hover:bg-accent">
                <GripVertical className="size-4" />
              </button>
              <span className="grid size-7 flex-none place-items-center rounded-lg bg-muted text-muted-foreground">
                <PIcon className="size-4" />
              </span>
              <div className="flex w-44 flex-none flex-col">
                <span className="text-sm">{PARAM_LABEL[p.type]}</span>
                <span className="text-xs leading-4 text-muted-foreground">{paramMode(p)}</span>
              </div>
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 gap-y-1">
                {paramChips(p, draft, nom).map((c, i) =>
                  c.text ? (
                    <span key={i} className="text-xs text-muted-foreground">
                      {c.label}
                    </span>
                  ) : (
                    <span
                      key={i}
                      className={cn(
                        'inline-flex h-6 items-center gap-1 rounded-md border bg-background px-2 text-xs whitespace-nowrap',
                        c.on && 'border-primary/40 bg-primary/8 text-primary',
                        c.mute && 'text-muted-foreground line-through opacity-60',
                      )}
                    >
                      {c.label}
                      {c.dflt && <span className="rounded-sm bg-muted px-1 text-[10px] text-muted-foreground">за замовч.</span>}
                    </span>
                  ),
                )}
              </div>
              <div className="flex flex-none items-center gap-0.5">
                <Button variant="ghost" size="icon-sm" aria-label="Редагувати параметр" title="Редагувати параметр" onClick={() => onEdit(p.id)}>
                  <Pencil />
                </Button>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Видалити параметр"
                        disabled={isReq}
                        onClick={() => setDraft((d) => ({ ...d, params: d.params.filter((x) => x.id !== p.id) }))}
                      >
                        <Trash2 />
                      </Button>
                    </span>
                  </TooltipTrigger>
                  <TooltipContent>{isReq ? 'Обовʼязковий для шаблону' : 'Видалити параметр'}</TooltipContent>
                </Tooltip>
              </div>
            </div>
          </div>
        )
      })}
      <div className="flex items-center justify-between py-2 pr-4 pl-2">
        <DropdownMenu>
          <DropdownMenuTrigger asChild disabled={!free.length}>
            <Button variant="ghost" size="sm">
              <Plus />
              Додати параметр
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            {free.map((t) => {
              const PIcon = PARAM_ICON[t]
              return (
                <DropdownMenuItem key={t} onSelect={() => setDraft((d) => ({ ...d, params: [...d.params, blankParam(t)] }))}>
                  <PIcon />
                  {PARAM_LABEL[t]}
                </DropdownMenuItem>
              )
            })}
            <DropdownMenuItem onSelect={() => notImplemented('Частина виробу / Довільний довідник')}>
              <Hash />
              Довільний довідник…
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <span className="text-xs text-muted-foreground">Значення не вводяться вручну — лише критерії відбору з бази</span>
      </div>
      <span className="sr-only" aria-live="polite">
        {sortable.announce}
      </span>
    </section>
  )
}

// ---------------------------------------------------------------- live preview

function Preview({ draft, nom, cfg, setCfg, highlight }: { draft: CatalogProduct; nom: Nomenclature; cfg: CalcConfig | null; setCfg: (c: CalcConfig) => void; highlight: string | null }) {
  // preview follows the draft: user's choices are kept where still valid
  const current = useMemo(() => (cfg ? normalizeConfig(draft, nom, cfg) : defaultConfig(draft, nom)), [draft, nom, cfg])
  // nothing to price until a material is selectable (empty «Почати з: порожній виріб»)
  const calc = useCalculate(current.materialProductId ? draft.id : null, current, draft)
  return (
    <aside className="sticky top-0 flex flex-col gap-3 rounded-xl border border-dashed border-primary/40 bg-primary/3 p-4">
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-2 font-medium">
          <Eye className="size-4" />
          Перегляд калькулятора
        </span>
        <span className="text-xs text-muted-foreground">як побачить менеджер</span>
      </div>
      <div className="flex flex-col gap-2.5 rounded-[10px] border bg-card p-3.5">
        <ParamsForm product={draft} nom={nom} cfg={current} onChange={setCfg} compact highlight={highlight} />
        <div className="flex items-baseline justify-between border-t pt-2.5">
          <span className="num text-xs text-muted-foreground">Разом · {formatInt(current.quantity)} шт · на сьогодні</span>
          {!current.materialProductId ? (
            <span className="text-xs text-muted-foreground">виберіть матеріали</span>
          ) : calc.isError ? (
            <span className="text-xs text-destructive">{(calc.error as Error).message}</span>
          ) : calc.data ? (
            <span className={cn('num text-lg font-semibold', calc.isFetching && 'opacity-60')}>{formatMoney(calc.data.totalPrice)}</span>
          ) : (
            <Skeleton className="h-5 w-24" />
          )}
        </div>
      </div>
    </aside>
  )
}

// ---------------------------------------------------------------- Кастомізація

function Row({ icon, title, sub, on, onToggle, children }: { icon: React.ReactNode; title: string; sub: string; on: boolean; onToggle: (v: boolean) => void; children?: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3 border-b px-4 py-3.5 last:border-b-0">
      <span className={cn('grid size-7 flex-none place-items-center rounded-lg', on ? 'bg-primary/12 text-primary' : 'bg-muted text-muted-foreground')}>{icon}</span>
      <div className="flex min-w-0 flex-1 flex-col">
        <span>{title}</span>
        <span className="text-xs text-muted-foreground">{sub}</span>
        {on && children && <div className="mt-2 flex flex-wrap items-center gap-2.5">{children}</div>}
      </div>
      <Switch checked={on} onCheckedChange={onToggle} aria-label={title} />
    </div>
  )
}


function CustomTab({ draft, setDraft }: { draft: CatalogProduct; setDraft: (d: CatalogProduct) => void }) {
  const c = draft.custom
  const set = (patch: Partial<typeof c>) => setDraft({ ...draft, custom: { ...c, ...patch } })
  return (
    <section className="overflow-hidden rounded-lg border bg-card text-sm">
      <Row icon={<Grid3x3 className="size-4" />} title="Змінні дані (VDP)" sub="Файл CSV / XLSX у калькуляторі: імена, номери, QR-коди" on={c.vdp.on} onToggle={(v) => set({ vdp: { ...c.vdp, on: v } })}>
        {(['csv', 'xlsx'] as const).map((f) => (
          <button
            key={f}
            type="button"
            aria-pressed={c.vdp.formats.includes(f)}
            onClick={() => set({ vdp: { ...c.vdp, formats: c.vdp.formats.includes(f) ? c.vdp.formats.filter((x) => x !== f) : [...c.vdp.formats, f] } })}
            className={cn('h-8 cursor-pointer rounded-md border border-dashed border-input bg-background px-2.5 text-[13px] font-medium', c.vdp.formats.includes(f) && 'border-solid border-primary text-primary')}
          >
            {f.toUpperCase()}
          </button>
        ))}
        <label className="flex items-center gap-2 text-[13px]">
          <Switch checked={c.vdp.qtyFromRecords} onCheckedChange={(v) => set({ vdp: { ...c.vdp, qtyFromRecords: v } })} aria-label="Тираж = кількість записів" />
          Тираж = кількість записів
        </label>
        <span className="text-xs text-muted-foreground">ціна: «Персоналізація» · 0,35 ₴/шт</span>
      </Row>
      <Row icon={<Wrench className="size-4" />} title="Ручна доробка спуску" sub="Кількість вводиться вручну; ціна за шт з номенклатури" on={c.manualImpose.on} onToggle={(v) => set({ manualImpose: { on: v } })}>
        <span className="text-xs text-muted-foreground">операція «Доробка спуску» · 45,00 ₴/шт</span>
      </Row>
      <Row icon={<Hash className="size-4" />} title="Нумерація" sub="Початковий номер і крок у калькуляторі" on={c.numbering.on} onToggle={(v) => set({ numbering: { on: v } })}>
        <span className="text-xs text-muted-foreground">ціна з номенклатури за шт</span>
      </Row>
      <Row icon={<Copy className="size-4" />} title="Кілька макетів у тиражі" sub="N файлів у кроці «Макети» за параметром «Комплекти»" on={c.multiLayouts.on} onToggle={(v) => set({ multiLayouts: { on: v } })}>
        <span className="text-xs text-muted-foreground">звʼязано з параметром «Комплекти»</span>
      </Row>
    </section>
  )
}

// ---------------------------------------------------------------- Тех. вимоги й розрахунок

function TechTab({ tech, setTech, errors }: { tech: ProductTech; setTech: (p: Partial<ProductTech>) => void; errors: string[] }) {
  const num = (k: keyof ProductTech, label: string, unit: string) => (
    <div className="flex flex-col gap-1 border-b pb-2">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="flex items-center gap-2">
        <Input
          value={(tech[k] as number | null) ?? ''}
          inputMode="numeric"
          className={cn('num h-8 w-24', tech[k] === null && errors.length > 0 && 'border-destructive')}
          aria-label={label}
          onChange={(e) => setTech({ [k]: e.target.value === '' ? null : Number(e.target.value.replace(',', '.')) || 0 } as Partial<ProductTech>)}
        />
        <span className="text-xs text-muted-foreground">{unit}</span>
      </span>
    </div>
  )
  const chip = (on: boolean, label: string, onClick: () => void) => (
    <button key={label} type="button" aria-pressed={on} onClick={onClick} className={cn('h-8 cursor-pointer rounded-md border border-dashed border-input bg-background px-2.5 text-[13px] font-medium', on && 'border-solid border-primary text-primary')}>
      {label}
    </button>
  )
  return (
    <div className="flex flex-col gap-4">
      {errors.length > 0 && (
        <div className="flex flex-col gap-1 rounded-lg bg-destructive-soft px-4 py-3 text-destructive">
          {errors.map((e) => (
            <span key={e}>{e}</span>
          ))}
        </div>
      )}
      <section className="flex flex-col gap-4 rounded-lg border bg-card p-6">
        <div className="flex items-center gap-2 font-semibold">
          <span className="grid size-7 place-items-center rounded-lg bg-muted text-muted-foreground">
            <FileCheck2 className="size-4" />
          </span>
          Тех. вимоги до макета
        </div>
        <div className="grid grid-cols-2 gap-x-6 gap-y-2.5">
          {num('bleed', 'Вилети', 'мм')}
          {num('safe', 'Безпечна зона', 'мм')}
          {num('dpi', 'Мін. роздільність', 'dpi')}
          <div className="flex flex-col gap-1 border-b pb-2">
            <span className="text-xs text-muted-foreground">Колірна модель</span>
            <span className="flex gap-2">
              {chip(tech.colorModel === 'cmyk', 'CMYK', () => setTech({ colorModel: 'cmyk' }))}
              {chip(tech.colorModel === 'rgb', 'RGB → конвертувати', () => setTech({ colorModel: 'rgb' }))}
            </span>
          </div>
          <div className="flex flex-col gap-1 border-b pb-2">
            <span className="text-xs text-muted-foreground">Формати</span>
            <span className="flex flex-wrap gap-2">
              {(['PDF', 'TIFF', 'JPG', 'PNG'] as const).map((f) => chip(tech.formats.includes(f), f, () => setTech({ formats: tech.formats.includes(f) ? tech.formats.filter((x) => x !== f) : [...tech.formats, f] })))}
            </span>
          </div>
          <div className="flex flex-col gap-1 border-b pb-2">
            <span className="text-xs text-muted-foreground">Сторінок у файлі</span>
            <Select value={tech.pagesPerFile} onValueChange={(v) => setTech({ pagesPerFile: v as ProductTech['pagesPerFile'] })}>
              <SelectTrigger size="sm" className="w-48" aria-label="Сторінок у файлі">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="one-per-set">1 на комплект</SelectItem>
                <SelectItem value="all-in-one">усі в одному файлі</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-col gap-1 border-b pb-2">
            <span className="text-xs text-muted-foreground">Контур порізки</span>
            <Input value={tech.cutLayer} onChange={(e) => setTech({ cutLayer: e.target.value })} placeholder="CutContour" className="h-8 w-40" aria-label="Контур порізки" />
            <span className="text-xs text-muted-foreground">spot-шар, обовʼязковий для kiss-cut / die-cut</span>
          </div>
          <div className="flex flex-col gap-1 border-b pb-2">
            <span className="text-xs text-muted-foreground">Білила</span>
            <Input value={tech.whiteLayer} onChange={(e) => setTech({ whiteLayer: e.target.value })} placeholder="White" className="h-8 w-40" aria-label="Білила" />
            <span className="text-xs text-muted-foreground">для W+CMY</span>
          </div>
          {num('tac', 'Сумарне покриття (TAC)', '%')}
          <div className="flex flex-col gap-1 border-b pb-2">
            <span className="text-xs text-muted-foreground">Шрифти</span>
            <span>{chip(tech.fontsOutlined, 'у кривих або вбудовані', () => setTech({ fontsOutlined: !tech.fontsOutlined }))}</span>
          </div>
        </div>
      </section>
      <section className="flex flex-col gap-4 rounded-lg border bg-card p-6">
        <div className="flex items-center gap-2 font-semibold">
          <span className="grid size-7 place-items-center rounded-lg bg-muted text-muted-foreground">
            <CalcIcon className="size-4" />
          </span>
          Особливі параметри розрахунку
        </div>
        <div className="grid grid-cols-2 gap-x-6 gap-y-2.5">
          {num('gap', 'Відступ між виробами', 'мм')}
          {num('makeready', 'Приладка на комплект', 'арк. А3')}
          {num('waste', 'Технологічні відходи', '%')}
          {num('minSum', 'Мін. сума позиції', '₴')}
          <div className="flex flex-col gap-1 border-b pb-2">
            <span className="text-xs text-muted-foreground">Округлення ціни</span>
            <Select value={String(tech.rounding)} onValueChange={(v) => setTech({ rounding: Number(v) as ProductTech['rounding'] })}>
              <SelectTrigger size="sm" className="w-40" aria-label="Округлення ціни">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="0.01">до 0,01 ₴</SelectItem>
                <SelectItem value="0.1">до 0,10 ₴</SelectItem>
                <SelectItem value="1">до 1 ₴</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
        <span className="text-xs text-muted-foreground">Норми операцій (швидкість, час) беруться з номенклатури; тут — лише перевизначення для цього виробу.</span>
      </section>
    </div>
  )
}
