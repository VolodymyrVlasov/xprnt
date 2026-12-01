import { Database, Info, Plus, Star, X } from 'lucide-react'
import { useState } from 'react'

import { Segmented } from '@/components/shared/Segmented'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { Switch } from '@/components/ui/switch'
import { StockBadge } from '@/features/calculator/ParamsForm'
import { COAT_NONE, materialOptions, PARAM_LABEL, techsInMaterials } from '@/lib/catalog'
import { cn } from '@/lib/utils'
import type { CatalogProduct, ChoiceParam, Nomenclature, ProductParam } from '@/types/catalog'

const Sec = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section className="flex flex-col gap-3 border-b px-5 pt-4 pb-5 last:border-b-0">
    <h3 className="anno m-0">{title}</h3>
    {children}
  </section>
)

const Num = ({ label, value, onChange }: { label: string; value: number | null; onChange: (v: number | null) => void }) => (
  <label className="flex flex-col gap-1.5">
    <span className="text-[13px] font-medium">{label}</span>
    <Input value={value ?? ''} inputMode="numeric" className="num" onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value.replace(/\D/g, '')) || 0)} />
  </label>
)

function Tag({ children, onRemove, dflt, onStar, mute }: { children: React.ReactNode; onRemove?: () => void; dflt?: boolean; onStar?: () => void; mute?: boolean }) {
  return (
    <span className={cn('inline-flex h-7 items-center gap-1 rounded-md border bg-background pr-1 pl-2 text-xs whitespace-nowrap', !mute && 'border-primary/40 bg-primary/6', mute && 'text-muted-foreground opacity-60')}>
      {onStar && (
        <button type="button" title="Зробити за замовчуванням" aria-label="За замовчуванням" onClick={onStar} className={cn('grid size-4 cursor-pointer place-items-center border-none bg-transparent p-0', dflt ? 'text-warning' : 'text-muted-foreground')}>
          <Star className={cn('size-3', dflt && 'fill-current')} />
        </button>
      )}
      {children}
      {dflt && <span className="rounded-sm bg-muted px-1 text-[10px] text-muted-foreground">за замовч.</span>}
      {onRemove && (
        <button type="button" aria-label="Прибрати" onClick={onRemove} className="grid size-5 cursor-pointer place-items-center rounded-sm border-none bg-transparent p-0 text-muted-foreground hover:bg-accent">
          <X className="size-3" />
        </button>
      )}
    </span>
  )
}

/**
 * Right sidebar of a parameter (Cnst-P-Size, P-Material, P-Print, P-Post): 460 px over the editor.
 * Edits a local copy; «Застосувати» writes it into the product draft.
 */
export function ParamPanel({
  product,
  nom,
  param,
  onApply,
  onClose,
}: {
  product: CatalogProduct
  nom: Nomenclature
  param: ProductParam | null
  /** replace one or several parameters (cut + post are edited together) */
  onApply: (params: ProductParam[]) => void
  onClose: () => void
}) {
  return (
    <Sheet open={Boolean(param)} onOpenChange={(v) => !v && onClose()}>
      <SheetContent side="right" showCloseButton={false} className="w-[460px] gap-0 p-0 sm:max-w-[460px]">
        {param && <PanelBody key={param.id} product={product} nom={nom} param={param} onApply={onApply} onClose={onClose} />}
      </SheetContent>
    </Sheet>
  )
}

