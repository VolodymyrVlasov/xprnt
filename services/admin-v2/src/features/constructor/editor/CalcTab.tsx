import { BookOpen, Check, LoaderCircle, Plus, RotateCcw, Search, TriangleAlert, X } from 'lucide-react'
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { CalcError, type CalcIssue } from '@/lib/calculation'
import { parseCode } from '@/lib/calculation/interpreter'
import { formatInt, formatMoney } from '@/lib/format'
import { cn } from '@/lib/utils'

import { previewCalculation } from '../api'
import { valuesLabel } from '../model/inputs'
import type { SourceIndex } from '../model/sources'
import { extraNameError } from '../model/validate'
import type { CalcValues, Calculation, Example, Extra, Preview, Product, ProductTemplate } from '../types'
import type { CodeEditorHandle } from './code/CodeEditor'
import { declaredFields, lineValues } from './code/format'
import { codeHints, inputNames, refSections } from './code/reference'
import { parseNum } from './panels/num'
import { TestValues } from './TestValues'

const CodeEditor = lazy(() => import('./code/CodeEditor'))

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const nf = new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 2 })

function syntaxIssue(code: string): CalcIssue | null {
  try {
    parseCode(code)
    return null
  } catch (e) {
    return e instanceof CalcError ? { message: e.message, line: e.line || 1, column: e.column } : null
  }
}

/**
 * «Розрахунок» (Cnst-Formula*): the code on the left with «Додаткова номенклатура» under it;
 * «Контрольні приклади», «Тестові значення» and «Результат» on the right. The backend recalculates
 * 300 ms after the last change; a stale request is cancelled; while the code does not parse the last result stays.
 */
