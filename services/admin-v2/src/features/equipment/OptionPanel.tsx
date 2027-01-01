import { Copy, Plus, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog'
import { Field, InputWithUnit } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Sheet, SheetContent } from '@/components/ui/sheet'
import { Switch } from '@/components/ui/switch'
import { Tabs } from '@/features/money/parts'
import { nNum, pct, uah2 } from '@/features/nomenclature/format'
import { DiscardDialog, PanelFoot, PanelHead } from '@/features/nomenclature/GroupPanel'
import { KV } from '@/features/nomenclature/parts'
import type { FxRates } from '@/features/nomenclature/types'
import { ApiError } from '@/lib/api'
import { cn } from '@/lib/utils'

import { fetchUsage } from './api'
import { blankDraft, blankOption, type DraftErrors, num, type OptionDraft, validateDraft } from './draft'
import { CUT_LABEL, sidesLabel, tierPrices } from './optionFormat'
import { optionCostUah, optionMargin, TIERS } from './pricing'
import type { Carrier, Currency, CutType, OptionUsage } from './types'

/** «—» in a select */
const NONE = 'none'
/** mistakes of the options only, in the card's own keys (`opt:<key>:<field>`) */
const optionErrorsOf = (options: OptionDraft[]) => Object.fromEntries(Object.entries(validateDraft({ ...blankDraft(null, ''), options })).filter(([k]) => k.startsWith('opt:')))

/**
 * One option of a machine in the right panel (the pattern of the nomenclature group settings):
 * view by default, the pencil switches to editing; the tabs move between options without losing the edits.
 * «Застосувати» puts the edits into the card; the card's «Зберегти» sends them to the server.
 */