function PanelBody({ product, nom, param, onApply, onClose }: { product: CatalogProduct; nom: Nomenclature; param: ProductParam; onApply: (p: ProductParam[]) => void; onClose: () => void }) {
  // cut and post share one panel («Порізка і постобробка»)
  const pair = param.type === 'cut' || param.type === 'post'
  const printPair = param.type === 'print' || param.type === 'chroma'
  const [local, setLocal] = useState<ProductParam[]>(() => {
    const group = pair ? ['cut', 'post'] : printPair ? ['print', 'chroma'] : null
    return group ? product.params.filter((p) => group.includes(p.type)).map((p) => structuredClone(p)) : [structuredClone(param)]
  })
  const upd = (id: string, patch: Partial<ProductParam>) => setLocal((xs) => xs.map((x) => (x.id === id ? ({ ...x, ...patch } as ProductParam) : x)))
  // the panel previews with the edited copy
  const draft: CatalogProduct = { ...product, params: product.params.map((p) => local.find((l) => l.id === p.id) ?? p) }
  const title = pair ? 'Порізка і постобробка' : printPair ? 'Технологія друку і колірність' : PARAM_LABEL[param.type]

  return (
    <>
      <div className="flex h-14 flex-none items-center gap-2 border-b pr-3 pl-5">
        <div className="flex min-w-0 flex-1 flex-col">
          <SheetDescription className="text-xs leading-[14px]">Параметр · {product.name}</SheetDescription>
          <SheetTitle className="text-[15px] leading-5">{title}</SheetTitle>
        </div>
        <Button variant="ghost" size="icon-sm" aria-label="Закрити панель" onClick={onClose}>
          <X />
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto text-sm">
        {local.map((p) => {
          switch (p.type) {
            case 'size':
              return <SizeBody key={p.id} p={p} bleed={product.tech.bleed} upd={(x) => upd(p.id, x)} />
            case 'material':
              return <MaterialBody key={p.id} p={p} draft={draft} nom={nom} upd={(x) => upd(p.id, x)} />
            case 'chroma':
              // rendered together with «print» below (or alone when the product has no print parameter)
              return local.some((x) => x.type === 'print') ? null : <PrintBody key={p.id} draft={draft} nom={nom} setParams={(_, chroma) => chroma && setLocal([chroma])} />
            case 'print':
              return <PrintBody key={p.id} draft={draft} nom={nom} setParams={(print, chroma) => setLocal([print, chroma].filter(Boolean) as ProductParam[])} />
            case 'cut':
              return <CutBody key={p.id} p={p} nom={nom} upd={(x) => upd(p.id, x)} />
            case 'post':
              return <PostBody key={p.id} p={p} draft={draft} nom={nom} upd={(x) => upd(p.id, x)} />
            case 'coating':
              return <CoatingBody key={p.id} p={p} nom={nom} upd={(x) => upd(p.id, x)} />
            case 'qty':
              return (
                <Sec key={p.id} title="Пороги кількості">
                  <ChipList values={p.presets} onChange={(presets) => upd(p.id, { presets, defaultQty: presets.includes(p.defaultQty) ? p.defaultQty : (presets[0] ?? 1) })} dflt={p.defaultQty} onDefault={(defaultQty) => upd(p.id, { defaultQty })} />
                  <div className="grid grid-cols-2 gap-3">
                    <Num label="Мін. кількість" value={p.min} onChange={(v) => upd(p.id, { min: v ?? 1 })} />
                    <Num label="Крок" value={p.step} onChange={(v) => upd(p.id, { step: v ?? 1 })} />
                  </div>
                  <span className="text-xs text-muted-foreground">У калькуляторі — сегменти з порогами й «Своя».</span>
                </Sec>
              )
            case 'sets':
              return (
                <Sec key={p.id} title="Комплекти">
                  <div className="grid grid-cols-2 gap-3">
                    <Num label="Мін" value={p.min} onChange={(v) => upd(p.id, { min: v ?? 1 })} />
                    <Num label="Макс" value={p.max} onChange={(v) => upd(p.id, { max: v ?? 1 })} />
                  </div>
                  <span className="text-xs text-muted-foreground">Різні макети в одному тиражі; кожен комплект — своя приладка. Кількість файлів у кроці «Макети» = комплекти.</span>
                </Sec>
              )
            case 'pages':
              return (
                <Sec key={p.id} title="Кількість сторінок">
                  <ChipList values={p.presets} onChange={(presets) => upd(p.id, { presets })} dflt={p.defaultPages} onDefault={(defaultPages) => upd(p.id, { defaultPages })} />
                  <span className="text-xs text-muted-foreground">Кратно 4 (розворот).</span>
                </Sec>
              )
          }
        })}
      </div>
      <div className="flex flex-none items-center justify-end gap-2 border-t px-6 py-4">
        <Button variant="ghost" onClick={onClose}>
          Скасувати
        </Button>
        <Button onClick={() => onApply(local)}>Застосувати</Button>
      </div>
    </>
  )
}