export function CalcTab({
  product,
  ix,
  template,
  values,
  onValues,
  onChange,
  gotoLine,
}: {
  product: Product
  ix: SourceIndex
  template: ProductTemplate | undefined
  values: CalcValues
  onValues: (v: CalcValues) => void
  onChange: (c: Calculation) => void
  gotoLine: { line: number; n: number } | null
}) {
  const calc = product.calculation
  const editor = useRef<CodeEditorHandle>(null)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [pending, setPending] = useState(false)
  const [refOpen, setRefOpen] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const syntax = useMemo(() => syntaxIssue(calc.code), [calc.code])

  const setCalc = (patch: Partial<Calculation>) => {
    const next = { ...calc, ...patch }
    onChange({ ...next, isDefault: Boolean(template) && next.code === template!.calculation.code && same(next.extras, template!.calculation.extras) })
  }

  // ---- preview: debounce 300 ms, cancel the stale request
  const payload = useMemo(() => ({ params: product.params, templateKey: product.templateKey, tech: product.tech, calculation: calc }), [product.params, product.templateKey, product.tech, calc])
  const key = JSON.stringify([payload, values])
  useEffect(() => {
    if (syntax) return
    const ctl = new AbortController()
    const timer = setTimeout(() => {
      setPending(true)
      previewCalculation(product.id, payload, values, ctl.signal)
        .then((p) => setPreview(p))
        .catch(() => undefined)
        .finally(() => !ctl.signal.aborted && setPending(false))
    }, 300)
    return () => {
      clearTimeout(timer)
      ctl.abort()
    }
    // the key covers payload and values
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, syntax, product.id])

  useEffect(() => {
    if (gotoLine) editor.current?.goto(gotoLine.line)
  }, [gotoLine])

  const error = syntax ?? preview?.errors[0] ?? null
  const values4lines = useMemo(() => (preview ? lineValues(calc.code, preview.lines, preview.units) : {}), [preview, calc.code])
  const resultFields = useMemo(() => (preview?.result ? Object.keys(preview.result) : declaredFields(calc.code)), [preview, calc.code])
  const hints = useMemo(() => codeHints(product, calc.extras), [product, calc.extras])
  const inputs = useMemo(() => inputNames(product, calc.extras), [product, calc.extras])
  const changed = Boolean(template) && !calc.isDefault
  const tplName = template?.name ?? ''

  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_460px] items-start gap-4">
      <div className="flex min-w-0 flex-col gap-4">
        <section className="flex h-[calc(100dvh-300px)] min-h-[520px] flex-col overflow-hidden rounded-lg border bg-card">
          <div className="flex h-12 flex-none items-center gap-1 border-b pr-2 pl-4">
            <h2 className="m-0 flex-1 text-sm font-semibold">Код розрахунку</h2>
            <Button variant="ghost" size="sm" onClick={() => setRefOpen(true)}>
              <BookOpen />
              Довідник
            </Button>
            <Button variant="ghost" size="sm" disabled={!changed} onClick={() => setConfirm(true)} title={changed ? undefined : 'Код не змінювали'}>
              <RotateCcw />
              Відновити за замовчуванням
            </Button>
          </div>
          <div className="min-h-0 flex-1">
            <Suspense fallback={<Skeleton className="m-4 h-[calc(100%-32px)]" />}>
              <CodeEditor ref={editor} value={calc.code} onChange={(code) => setCalc({ code })} values={values4lines} error={error ? { line: error.line, message: error.message } : null} hints={hints} resultFields={resultFields} inputNames={inputs} />
            </Suspense>
          </div>
        </section>
        <ExtrasCard ix={ix} extras={calc.extras} resultFields={preview?.result ? resultFields : null} onChange={(extras) => setCalc({ extras })} />
      </div>

      <div className="flex min-w-0 flex-col gap-4">
        <ExamplesCard product={product} ix={ix} preview={preview} broken={Boolean(error)} values={values} onLoad={onValues} onChange={(examples) => setCalc({ examples })} />
        <section className="rounded-lg border bg-card">
          <h2 className="m-0 flex h-12 items-center border-b px-4 text-sm font-semibold">Тестові значення</h2>
          <div className="p-4" style={{ '--field-bg': 'var(--card)' } as React.CSSProperties}>
            <TestValues product={product} ix={ix} values={values} onChange={onValues} />
          </div>
        </section>
        <ResultCard preview={preview} stale={Boolean(syntax)} failed={!syntax && Boolean(preview?.errors.length)} pending={pending} />
      </div>

      <RefSheet open={refOpen} onClose={() => setRefOpen(false)} product={product} extras={calc.extras} onInsert={(t) => editor.current?.insert(t)} />

      <Dialog open={confirm} onOpenChange={setConfirm}>
        <DialogContent className="w-[440px] sm:max-w-[440px]" showCloseButton={false}>
          <DialogTitle className="text-xl leading-7">Замінити код кодом шаблону «{tplName}»?</DialogTitle>
          <DialogDescription>Код і додаткова номенклатура цього виробу повернуться до шаблону. Контрольні приклади лишаться.</DialogDescription>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirm(false)} autoFocus>
              Скасувати
            </Button>
            <Button
              onClick={() => {
                if (template) onChange({ ...calc, code: template.calculation.code, extras: structuredClone(template.calculation.extras), isDefault: true })
                setConfirm(false)
              }}
            >
              Замінити
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

// ---------------------------------------------------------------- Додаткова номенклатура

