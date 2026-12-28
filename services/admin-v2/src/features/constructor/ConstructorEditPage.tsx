import { useQueryClient } from '@tanstack/react-query'
import { format } from 'date-fns'
import { Check, CircleAlert, Columns3, Copy, History, LoaderCircle, Plus, Smartphone, SlidersHorizontal, TriangleAlert, Upload } from 'lucide-react'
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { useBlocker, useNavigate, useParams, useSearchParams } from 'react-router'
import { toast } from 'sonner'

import { StateBlock } from '@/components/shared/StateBlock'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { MultiRunDialog } from '@/features/calculator/MultiRunDialog'
import { ApiError } from '@/lib/api'
import { plural } from '@/lib/format'
import { usePageTitle } from '@/lib/usePageTitle'
import { cn } from '@/lib/utils'

import { createProduct, duplicateProduct, type ProductInput, productKeys, saveProduct, useCalculation, useCategories, useProduct, useSources, useTemplates, validateProduct } from './api'
import { MainTab } from './editor/MainTab'
import { ParamPanel } from './editor/panels/ParamPanel'
import { ParamsTab } from './editor/ParamsTab'
import { ProductGlyph } from './editor/ProductGlyph'
import { TechTab } from './editor/TechTab'
import { siteValues } from './model/goods'
import { defaultValues } from './model/inputs'
import { getParam } from './model/params'
import { replaceParam } from './model/params'
import type { SourceIndex } from './model/sources'
import { ProductHistory } from './ProductHistory'
import { StatusPill } from './StatusPill'
import type { Audience, CalcValues, Category, EditorTab, Issue, Param, ParamType, Product, ProductDetail, ProductTemplate, TemplateKey, ValidationResult } from './types'
import { CalcView } from './view/CalcView'

// the code editor (CodeMirror) is loaded only with the «Розрахунок» tab
const CalcTab = lazy(() => import('./editor/CalcTab').then((m) => ({ default: m.CalcTab })))

const TABS: { key: EditorTab; label: string }[] = [
  { key: 'main', label: 'Основне' },
  { key: 'params', label: 'Параметри' },
  { key: 'calc', label: 'Розрахунок' },
  { key: 'tech', label: 'Тех. вимоги' },
]
const isTab = (v: string | null): v is EditorTab => TABS.some((t) => t.key === v)

/** a new product before a template is chosen; the template fills params, code and tech */
const NEW_PRODUCT: ProductDetail = {
  id: 'new',
  name: '',
  categoryId: null,
  templateKey: null,
  description: '',
  status: 'draft',
  imageId: null,
  imageUrl: null,
  icon: null,
  params: [],
  calculation: { code: '', isDefault: true, extras: [], examples: [] },
  tech: { bleedMm: 2, gapMm: 2, makeready: 2, rotate: true, safeMm: 3, sizeToleranceMm: 1, minDpi: 300, tacMax: 300, fonts: 'outlinedOrEmbedded', orientation: 'any', colorModels: ['cmyk'], formats: ['pdf'], springZoneMm: 10, rules: [] },
  view: { admin: { left: [], main: [], side: [], footer: [] }, site: { left: [], main: [], side: [], footer: [] } },
  updatedAt: '',
  updatedBy: '',
}

const toInput = ({ name, categoryId, templateKey, description, status, imageId, icon, params, calculation, tech, view }: Product): ProductInput => ({ name, categoryId, templateKey, description, status, imageId, icon, params, calculation, tech, view })

const errorsTitle = (n: number) => `Виріб не можна ввімкнути — ${n} ${plural(n, ['помилка', 'помилки', 'помилок'])}`