function ChipList({ values, onChange, dflt, onDefault }: { values: number[]; onChange: (v: number[]) => void; dflt: number; onDefault: (v: number) => void }) {
  const [v, setV] = useState('')
  const add = () => {
    const n = Number(v.replace(/\D/g, ''))
    if (n > 0 && !values.includes(n)) onChange([...values, n].sort((a, b) => a - b))
    setV('')
  }
  return (
    <>
      <div className="flex flex-wrap gap-1.5">
        {values.map((n) => (
          <Tag key={n} dflt={n === dflt} onStar={() => onDefault(n)} onRemove={() => onChange(values.filter((x) => x !== n))}>
            <span className="num">{n}</span>
          </Tag>
        ))}
      </div>
      <div className="flex gap-2">
        <Input value={v} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} placeholder="Додати значення · Enter" className="h-8" />
        <Button variant="outline" size="sm" onClick={add}>
          <Plus />
          Додати
        </Button>
      </div>
    </>
  )
}

// ---------------------------------------------------------------- Розмір

function SizeBody({ p, bleed, upd }: { p: Extract<ProductParam, { type: 'size' }>; bleed: number | null; upd: (x: Partial<ProductParam>) => void }) {
  const [v, setV] = useState('')
  const circle = p.shape === 'circle'
  const add = () => {
    const nums = v.split(/[×x*\s]+/i).map((s) => Number(s.replace(',', '.'))).filter((n) => n > 0)
    const size = circle ? nums.slice(0, 1) : nums.length === 1 ? [nums[0], nums[0]] : nums.slice(0, 2)
    if (size.length && !p.frequent.some((f) => f.join('x') === size.join('x'))) upd({ frequent: [...p.frequent, size] })
    setV('')
  }
  const label = (f: number[]) => (circle ? `Ø ${f[0]}` : `${f[0]} × ${f[1]}`)
  return (
    <>
      <Sec title="Форма виробу">
        <Segmented
          ariaLabel="Форма виробу"
          value={p.shape}
          onChange={(shape) => upd({ shape, frequent: shape === p.shape ? p.frequent : [], defaultIdx: 0 })}
          className="w-full [&>button]:flex-1 [&>button]:justify-center"
          options={[
            { value: 'circle', label: 'Коло / овал' },
            { value: 'rect', label: 'Прямокутник' },
            { value: 'contour', label: 'За контуром' },
          ]}
        />
        {p.shape === 'contour' && <span className="text-xs text-muted-foreground">Розмір визначає префлайт з контуру порізки; у калькуляторі вводиться габарит.</span>}
      </Sec>
      <Sec title="Поле вводу">
        {circle && (
          <Segmented
            ariaLabel="Поле вводу"
            value={p.input}
            onChange={(input) => upd({ input })}
            className="w-full [&>button]:flex-1 [&>button]:justify-center"
            options={[
              { value: 'diameter', label: 'Діаметр' },
              { value: 'radius', label: 'Радіус' },
            ]}
          />
        )}
        <div className="grid grid-cols-3 gap-3">
          <Num label="Мін, мм" value={p.min} onChange={(min) => upd({ min })} />
          <Num label="Макс, мм" value={p.max} onChange={(max) => upd({ max })} />
          <Num label="Крок, мм" value={p.step} onChange={(step) => upd({ step: step ?? 1 })} />
        </div>
        <span className="text-xs text-muted-foreground">{bleed ? `Вилет ${bleed} мм додається автоматично (тех. вимоги)` : 'Вилет задається у вкладці «Тех. вимоги»'}</span>
      </Sec>
      <Sec title="Часті розміри">
        <div className="flex flex-wrap gap-1.5">
          {p.frequent.map((f, i) => (
            <Tag key={f.join('x')} dflt={i === p.defaultIdx} onStar={() => upd({ defaultIdx: i })} onRemove={() => upd({ frequent: p.frequent.filter((_, j) => j !== i), defaultIdx: 0 })}>
              <span className="num">{label(f)}</span>
            </Tag>
          ))}
          {!p.frequent.length && <span className="text-xs text-muted-foreground">Ще немає — додайте нижче</span>}
        </div>
        <div className="flex gap-2">
          <div className="relative flex flex-1 items-center">
            <span className="absolute left-2.5 text-xs text-muted-foreground">{circle ? 'Ø' : 'Ш×В'}</span>
            <Input value={v} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} placeholder="Додати розмір, мм · Enter" aria-label="Додати розмір" className="h-8 pl-10" />
          </div>
          <Button variant="outline" size="sm" onClick={add}>
            <Plus />
            Додати
          </Button>
        </div>
        <span className="text-xs text-muted-foreground">Показуються в калькуляторі під полем вводу; ★ — за замовчуванням</span>
      </Sec>
      <Sec title="Так виглядатиме в калькуляторі">
        <div className="flex flex-col gap-1.5 rounded-[10px] border bg-card p-3.5">
          <span className="text-xs text-muted-foreground">Розмір</span>
          <div className="flex items-center gap-2">
            {circle && <span className="rounded-sm bg-muted px-1.5 text-xs">{p.input === 'radius' ? 'R' : 'Ø'}</span>}
            <span className="num rounded-md border px-2.5 py-1">{p.frequent[p.defaultIdx]?.[0] ?? '—'}</span>
            {!circle && (
              <>
                ×<span className="num rounded-md border px-2.5 py-1">{p.frequent[p.defaultIdx]?.[1] ?? '—'}</span>
              </>
            )}
            <span className="text-xs text-muted-foreground">мм</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {p.frequent.map((f, i) => (
              <span key={f.join('x')} className={cn('num h-7 rounded-full border px-2.5 text-xs leading-7', i === p.defaultIdx && 'border-primary bg-primary text-primary-foreground')}>
                {label(f)}
              </span>
            ))}
          </div>
        </div>
      </Sec>
    </>
  )
}