function ExtrasCard({ ix, extras, resultFields, onChange }: { ix: SourceIndex; extras: Extra[]; resultFields: string[] | null; onChange: (e: Extra[]) => void }) {
  const patch = (i: number, p: Partial<Extra>) => onChange(extras.map((e, k) => (k === i ? { ...e, ...p } : e)))
  return (
    <section className="rounded-lg border bg-card">
      <div className="flex h-12 items-center border-b pr-2 pl-4">
        <h2 className="m-0 flex-1 text-sm font-semibold">Додаткова номенклатура</h2>
        <Button variant="ghost" size="sm" onClick={() => onChange([...extras, { name: '', itemId: null }])}>
          <Plus />
          Позиція
        </Button>
      </div>
      {!extras.length && <p className="m-0 py-6 text-center text-sm text-muted-foreground">Немає позицій</p>}
      {extras.map((e, i) => {
        const bad = e.name ? extraNameError(e.name, extras.filter((_, k) => k !== i).map((x) => x.name)) : 'Вкажіть імʼя змінної'
        const missing = !bad && resultFields !== null && !resultFields.includes(e.name)
        return (
          <div key={i} className={cn('flex items-start gap-2 border-b px-4 py-3 last:border-b-0', missing && 'bg-warning-soft')}>
            <ItemPicker ix={ix} value={e.itemId} onChange={(itemId) => patch(i, { itemId })} />
            <div className="flex w-44 flex-col gap-1">
              <Input value={e.name} onChange={(ev) => patch(i, { name: ev.target.value.trim() })} placeholder="імʼя, напр. film" aria-label="Імʼя змінної" aria-invalid={Boolean(bad) || undefined} className="font-mono text-[13px]" />
              {bad && <span className="text-xs text-destructive">{bad}</span>}
              {missing && (
                <span className="inline-flex items-center gap-1 text-xs text-warning">
                  <TriangleAlert className="size-3.5" />У result немає поля {e.name}
                </span>
              )}
            </div>
            <Button variant="ghost" size="icon-sm" className="mt-2" aria-label="Прибрати позицію" onClick={() => onChange(extras.filter((_, k) => k !== i))}>
              <X />
            </Button>
          </div>
        )
      })}
    </section>
  )
}