/** /catalog/constructor/:id (and /new) — the product editor, admin only */
export function ConstructorEditPage() {
  const { id = 'new' } = useParams()
  const isNew = id === 'new'
  const q = useProduct(id)
  const sources = useSources()
  const templates = useTemplates()
  const categories = useCategories()
  const navigate = useNavigate()
  if (q.isError || sources.isError)
    return (
      <section className="rounded-lg border bg-card">
        <StateBlock className="min-h-[420px]" tone="error" icon={<CircleAlert />} title={q.isError ? 'Виріб не знайдено' : 'Не вдалося завантажити номенклатуру'} text={q.error instanceof ApiError ? q.error.detail : undefined}>
          <Button variant="outline" onClick={() => navigate('/catalog/constructor')}>
            До журналу виробів
          </Button>
        </StateBlock>
      </section>
    )
  const initial = isNew ? NEW_PRODUCT : q.data
  if (!initial || !sources.ix || !templates.data || !categories.data)
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-9 w-[520px]" />
        <Skeleton className="h-12 w-[360px]" />
        <Skeleton className="h-[460px]" />
      </div>
    )
  return <Editor key={id} initial={initial} ix={sources.ix} templates={templates.data} categories={categories.data} />
}

type Mode = 'constructor' | 'desktop'