// ---------------------------------------------------------------- Матеріал

function MaterialBody({ p, draft, nom, upd }: { p: Extract<ProductParam, { type: 'material' }>; draft: CatalogProduct; nom: Nomenclature; upd: (x: Partial<ProductParam>) => void }) {
  const mats = materialOptions(draft, nom)
  const free = nom.groups.filter((g) => !p.groups.includes(g))
  return (
    <>
      <Sec title="Групи номенклатури">
        <div className="flex flex-wrap items-center gap-1.5">
          {p.groups.map((g) => (
            <Tag key={g} onRemove={() => upd({ groups: p.groups.filter((x) => x !== g) })}>
              {g}
            </Tag>
          ))}
          <DropdownMenu>
            <DropdownMenuTrigger className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border bg-background px-2.5 text-xs font-medium">
              <Plus className="size-3.5" />
              група
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              {free.map((g) => (
                <DropdownMenuItem key={g} onSelect={() => upd({ groups: [...p.groups, g] })}>
                  {g}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </Sec>
      <Sec title="Умови відбору">
        {p.conditions.map((c, i) => (
          <div key={i} className="grid grid-cols-[1.4fr_0.6fr_1fr_auto] items-center gap-1.5">
            <span className="rounded-md border px-2.5 py-1.5 text-[13px]">Товщина, мкм</span>
            <Select value={c.op} onValueChange={(op) => upd({ conditions: p.conditions.map((x, j) => (j === i ? { ...x, op: op as '>=' | '<=' } : x)) })}>
              <SelectTrigger size="sm" aria-label="Оператор">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value=">=">≥</SelectItem>
                <SelectItem value="<=">≤</SelectItem>
              </SelectContent>
            </Select>
            <Input value={c.value} inputMode="numeric" aria-label="Значення" className="h-8" onChange={(e) => upd({ conditions: p.conditions.map((x, j) => (j === i ? { ...x, value: Number(e.target.value) || 0 } : x)) })} />
            <Button variant="ghost" size="icon-sm" aria-label="Прибрати умову" onClick={() => upd({ conditions: p.conditions.filter((_, j) => j !== i) })}>
              <X />
            </Button>
          </div>
        ))}
        <Button variant="ghost" size="sm" className="self-start" onClick={() => upd({ conditions: [...p.conditions, { field: 'thickness', op: '>=', value: 60 }] })}>
          <Plus />
          Умова
        </Button>
      </Sec>
      <Sec title="Наявність">
        <label className="flex items-center justify-between gap-3 text-[13px]">
          <span className="flex flex-col">
            <span>Лише в наявності</span>
            <span className="text-xs text-muted-foreground">відсутні не показуються в калькуляторі</span>
          </span>
          <Switch checked={p.inStockOnly} onCheckedChange={(inStockOnly) => upd({ inStockOnly })} aria-label="Лише в наявності" />
        </label>
        <label className="flex items-center justify-between gap-3 text-[13px]">
          <span className="flex flex-col">
            <span>Показувати залишок</span>
            <span className="text-xs text-muted-foreground">«є / мало» поруч із назвою</span>
          </span>
          <Switch checked={p.showStock} onCheckedChange={(showStock) => upd({ showStock })} aria-label="Показувати залишок" />
        </label>
      </Sec>
      <Sec title="Поведінка">
        <label className="flex flex-col gap-1.5">
          <span className="text-[13px] font-medium">За замовчуванням</span>
          <Select value={p.defaultId ?? undefined} onValueChange={(defaultId) => upd({ defaultId })} disabled={!mats.length}>
            <SelectTrigger className="w-full" aria-label="Матеріал за замовчуванням">
              <SelectValue placeholder="—" />
            </SelectTrigger>
            <SelectContent>
              {mats.map((m) => (
                <SelectItem key={m.material.id} value={m.material.id}>
                  {m.material.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>
        <label className="flex items-center justify-between text-[13px]">
          Обовʼязковий
          <Switch checked disabled aria-label="Обовʼязковий" />
        </label>
      </Sec>
      <div className="mx-5 my-3 flex items-start gap-2.5 rounded-lg bg-info-soft px-4 py-3 text-info">
        <Info className="mt-0.5 size-4 flex-none" />
        <span>Технології друку, колірність і покриття беруться з полів кожного матеріалу.</span>
      </div>
      <Sec title={`Значення з бази зараз · ${mats.length} (${mats.filter((m) => m.material.stock > 0).length} у наявності)`}>
        <div className="overflow-hidden rounded-lg border">
          {mats.map(({ material: m, visible }) => (
            <div key={m.id} className={cn('grid grid-cols-[1fr_auto_auto] items-center gap-2.5 border-b px-2.5 py-[7px] text-[13px] last:border-b-0', !visible && 'opacity-55')}>
              <span className="truncate">{m.name}</span>
              <span className="text-xs text-muted-foreground">{m.group.split(' ')[0]}</span>
              <StockBadge m={m} />
            </div>
          ))}
          {!mats.length && <div className="px-2.5 py-2 text-[13px] text-muted-foreground">Виберіть групи номенклатури</div>}
        </div>
      </Sec>
    </>
  )
}

// ---------------------------------------------------------------- Друк + колірність

function PrintBody({ draft, nom, setParams }: { draft: CatalogProduct; nom: Nomenclature; setParams: (print: ProductParam | null, chroma: ProductParam | null) => void }) {
  const print = draft.params.find((x) => x.type === 'print') as Extract<ProductParam, { type: 'print' }> | undefined
  const chroma = draft.params.find((x) => x.type === 'chroma') as Extract<ProductParam, { type: 'chroma' }> | undefined
  const techs = techsInMaterials(draft, nom)
  const commit = (pr = print, ch = chroma) => setParams(pr ?? null, ch ?? null)
  return (
    <>
      <div className="mx-5 my-3 flex items-start gap-2.5 rounded-lg bg-info-soft px-4 py-3 text-info">
        <Database className="mt-0.5 size-4 flex-none" />
        <span>Перелік сформовано з полів матеріалів, вибраних у параметрі «Матеріал». Значення за замовчуванням задаються в номенклатурі.</span>
      </div>
      <Sec title="Технології друку й колірність">
        {!techs.length && <span className="text-[13px] text-muted-foreground">Спершу виберіть групи матеріалів.</span>}
        {techs.map((t) => {
          const off = print?.disabled.includes(t.tech.id)
          return (
            <div key={t.tech.id} className={cn('flex flex-col gap-2 rounded-lg border p-3', off && 'opacity-60')}>
              <div className="flex items-center justify-between gap-3">
                <span className="flex flex-col">
                  <span>
                    {t.tech.name}
                    {t.defaultIn > 0 && <span className="ml-1.5 rounded-sm bg-muted px-1 text-[10px] text-muted-foreground">за замовч. у номенклатурі</span>}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {t.count} з {t.total} матеріалів
                  </span>
                </span>
                {print && (
                  <Switch
                    checked={!off}
                    aria-label={t.tech.name}
                    onCheckedChange={(v) => commit({ ...print, disabled: v ? print.disabled.filter((x) => x !== t.tech.id) : [...print.disabled, t.tech.id] })}
                  />
                )}
              </div>
              {chroma && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs text-muted-foreground">Колірність:</span>
                  {t.chromas.map((c) => {
                    const key = `${t.tech.id}:${c}`
                    const cOff = chroma.disabled.includes(key)
                    return (
                      <button
                        key={c}
                        type="button"
                        aria-pressed={!cOff}
                        title={cOff ? 'Увімкнути для виробу' : 'Вимкнути для виробу'}
                        onClick={() => commit(print, { ...chroma, disabled: cOff ? chroma.disabled.filter((x) => x !== key) : [...chroma.disabled, key] })}
                        className={cn('num h-6 cursor-pointer rounded-md border px-2 text-xs', cOff ? 'bg-background text-muted-foreground line-through' : 'border-primary/40 bg-primary/6')}
                      >
                        {c}
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
          )
        })}
      </Sec>
    </>
  )
}

// ---------------------------------------------------------------- Порізка / постобробка / покриття

function CutBody({ p, nom, upd }: { p: ChoiceParam; nom: Nomenclature; upd: (x: Partial<ProductParam>) => void }) {
  return (
    <Sec title="Порізка · одна, спадне меню">
      {nom.cuts.map((c) => {
        const allowed = p.allowed.includes(c.id)
        return (
          <div key={c.id} className="flex flex-col gap-2 border-b pb-2 last:border-b-0">
            <div className="flex items-center gap-2.5 text-[13px]">
              <input type="radio" name="cut-default" aria-label={`За замовчуванням: ${c.name}`} checked={p.defaultId === c.id} disabled={!allowed} onChange={() => upd({ defaultId: c.id })} />
              <span className="flex flex-1 flex-col">
                <span>
                  {c.name}
                  {p.defaultId === c.id && <span className="ml-1.5 rounded-sm bg-muted px-1 text-[10px] text-muted-foreground">за замовч.</span>}
                </span>
                {c.sub && <span className="text-xs text-muted-foreground">{c.sub}</span>}
              </span>
              <Switch
                checked={allowed}
                aria-label={c.name}
                onCheckedChange={(v) => {
                  const next = v ? [...p.allowed, c.id] : p.allowed.filter((x) => x !== c.id)
                  upd({ allowed: next, defaultId: next.includes(p.defaultId ?? '') ? p.defaultId : (next[0] ?? null) })
                }}
              />
            </div>
            {c.needsStamp && allowed && (
              <Select value={p.stampId ?? undefined} onValueChange={(stampId) => upd({ stampId })}>
                <SelectTrigger size="sm" className={cn('ml-6 w-[calc(100%-24px)]', !p.stampId && 'border-destructive')} aria-label="Штамп">
                  <SelectValue placeholder="Штамп з довідника — обовʼязково" />
                </SelectTrigger>
                <SelectContent>
                  {nom.stamps.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>
        )
      })}
    </Sec>
  )
}

function PostBody({ p, draft, nom, upd }: { p: Extract<ProductParam, { type: 'post' }>; draft: CatalogProduct; nom: Nomenclature; upd: (x: Partial<ProductParam>) => void }) {
  return (
    <Sec title="Постобробка · кілька на виріб">
      {nom.posts.map((o) => {
        const incompatible = Boolean(o.templates && !o.templates.includes(draft.templateId))
        const allowed = p.allowed.includes(o.id)
        return (
          <div key={o.id} className={cn('flex items-center gap-2.5 border-b pb-2 text-[13px] last:border-b-0', incompatible && 'opacity-55')}>
            <Checkbox
              checked={allowed}
              disabled={incompatible}
              aria-label={`Дозволити: ${o.name}`}
              onCheckedChange={(v) => upd({ allowed: v ? [...p.allowed, o.id] : p.allowed.filter((x) => x !== o.id), defaults: v ? p.defaults : p.defaults.filter((x) => x !== o.id) })}
            />
            <span className="flex flex-1 flex-col">
              <span>{o.name}</span>
              <span className="text-xs text-muted-foreground">{o.sub}</span>
            </span>
            {incompatible ? (
              <span className="text-xs text-muted-foreground">несумісно з шаблоном</span>
            ) : (
              allowed && (
                <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Checkbox checked={p.defaults.includes(o.id)} onCheckedChange={(v) => upd({ defaults: v ? [...p.defaults, o.id] : p.defaults.filter((x) => x !== o.id) })} />
                  за замовч.
                </label>
              )
            )}
          </div>
        )
      })}
      <span className="text-xs text-muted-foreground">У калькуляторі менеджер додає кілька операцій чипами «+ додати»; кількість (лінії, люверси) вводиться для кожної.</span>
    </Sec>
  )
}

function CoatingBody({ p, nom, upd }: { p: ChoiceParam; nom: Nomenclature; upd: (x: Partial<ProductParam>) => void }) {
  return (
    <Sec title="Покриття · спадне меню">
      {nom.coatings.map((c) => {
        const allowed = c.id === COAT_NONE || p.allowed.includes(c.id)
        return (
          <div key={c.id} className="flex items-center gap-2.5 border-b pb-2 text-[13px] last:border-b-0">
            <input type="radio" name="coat-default" aria-label={`За замовчуванням: ${c.name}`} checked={p.defaultId === c.id} disabled={!allowed} onChange={() => upd({ defaultId: c.id })} />
            <span className="flex flex-1 flex-col">
              <span>{c.name}</span>
              {c.sub && <span className="text-xs text-muted-foreground">{c.sub}</span>}
            </span>
            <Switch
              checked={allowed}
              disabled={c.id === COAT_NONE}
              aria-label={c.name}
              onCheckedChange={(v) => upd({ allowed: v ? [...p.allowed, c.id] : p.allowed.filter((x) => x !== c.id), defaultId: !v && p.defaultId === c.id ? COAT_NONE : p.defaultId })}
            />
          </div>
        )
      })}
      <span className="text-xs text-muted-foreground">Список у калькуляторі звужується до покриттів, сумісних з вибраним матеріалом.</span>
    </Sec>
  )
}