export function OptionPanel({
  options,
  onApply,
  start,
  onClose,
  carrier,
  unit,
  amort,
  fx,
  equipmentId,
  canEdit,
  canSeeFinance,
  canSeePrices,
}: {
  options: OptionDraft[]
  onApply: (o: OptionDraft[]) => void
  /** `add` — open with a new option; `errors` — open for editing with the mistakes shown */
  start: { key: string; add?: boolean; errors?: DraftErrors }
  onClose: () => void
  carrier: Carrier | null
  unit: string
  amort: number
  fx: FxRates
  equipmentId: string | null
  canEdit: boolean
  canSeeFinance: boolean
  canSeePrices: boolean
}) {
  const [init] = useState(() => {
    if (start.add) {
      const o = blankOption()
      return { work: [...options, o], key: o.key }
    }
    // a new card has one empty option: it opens ready to be filled in
    const fresh = options.find((o) => o.key === start.key && !o.id && !o.name)
    return { work: start.errors || fresh ? options : null, key: start.key }
  })
  /** the options being edited; null — view */
  const [work, setWork] = useState<OptionDraft[] | null>(canEdit ? init.work : null)
  const [key, setKey] = useState(init.key)
  const [errors, setErrors] = useState<DraftErrors>(start.errors ?? {})
  const [discard, setDiscard] = useState<null | 'view' | 'close'>(null)
  const [copying, setCopying] = useState(false)
  const [used, setUsed] = useState<{ o: OptionDraft; usage: OptionUsage } | null>(null)
  const body = useRef<HTMLDivElement>(null)

  const edit = work !== null
  const list = work ?? options
  const o = list.find((x) => x.key === key) ?? list[0]
  const dirty = edit && JSON.stringify(work) !== JSON.stringify(options)

  const select = (k: string) => {
    setKey(k)
    body.current?.scrollTo({ top: 0 })
  }
  const up = (p: Partial<OptionDraft>) => setWork((w) => w && w.map((x) => (x.key === o.key ? { ...x, ...p } : x)))
  /** in view mode it also starts the editing */
  const add = () => {
    const n = blankOption()
    setWork([...list, n])
    select(n.key)
  }

  const leaveEdit = (to: 'view' | 'close') => {
    setWork(null)
    setErrors({})
    // a new option that was never applied has nothing to show
    if (to === 'close' || !options.some((x) => x.key === key)) onClose()
  }
  const requestLeave = (to: 'view' | 'close') => {
    if (dirty) return setDiscard(to)
    if (edit) return leaveEdit(to)
    onClose()
  }

  const apply = () => {
    const e = optionErrorsOf(work!)
    setErrors(e)
    const bad = Object.keys(e)[0]
    if (bad) {
      select(bad.split(':')[1])
      return toast.error('Перевірте поля опції')
    }
    if (dirty) {
      onApply(work!)
      toast.success('Опції перенесено в картку', { description: 'Щоб зберегти, натисніть «Зберегти» на картці' })
    }
    setWork(null)
  }

  const drop = (target: OptionDraft) => {
    const i = list.findIndex((x) => x.key === target.key)
    const next = list.filter((x) => x.key !== target.key)
    setWork(next)
    setErrors({})
    select(next[Math.min(i, next.length - 1)].key)
  }
  const remove = async (target: OptionDraft) => {
    if (target.id && equipmentId) {
      try {
        const usage = await fetchUsage(equipmentId, target.id)
        if (usage.groups.length || usage.items.length || usage.products.length) return setUsed({ o: target, usage })
      } catch (e) {
        return toast.error('Не вдалося перевірити, де використовується опція', { description: e instanceof ApiError ? e.detail : undefined })
      }
    }
    drop(target)
  }

  const ps = tierPrices(o, amort, fx)
  const cu = optionCostUah({ cost: num(o.cost) || 0, currency: o.currency }, fx)
  const err = (f: string) => errors[`opt:${o.key}:${f}`]
  const title = o.name ? `Опція «${o.name}»` : 'Нова опція'

  return (
    <Sheet open onOpenChange={(v) => !v && requestLeave('view')}>
      <SheetContent side="right" showCloseButton={false} className="w-[560px] gap-0 p-0 sm:max-w-[560px]" style={{ '--field-bg': 'var(--background)' } as React.CSSProperties}>
        <PanelHead title={title} onEdit={edit || !canEdit ? undefined : () => setWork(options)} onClose={() => requestLeave('close')} />
        <div className="flex flex-none items-center gap-1.5 border-b px-5 py-2.5">
          <div className="min-w-0 overflow-x-auto">
            <Tabs label="Опції" value={o.key} onChange={select} items={list.map((x) => ({ id: x.key, label: x.name || 'Нова опція' }))} />
          </div>
          {canEdit && (
            <Button variant="ghost" size="icon-sm" aria-label="Додати опцію" onClick={add}>
              <Plus />
            </Button>
          )}
        </div>

        <div ref={body} className="min-h-0 flex-1 overflow-auto text-sm">
          <div className="flex flex-col gap-3 px-5 py-4">
            {edit ? (
              <>
                <Field label="Назва" error={err('name')}>
                  <Input placeholder="CMYK 4+0" value={o.name} autoFocus={!o.name} aria-invalid={Boolean(err('name'))} onChange={(e) => up({ name: e.target.value })} />
                </Field>
                <div className="grid grid-cols-2 gap-x-4 gap-y-3 phone:grid-cols-1">
                  <Field label="Сторін друку">
                    <Select value={String(o.sides ?? NONE)} onValueChange={(v) => up({ sides: v === NONE ? null : Number(v) })}>
                      <SelectTrigger className="w-full" aria-label="Сторін друку">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={NONE}>не друк</SelectItem>
                        <SelectItem value="1">{sidesLabel(1)}</SelectItem>
                        <SelectItem value="2">{sidesLabel(2)}</SelectItem>
                      </SelectContent>
                    </Select>
                  </Field>
                  <Field label="Плотерна порізка">
                    <Select value={o.cutType ?? NONE} onValueChange={(v) => up({ cutType: v === NONE ? null : (v as CutType) })}>
                      <SelectTrigger className="w-full" aria-label="Плотерна порізка">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={NONE}>не порізка</SelectItem>
                        {(Object.keys(CUT_LABEL) as CutType[]).map((c) => (
                          <SelectItem key={c} value={c}>
                            {CUT_LABEL[c]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                  <Field label="Мінімум на замовлення">
                    <InputWithUnit unit={unit} aria-label="Мінімум на замовлення" placeholder="0" value={o.minUnits} onChange={(e) => up({ minUnits: e.target.value.replace(/[^\d.,]/g, '') })} className="pr-14" />
                  </Field>
                  {carrier !== 'roll' && (
                    <Field label="Макс. довжина аркуша">
                      <InputWithUnit unit="мм" aria-label="Макс. довжина аркуша" value={o.maxLengthMm} onChange={(e) => up({ maxLengthMm: e.target.value.replace(/[^\d]/g, '') })} />
                    </Field>
                  )}
                </div>
                <label className="flex items-center justify-between gap-3 text-[13px]">
                  Обовʼязкова
                  {/* a required option is always in the calculation, so it cannot be switched off */}
                  <Switch checked={o.required} onCheckedChange={(v) => up({ required: v, toggleable: v ? false : o.toggleable })} />
                </label>
                <label className="flex items-center justify-between gap-3 text-[13px]">
                  Вимикається
                  <Switch checked={o.toggleable} disabled={o.required} onCheckedChange={(v) => up({ toggleable: v })} />
                </label>
              </>
            ) : (
              <>
                <KV label="Назва">{o.name || '—'}</KV>
                <KV label="Обовʼязкова">{o.required ? 'так' : 'ні'}</KV>
                <KV label="Вимикається">{o.toggleable ? 'так' : 'ні'}</KV>
                <KV label="Сторін друку">{sidesLabel(o.sides) ?? 'не друк'}</KV>
                <KV label="Плотерна порізка">{o.cutType ? CUT_LABEL[o.cutType] : 'не порізка'}</KV>
                <KV label="Мінімум на замовлення">{o.minUnits ? `${o.minUnits} ${unit}` : 'немає'}</KV>
                {carrier !== 'roll' && <KV label="Макс. довжина аркуша">{o.maxLengthMm ? `${o.maxLengthMm} мм` : 'формат машини'}</KV>}
              </>
            )}
          </div>

          {(canSeeFinance || canSeePrices) && (
            <div className="flex flex-col gap-3 border-t px-5 py-4">
              <div className="flex min-h-7 items-center justify-between gap-2">
                <span className="text-sm font-semibold">Ціна</span>
                {edit && canSeeFinance && (
                  <Button variant="ghost" size="sm" disabled={list.length < 2} onClick={() => setCopying(true)}>
                    <Copy />
                    Множники до всіх
                  </Button>
                )}
              </div>
              {canSeeFinance &&
                (edit ? (
                  <div className="flex items-start gap-2.5">
                    <Field label="Собівартість" error={err('cost')} className="min-w-0 flex-1">
                      <Input inputMode="decimal" placeholder="0,000" value={o.cost} aria-invalid={Boolean(err('cost'))} onChange={(e) => up({ cost: e.target.value })} />
                    </Field>
                    <Field label="Валюта" className="w-[96px]">
                      <Select value={o.currency} onValueChange={(c) => up({ currency: c as Currency })}>
                        <SelectTrigger className="w-full" aria-label="Валюта">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {(['EUR', 'USD', 'UAH'] as Currency[]).map((c) => (
                            <SelectItem key={c} value={c}>
                              {c}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </Field>
                    <span className="num flex-none pt-5 text-xs whitespace-nowrap text-muted-foreground">= {uah2(cu)}</span>
                  </div>
                ) : (
                  <KV label="Собівартість">
                    <span className="num">
                      {o.cost || '—'} {o.currency}
                      {o.currency !== 'UAH' && <span className="text-muted-foreground"> = {uah2(cu)}</span>}
                    </span>
                  </KV>
                ))}
              <TierTable o={o} prices={ps} cost={cu} amort={amort} edit={edit} showFinance={canSeeFinance} errors={errors} onChange={up} />
            </div>
          )}

          {edit && list.length > 1 && (
            <div className="border-t px-5 py-3">
              <Button variant="ghost" size="sm" className="text-destructive hover:text-destructive" onClick={() => void remove(o)}>
                <X />
                Прибрати опцію
              </Button>
            </div>
          )}
        </div>
        {edit && <PanelFoot onCancel={() => requestLeave('view')} onApply={apply} busy={false} />}

        <DiscardDialog
          open={discard !== null}
          onKeep={() => setDiscard(null)}
          onDiscard={() => {
            const to = discard!
            setDiscard(null)
            leaveEdit(to)
          }}
        />

        <Dialog open={copying} onOpenChange={setCopying}>
          <DialogContent className="w-[460px] sm:max-w-[460px]" showCloseButton={false}>
            <DialogTitle className="text-xl leading-7">Множники до всіх опцій?</DialogTitle>
            <DialogDescription>
              Множники й заокруглення «{o.name || 'опції'}» замінять відповідні значення в {list.length - 1} {list.length - 1 === 1 ? 'іншій опції' : 'інших опціях'}.
            </DialogDescription>
            <DialogFooter>
              <Button variant="ghost" onClick={() => setCopying(false)}>
                Скасувати
              </Button>
              <Button
                onClick={() => {
                  setCopying(false)
                  setWork(list.map((x) => (x.key === o.key ? x : { ...x, multipliers: [...o.multipliers], rounding: [...o.rounding] })))
                }}
              >
                Скопіювати
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <Dialog open={used !== null} onOpenChange={(v) => !v && setUsed(null)}>
          <DialogContent role="alertdialog" className="w-[500px] sm:max-w-[500px]" showCloseButton={false}>
            <DialogTitle className="text-xl leading-7">Опція «{used?.o.name}» використовується</DialogTitle>
            <DialogDescription>Після збереження її буде прибрано з усіх привʼязок.</DialogDescription>
            <div className="flex max-h-[300px] flex-col gap-3 overflow-auto text-[13px]">
              {used?.usage.groups.length ? <UsageList title="Групи номенклатури" items={used.usage.groups.map((g) => g.name)} /> : null}
              {used?.usage.items.length ? <UsageList title="Позиції номенклатури" items={used.usage.items.map((i) => i.name)} /> : null}
              {used?.usage.products.length ? <UsageList title="Вироби конструктора (за замовчуванням)" items={used.usage.products} /> : null}
            </div>
            <DialogFooter>
              <Button variant="ghost" onClick={() => setUsed(null)}>
                Скасувати
              </Button>
              <Button
                variant="destructive"
                onClick={() => {
                  const target = used!.o
                  setUsed(null)
                  drop(target)
                }}
              >
                Прибрати опцію
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </SheetContent>
    </Sheet>
  )
}

function UsageList({ title, items }: { title: string; items: string[] }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs font-medium text-muted-foreground">{title}</span>
      {items.map((x) => (
        <span key={x} className="border-b py-1 last:border-b-0">
          {x}
        </span>
      ))}
    </div>
  )
}

/** 11 tiers as rows: Поріг · Множник · Заокр. · Ціна · Маржа; recalculated live. */
function TierTable({
  o,
  prices,
  cost,
  amort,
  edit,
  showFinance,
  errors,
  onChange,
}: {
  o: OptionDraft
  prices: (number | null)[]
  cost: number
  amort: number
  edit: boolean
  showFinance: boolean
  errors: DraftErrors
  onChange: (p: Partial<OptionDraft>) => void
}) {
  const grid = cn('grid items-center gap-2.5', showFinance ? 'grid-cols-[44px_minmax(0,1fr)_minmax(0,1fr)_64px_52px]' : 'grid-cols-[44px_minmax(0,1fr)]')
  const cell = (label: string, value: string, unit: string, bad: boolean, set: (v: string) => void) => (
    <InputWithUnit unit={unit} aria-label={label} aria-invalid={bad} value={value} onChange={(e) => set(e.target.value)} className="h-[30px] pr-7 pl-2.5 text-center" wrapClassName="[&>span]:right-2" />
  )
  return (
    <div className="flex flex-col">
      <div className={cn(grid, '-mx-5 min-h-8 bg-muted px-5 text-xs text-muted-foreground [&>span:not(:first-child)]:text-center')}>
        <span>Поріг</span>
        {showFinance && (
          <>
            <span>Множник</span>
            <span>Заокр.</span>
          </>
        )}
        <span>Ціна, ₴</span>
        {showFinance && <span>Маржа</span>}
      </div>
      {TIERS.map((t, i) => {
        const p = prices[i]
        return (
          <div key={t} className={cn(grid, 'border-b border-border/60 text-[13px] last:border-b-0 [&>*:not(:first-child)]:text-center', edit ? 'py-[3px]' : 'min-h-[31px] py-[5px]')}>
            <span className="num text-muted-foreground">{t}+</span>
            {showFinance &&
              (edit ? (
                <>
                  {cell(`Множник ${t}+`, o.multipliers[i], '×', Boolean(errors[`opt:${o.key}:m${i}`]), (v) => onChange({ multipliers: o.multipliers.map((x, j) => (j === i ? v : x)) }))}
                  {cell(`Заокруглення ${t}+`, o.rounding[i], '₴', Boolean(errors[`opt:${o.key}:r${i}`]), (v) => onChange({ rounding: o.rounding.map((x, j) => (j === i ? v : x)) }))}
                </>
              ) : (
                <>
                  <span className="num text-muted-foreground">× {o.multipliers[i]}</span>
                  <span className="num text-muted-foreground">{o.rounding[i]} ₴</span>
                </>
              ))}
            <span className="num font-semibold">{p === null ? '—' : nNum(p, 2)}</span>
            {showFinance && <span className="num text-muted-foreground">{p === null ? '—' : pct(optionMargin(p, cost, amort))}</span>}
          </div>
        )
      })}
    </div>
  )
}