function Editor({ initial, ix, templates, categories }: { initial: ProductDetail; ix: SourceIndex; templates: ProductTemplate[]; categories: Category[] }) {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const [search, setSearch] = useSearchParams()
  const isNew = initial.id === 'new'
  // the last saved version; a save replaces it without remounting (the tab, banner and test values stay)
  const [base, setBase] = useState(initial)
  const [draft, setDraft] = useState<ProductDetail>(() => structuredClone(initial))
  const [validation, setValidation] = useState<ValidationResult | null>(null)
  const [nameError, setNameError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [history, setHistory] = useState(false)
  const [openParam, setOpenParam] = useState<ParamType | null>(null)
  const [highlight, setHighlight] = useState<ParamType | null>(null)
  const [gotoLine, setGotoLine] = useState<{ line: number; n: number } | null>(null)
  const [askTemplate, setAskTemplate] = useState<TemplateKey | null>(null)
  const leaving = useRef(false)
  usePageTitle(`Конструктор · ${draft.name.trim() || base.name || 'Новий виріб'}`)

  const dirty = JSON.stringify(draft) !== JSON.stringify(base)
  const hasTemplate = draft.templateKey !== null
  const tabParam = search.get('tab')
  const tab: EditorTab = isTab(tabParam) && (hasTemplate || tabParam === 'main') ? tabParam : isNew || !hasTemplate ? 'main' : 'params'
  const setTab = (t: EditorTab) =>
    setSearch(
      (s) => {
        const n = new URLSearchParams(s)
        n.set('tab', t)
        n.delete('validate')
        return n
      },
      { replace: true },
    )
  // «Десктоп»: the calculator as the manager and the client see it, on the unsaved product
  const mode: Mode = search.get('mode') === 'desktop' && hasTemplate ? 'desktop' : 'constructor'
  const audience: Audience = search.get('view') === 'site' ? 'site' : 'admin'
  const setParam = (k: string, v: string | null) =>
    setSearch(
      (s) => {
        const n = new URLSearchParams(s)
        if (v) n.set(k, v)
        else n.delete(k)
        return n
      },
      { replace: true },
    )
  const template = templates.find((t) => t.key === draft.templateKey)
  const canSave = !busy && draft.name.trim() !== '' && draft.categoryId !== null && hasTemplate && (isNew || dirty)

  // test values: the defaults until a value is changed; a change of the params starts from the defaults again
  const paramsKey = JSON.stringify(draft.params)
  // the site sells one T-shirt, the admin a table of sizes: each look has its own values
  const valuesKey = `${paramsKey}|${getParam(draft, 'shirt') && mode === 'desktop' ? audience : ''}`
  const [testValues, setTestValues] = useState<{ key: string; v: CalcValues } | null>(null)
  const values = useMemo(() => (testValues && testValues.key === valuesKey ? testValues.v : mode === 'desktop' && audience === 'site' ? siteValues(draft, defaultValues(draft, ix), ix) : defaultValues(draft, ix)), [testValues, valuesKey, mode, audience, draft, ix])

  // journal → «Відкрити» after a failed switch: show the errors right away
  const askValidate = search.get('validate') === '1'
  useEffect(() => {
    if (!askValidate || isNew) return
    let alive = true
    void validateProduct(initial.id).then((v) => alive && setValidation(v))
    return () => {
      alive = false
    }
  }, [askValidate, isNew, initial.id])

  // ---- unsaved changes guard
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && !leaving.current && currentLocation.pathname !== nextLocation.pathname)
  useEffect(() => {
    if (!dirty) return
    const h = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', h)
    return () => window.removeEventListener('beforeunload', h)
  }, [dirty])

  const patch = (p: Partial<ProductDetail>) => setDraft((d) => ({ ...d, ...p }))

  // ---- template: fills params, code and tech; before the first save only
  const touched = (() => {
    if (!template) return false
    return JSON.stringify([draft.params, draft.calculation, draft.tech]) !== JSON.stringify([template.params, template.calculation, template.tech])
  })()
  const applyTemplate = (key: TemplateKey) => {
    const t = templates.find((x) => x.key === key)
    if (!t) return
    setDraft((d) => ({ ...d, templateKey: key, params: structuredClone(t.params), calculation: structuredClone(t.calculation), tech: structuredClone(t.tech), view: structuredClone(t.view) }))
    setTestValues(null)
    setValidation(null)
  }
  const chooseTemplate = (key: TemplateKey) => {
    if (key === draft.templateKey) return
    if (touched) setAskTemplate(key)
    else applyTemplate(key)
  }

  /** an empty param for «+ Додати параметр»: from the product's template first, then from the others */
  const blank = (type: ParamType): Param | null => {
    const own = template?.params.find((p) => p.type === type)
    const any = own ?? templates.flatMap((t) => t.params).find((p) => p.type === type)
    return any ? structuredClone(any) : null
  }

  const refresh = () => qc.invalidateQueries({ queryKey: productKeys.all })

  const save = async () => {
    setBusy(true)
    const { imageUrl, ...product } = draft
    try {
      if (isNew) {
        const r = await createProduct(toInput(product))
        toast.success(`«${r.product.name}» створено`, { description: 'Виріб збережено як чернетку' })
        void refresh()
        leaving.current = true
        navigate(`/catalog/constructor/${r.product.id}?tab=${tab}`, { replace: true })
        return
      }
      const r = await saveProduct(product)
      const saved = { ...r.product, imageUrl: r.product.imageUrl ?? imageUrl }
      setBase(saved)
      setDraft(structuredClone(saved))
      qc.setQueryData(productKeys.one(saved.id), saved)
      void refresh()
      const v = r.validation
      if (v?.errors.length) {
        setValidation(v)
        toast.error(errorsTitle(v.errors.length), { description: base?.status === 'enabled' ? 'Зміни збережено, виріб вимкнено' : 'Зміни збережено, стан виробу не змінено' })
      } else {
        setValidation(v?.warnings.length ? v : null)
        toast.success('Виріб збережено', { description: 'Зміни не впливають на вже створені замовлення' })
      }
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        setNameError(e.detail)
        setTab('main')
      }
      toast.error('Не вдалося зберегти', { description: e instanceof ApiError ? e.detail : undefined })
    } finally {
      setBusy(false)
    }
  }

  const cancel = () => {
    if (isNew || !dirty) return navigate('/catalog/constructor')
    setDraft(structuredClone(base))
    setNameError(null)
  }

  const duplicate = async () => {
    try {
      const c = await duplicateProduct(base.id)
      void refresh()
      toast.success(`Створено «${c.name}»`, { description: 'Копія — чернетка' })
      navigate(`/catalog/constructor/${c.id}`)
    } catch (e) {
      toast.error('Не вдалося дублювати', { description: e instanceof ApiError ? e.detail : undefined })
    }
  }

  // ---- validation links: the param panel or the code line
  const jump = (issue: Issue) => {
    setTab(issue.tab)
    if (issue.paramType) {
      setHighlight(issue.paramType)
      if (draft.params.some((p) => p.type === issue.paramType)) setOpenParam(issue.paramType)
    }
    if (issue.line) setGotoLine((g) => ({ line: issue.line!, n: (g?.n ?? 0) + 1 }))
  }
  const errors = validation?.errors ?? []
  const warnings = validation?.warnings ?? []
  const errorTypes = errors.flatMap((e) => (e.paramType ? [e.paramType] : []))

  const panelParam = openParam ? (draft.params.find((p) => p.type === openParam) ?? null) : null

  return (
    <>
      {/* ---- action row: only the status badge, the status itself is changed in «Основне» */}
      <div className="flex min-h-9 flex-none flex-wrap items-center gap-2">
        <Button onClick={save} disabled={!canSave}>
          {busy ? <LoaderCircle className="animate-spin" /> : <Check />}
          {busy ? 'Зберігаємо…' : 'Зберегти'}
        </Button>
        <Button variant="ghost" disabled={busy} onClick={cancel}>
          Скасувати
        </Button>
        <div role="radiogroup" aria-label="Режим редактора" className="ml-2 inline-flex h-9 items-center gap-0.5 rounded-lg bg-muted p-[3px]">
          <ModeButton on={mode === 'constructor'} icon={SlidersHorizontal} label="Конструктор" onClick={() => setParam('mode', null)} />
          <ModeButton on={mode === 'desktop'} icon={Columns3} label="Десктоп" disabled={!hasTemplate} onClick={() => setParam('mode', 'desktop')} />
          <ModeButton icon={Smartphone} label="Мобільний" disabled title="Режим «Мобільний» ще в роботі" />
        </div>
        {mode === 'desktop' && (
          <div role="radiogroup" aria-label="Вигляд калькулятора" className="ml-2 inline-flex h-9 items-center gap-0.5 rounded-lg bg-muted p-[3px]">
            <ModeButton on={audience === 'admin'} label="Адмінка" onClick={() => setParam('view', null)} />
            <ModeButton on={audience === 'site'} label="Сайт" onClick={() => setParam('view', 'site')} />
          </div>
        )}
        <span className="ml-4">
          <StatusPill s={base.status} />
        </span>
        <div className="ml-auto flex items-center gap-1">
          <Button variant="ghost" size="icon" aria-label="Дублювати виріб" title="Дублювати виріб" disabled={isNew || busy} onClick={duplicate}>
            <Copy />
          </Button>
          <Button variant="ghost" size="icon" aria-label="Хронологія змін" title="Хронологія змін" disabled={isNew} onClick={() => setHistory(true)}>
            <History />
          </Button>
        </div>
      </div>

      {mode === 'desktop' ? (
        <DesktopView product={draft} ix={ix} audience={audience} values={values} onChange={(v) => setTestValues({ key: valuesKey, v })} />
      ) : (
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pb-6">
        {!isNew && (
          <div className="flex items-center gap-3">
            <span className="grid size-7 flex-none place-items-center overflow-hidden rounded-lg bg-primary/12 text-primary">{draft.imageUrl ? <img src={draft.imageUrl} alt="" className="size-full object-cover" /> : <ProductGlyph icon={draft.icon} template={draft.templateKey} className="size-4" />}</span>
            <div className="flex min-w-0 flex-col">
              <span className="truncate text-base leading-6 font-semibold">{draft.name || base.name}</span>
              <span className="text-xs text-muted-foreground">
                Шаблон «{template?.name ?? '—'}» · змінено {format(new Date(base.updatedAt), 'dd.MM')} {base.updatedBy}
              </span>
            </div>
          </div>
        )}

        <div role="tablist" aria-label="Вкладки редактора" className="flex h-9 flex-none items-center gap-0.5 rounded-lg bg-muted p-[3px]">
          {TABS.map((t) => {
            const on = tab === t.key
            const off = t.key !== 'main' && !hasTemplate
            return (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={on}
                disabled={off}
                onClick={() => setTab(t.key)}
                className={cn('inline-flex h-[30px] items-center gap-1.5 rounded-md border-none px-3 text-[13px] font-medium', on ? 'bg-background text-foreground shadow-xs' : 'bg-transparent text-muted-foreground', off ? 'cursor-default opacity-50' : 'cursor-pointer hover:text-foreground')}
              >
                {t.label}
                {t.key === 'params' && hasTemplate && <span className="num text-[12px] text-foreground">{draft.params.length}</span>}
              </button>
            )
          })}
        </div>

        {(errors.length > 0 || warnings.length > 0) && <ValidationBanner errors={errors} warnings={warnings} onJump={jump} />}

        {tab === 'main' && (
          <MainTab
            draft={draft}
            isNew={isNew}
            imageUrl={draft.imageUrl}
            templates={templates}
            categories={categories}
            onChange={(p: Partial<Product>) => {
              if ('name' in p || 'categoryId' in p) setNameError(null)
              patch(p)
            }}
            onImage={(img) => patch({ imageId: img?.id ?? null, imageUrl: img?.url ?? null })}
            onTemplate={chooseTemplate}
            nameError={nameError}
          />
        )}
        {tab === 'params' && (
          <ParamsTab
            product={draft}
            ix={ix}
            onChange={(params) => patch({ params })}
            onOpen={(t) => {
              setHighlight(null)
              setOpenParam(t)
            }}
            blank={blank}
            highlight={highlight}
            errorTypes={errorTypes}
          />
        )}
        {tab === 'calc' && (
          <Suspense fallback={<Skeleton className="h-[560px]" />}>
            <CalcTab product={draft} ix={ix} template={template} values={values} onValues={(v) => setTestValues({ key: valuesKey, v })} onChange={(calculation) => patch({ calculation })} gotoLine={gotoLine} />
          </Suspense>
        )}
        {tab === 'tech' && <TechTab product={draft} ix={ix} onChange={(tech) => patch({ tech })} />}
      </div>
      )}

      <ParamPanel
        param={tab === 'params' ? panelParam : null}
        product={draft}
        ix={ix}
        onApply={(p) => {
          patch({ params: replaceParam(draft.params, p) })
          setOpenParam(null)
        }}
        onClose={() => setOpenParam(null)}
      />

      <ProductHistory product={history ? base : null} onClose={() => setHistory(false)} />

      <Dialog open={askTemplate !== null} onOpenChange={(v) => !v && setAskTemplate(null)}>
        <DialogContent className="w-[440px] sm:max-w-[440px]" showCloseButton={false}>
          <DialogTitle className="text-xl leading-7">Замінити параметри й код?</DialogTitle>
          <DialogDescription>Параметри, код розрахунку й тех. вимоги буде замінено значеннями шаблону «{templates.find((t) => t.key === askTemplate)?.name}». Ваші зміни буде втрачено.</DialogDescription>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setAskTemplate(null)} autoFocus>
              Скасувати
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                if (askTemplate) applyTemplate(askTemplate)
                setAskTemplate(null)
              }}
            >
              Замінити
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={blocker.state === 'blocked'} onOpenChange={(v) => !v && blocker.reset?.()}>
        <DialogContent className="w-[440px] sm:max-w-[440px]" showCloseButton={false}>
          <DialogTitle className="text-xl leading-7">Вийти без збереження?</DialogTitle>
          <DialogDescription>Зміни виробу «{draft.name.trim() || 'новий виріб'}» буде втрачено.</DialogDescription>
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