/** search over all nomenclature items */
function ItemPicker({ ix, value, onChange }: { ix: SourceIndex; value: number | null; onChange: (id: number) => void }) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const item = value != null ? ix.items.get(value) : undefined
  const list = ix.src.items.filter((i) => `${i.name} ${ix.groups.get(i.groupId)?.name ?? ''}`.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 60)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" aria-label="Позиція номенклатури" className={cn('flex h-10 min-w-0 flex-1 cursor-pointer items-center rounded-md border border-input-soft bg-background px-3 text-left text-sm', !item && 'text-muted-foreground')}>
          <span className="truncate">{item ? `${ix.groups.get(item.groupId)?.name ?? ''} · ${item.name}` : 'Виберіть позицію'}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-96 p-0">
        <div className="relative border-b p-2">
          <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Пошук у номенклатурі" aria-label="Пошук позиції" className="h-8 pl-8" autoFocus />
        </div>
        <div className="max-h-72 overflow-y-auto py-1">
          {list.map((i) => (
            <button
              key={i.id}
              type="button"
              onClick={() => {
                onChange(i.id)
                setOpen(false)
              }}
              className="flex w-full cursor-pointer flex-col border-none bg-transparent px-3 py-1.5 text-left text-sm hover:bg-accent"
            >
              {i.name}
              <span className="text-xs text-muted-foreground">{ix.groups.get(i.groupId)?.path}</span>
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  )
}

// ---------------------------------------------------------------- Контрольні приклади

function MoneyInput({ value, onChange, label }: { value: number | null; onChange: (v: number | null) => void; label: string }) {
  const [text, setText] = useState<string | null>(null)
  const shown = text ?? (value == null ? '' : value.toLocaleString('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 }))
  return (
    <input
      aria-label={label}
      inputMode="decimal"
      value={shown}
      placeholder="—"
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        if (text !== null) onChange(text.trim() === '' ? null : parseNum(text))
        setText(null)
      }}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      onClick={(e) => e.stopPropagation()}
      className="num h-9 w-[88px] rounded-md border border-input-soft bg-background px-2 text-right text-[13px]"
    />
  )
}

function ExamplesCard({ product, ix, preview, broken, values, onLoad, onChange }: { product: Product; ix: SourceIndex; preview: Preview | null; broken: boolean; values: CalcValues; onLoad: (v: CalcValues) => void; onChange: (e: Example[]) => void }) {
  const examples = product.calculation.examples
  const res = (id: string) => (broken ? undefined : preview?.examples.find((r) => r.id === id))
  const current = (id: string) => res(id)?.prices ?? {}
  return (
    <section className="rounded-lg border bg-card">
      <div className="flex h-12 items-center border-b pr-2 pl-4">
        <h2 className="m-0 flex-1 text-sm font-semibold">Контрольні приклади</h2>
        <Button variant="ghost" size="sm" onClick={() => onChange([...examples, { id: crypto.randomUUID(), label: valuesLabel(product, values, ix), values: structuredClone(values), expected: null, prices: {} }])}>
          <Plus />З тестових значень
        </Button>
      </div>
      {examples.length === 0 ? (
        <p className="m-0 px-4 py-5 text-center text-sm text-muted-foreground">Додайте 2–3 приклади з реальних замовлень: тестові значення й очікувану ціну</p>
      ) : (
        <table className="num w-full border-collapse text-[13px]">
          <thead>
            <tr className="text-xs text-muted-foreground [&>th]:h-9 [&>th]:border-b [&>th]:px-2 [&>th]:font-medium">
              <th className="pl-4 text-left">Приклад</th>
              <th className="text-right">Очікувана, ₴</th>
              <th className="text-right">Розрахована</th>
              <th className="w-[92px]" />
            </tr>
          </thead>
          <tbody>
            {examples.map((ex) => {
              const r = res(ex.id)
              return (
                <tr key={ex.id} onClick={() => onLoad(structuredClone(ex.values))} className="cursor-pointer hover:bg-accent/50 [&>td]:border-b [&>td]:px-2 [&>td]:py-2 last:[&>td]:border-b-0" title="Підставити значення в «Тестові значення»">
                  <td className="pl-4 leading-4">{ex.label}</td>
                  <td className="text-right">
                    <MoneyInput label={`Очікувана ціна: ${ex.label}`} value={ex.expected} onChange={(expected) => onChange(examples.map((x) => (x.id === ex.id ? { ...x, expected, prices: expected == null ? {} : current(ex.id) } : x)))} />
                  </td>
                  <td className={cn('text-right whitespace-nowrap', r?.status === 'mismatch' && 'text-destructive')}>{r?.total != null ? showMoney(r.total) : '—'}</td>
                  <td>
                    <span className="flex items-center justify-end gap-1">
                      {r?.status === 'ok' && ex.expected != null && <Check className="size-4 text-muted-foreground" aria-label="Збігається" />}
                      {r?.status === 'mismatch' && <X className="size-4 text-destructive" aria-label="Не збігається" />}
                      {r?.status === 'prices' && <span className="rounded-sm bg-warning-soft px-1.5 text-[11px] leading-[18px] whitespace-nowrap text-warning">ціни змінились</span>}
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Прибрати приклад ${ex.label}`}
                        onClick={(e) => {
                          e.stopPropagation()
                          onChange(examples.filter((x) => x.id !== ex.id))
                        }}
                      >
                        <X />
                      </Button>
                    </span>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
    </section>
  )
}

// ---------------------------------------------------------------- Результат

function ResultCard({ preview, stale, failed, pending }: { preview: Preview | null; stale: boolean; failed: boolean; pending: boolean }) {
  return (
    <section className="rounded-lg border bg-card">
      <h2 className="m-0 flex h-12 items-center gap-2 border-b px-4 text-sm font-semibold">
        Результат
        {pending && <LoaderCircle className="size-3.5 animate-spin text-muted-foreground" aria-label="Перераховуємо" />}
      </h2>
      {!preview ? (
        <div className="flex flex-col gap-2 p-4">
          <Skeleton className="h-4" />
          <Skeleton className="h-4 w-3/4" />
        </div>
      ) : failed ? (
        <p className="m-0 py-6 text-center text-sm text-muted-foreground">Немає результату</p>
      ) : (
        <div className={cn(stale && 'opacity-60')}>
          <table className="num w-full border-collapse text-[13px]">
            <thead>
              <tr className="text-xs text-muted-foreground [&>th]:h-9 [&>th]:border-b [&>th]:px-2 [&>th]:font-medium">
                <th className="pl-4 text-left">Поле</th>
                <th className="text-right">Кількість</th>
                <th className="text-right">Поріг</th>
                <th className="text-right">Ціна</th>
                <th className="pr-4 text-right">Вартість</th>
              </tr>
            </thead>
            <tbody>
              {preview.rows.map((r) => {
                const zero = r.priced ? false : r.qty === 0 || (Array.isArray(r.value) && r.value.length === 0) || (r.label !== null && !r.qty)
                const q = r.qty != null ? `${formatQty(r.qty)}${r.unit && r.priced ? ` ${r.unit}` : ''}` : Array.isArray(r.value) ? (r.value.length ? `[${r.value.length}]` : '[]') : typeof r.value === 'object' && r.value ? '{…}' : String(r.value ?? '')
                return (
                  <tr key={r.field} className={cn('[&>td]:border-b [&>td]:px-2 [&>td]:py-1.5', zero && 'text-muted-foreground')}>
                    <td className="pl-4 leading-4">
                      <span className="font-mono text-[12px]">{r.field}</span>
                      {r.label && r.priced && <span className="block text-xs text-muted-foreground">{r.label}</span>}
                    </td>
                    <td className="text-right whitespace-nowrap">{q}</td>
                    <td className="text-right">{r.tier != null ? formatInt(r.tier) : ''}</td>
                    <td className="text-right">{r.price != null ? showMoney(r.price) : ''}</td>
                    <td className="pr-4 text-right">{r.cost != null ? showMoney(r.cost) : ''}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <div className="flex items-baseline justify-between px-4 py-3">
            <span className="text-xs text-muted-foreground">{formatMoney(preview.perItem)} за 1 шт</span>
            <span className="num text-xl font-semibold">{formatMoney(preview.total)}</span>
          </div>
        </div>
      )}
    </section>
  )
}

const formatQty = (n: number) => nf.format(n)
const showMoney = (n: number) => n.toLocaleString('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

// ---------------------------------------------------------------- Довідник

function RefSheet({ open, onClose, product, extras, onInsert }: { open: boolean; onClose: () => void; product: Product; extras: Extra[]; onInsert: (t: string) => void }) {
  const [q, setQ] = useState('')
  const sections = refSections(product, extras)
    .map((s) => ({ ...s, entries: s.entries.filter((e) => `${e.code} ${e.text}`.toLowerCase().includes(q.trim().toLowerCase())) }))
    .filter((s) => s.entries.length)
  return (
    <Sheet open={open} onOpenChange={(v) => !v && onClose()}>
      <SheetContent side="right" showCloseButton={false} className="w-[560px] gap-0 p-0 sm:max-w-[560px]">
        <div className="flex h-14 flex-none items-center gap-2 border-b pr-3 pl-5">
          <div className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-xs leading-4 text-muted-foreground">Код розрахунку · {product.name || 'новий виріб'}</span>
            <SheetTitle className="text-[15px] leading-5">Довідник</SheetTitle>
          </div>
          <SheetDescription className="sr-only">Змінні, методи й поля result; клік вставляє в місце курсора</SheetDescription>
          <Button variant="ghost" size="icon-sm" aria-label="Закрити довідник" onClick={onClose}>
            <X />
          </Button>
        </div>
        <div className="relative flex-none p-4 pb-2">
          <Search className="pointer-events-none absolute top-1/2 left-7 size-4 -translate-y-1/4 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Пошук" aria-label="Пошук у довіднику" className="pl-9" />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {sections.map((s) => (
            <section key={s.title}>
              <h3 className="m-0 border-b px-5 pt-4 pb-2.5 text-xs font-medium tracking-wider text-muted-foreground uppercase">{s.title}</h3>
              {s.entries.map((e) => (
                <button
                  key={e.code}
                  type="button"
                  onClick={() => {
                    onInsert(e.insert)
                    onClose()
                  }}
                  className="flex w-full cursor-pointer flex-col gap-0.5 border-none border-b bg-transparent px-5 py-2.5 text-left hover:bg-accent"
                >
                  <code className="font-mono text-[13px]">{e.code}</code>
                  <span className="text-xs text-muted-foreground">{e.text}</span>
                </button>
              ))}
            </section>
          ))}
        </div>
      </SheetContent>
    </Sheet>
  )
}