function ModeButton({ on = false, icon: Icon, label, title, disabled, onClick }: { on?: boolean; icon?: typeof Check; label: string; title?: string; disabled?: boolean; onClick?: () => void }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={on}
      disabled={disabled}
      title={title}
      onClick={onClick}
      className={cn('inline-flex h-[30px] items-center gap-1.5 rounded-md border-none px-3 text-[13px] font-medium [&_svg]:size-4', on ? 'bg-background text-foreground shadow-xs' : 'bg-transparent text-muted-foreground', disabled ? 'cursor-default opacity-60' : 'cursor-pointer hover:text-foreground')}
    >
      {Icon && <Icon />}
      {label}
    </button>
  )
}

/** Cnst-Desk*: the calculator of the unsaved product; the cart and order buttons do nothing here */
function DesktopView({ product, ix, audience, values, onChange }: { product: ProductDetail; ix: SourceIndex; audience: Audience; values: CalcValues; onChange: (v: CalcValues) => void }) {
  const calc = useCalculation(product.id, values, audience, product)
  const [runsOpen, setRunsOpen] = useState(false)
  const goods = product.templateKey === 'tshirt' || product.templateKey === 'cup' || product.templateKey === 'canvas'
  return (
    <div className="min-h-0 flex-1 overflow-y-auto pb-6">
      <section aria-label="Калькулятор" className="overflow-hidden rounded-lg border bg-card">
        <CalcView
          product={product}
          ix={ix}
          values={values}
          onChange={onChange}
          calc={calc.data}
          pending={calc.pending}
          error={calc.isError ? 'Не вдалося порахувати' : null}
          audience={audience}
          onMultiRun={() => setRunsOpen(true)}
          cart={
            <Button type="button" aria-disabled title="Працює на сайті">
              Додати в кошик
            </Button>
          }
          actions={
            audience === 'site' ? (
              <Button type="button" variant={goods ? 'outline' : 'default'} className={cn(goods && 'px-[13px]')} aria-disabled title="Працює на сайті">
                <Upload />
                Завантажити макет
              </Button>
            ) : (
              <Button type="button" aria-disabled title="Працює в замовленні">
                <Plus />
                Додати в замовлення
              </Button>
            )
          }
        />
      </section>
      <MultiRunDialog key={audience} open={runsOpen} onOpenChange={setRunsOpen} product={product} ix={ix} values={values} onPick={onChange} audience={audience} unsaved />
    </div>
  )
}

/** Cnst-Validate: errors are links (param panel / code line); warnings do not block */
function ValidationBanner({ errors, warnings, onJump }: { errors: Issue[]; warnings: Issue[]; onJump: (i: Issue) => void }) {
  if (!errors.length)
    return (
      <div className="flex flex-col gap-1 rounded-lg border border-warning/30 bg-warning-soft px-4 py-3 text-sm text-warning">
        {warnings.map((w) => (
          <span key={w.text} className="inline-flex items-center gap-1.5">
            <TriangleAlert className="size-4 flex-none" />
            Попередження: {w.text}
          </span>
        ))}
      </div>
    )
  return (
    <div role="alert" className="flex items-start gap-2.5 rounded-lg border border-destructive/30 bg-destructive/8 px-4 py-3 text-sm text-destructive">
      <CircleAlert className="mt-0.5 size-4 flex-none" />
      <div className="flex min-w-0 flex-col gap-1">
        <b className="font-semibold">{errorsTitle(errors.length)}</b>
        {errors.map((e) => (
          <button key={e.text} type="button" onClick={() => onJump(e)} className="cursor-pointer border-none bg-transparent p-0 text-left text-destructive underline-offset-2 hover:underline">
            {e.text}
          </button>
        ))}
        {warnings.length > 0 && (
          <span className="inline-flex items-start gap-1 text-warning">
            <TriangleAlert className="mt-0.5 size-4 flex-none" />
            Попередження: {warnings.map((w) => w.text).join(' · ')}
          </span>
        )}
      </div>
    </div>
  )
}
