import { ChevronDown, ChevronRight, Copy, Plus, X } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog'
import { DefaultMark, Field, InputWithUnit } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { nNum, pct, uah2 } from '@/features/nomenclature/format'
import { Grip, NomCard, SortableRows } from '@/features/nomenclature/parts'
import type { FxRates } from '@/features/nomenclature/types'
import { ApiError } from '@/lib/api'
import { cn } from '@/lib/utils'

import { fetchUsage } from './api'
import { blankOption, type DraftErrors, num, type OptionDraft } from './draft'
import { optionCostUah, optionMargin, optionTierPrice, TIERS } from './pricing'
import type { Carrier, Currency, CutType, OptionUsage } from './types'

const DISABLED = 'disabled:bg-background disabled:text-muted-foreground'

function prices(o: OptionDraft, amort: number, fx: FxRates): (number | null)[] {
  if (o.prices) return o.prices
  const c = num(o.cost)
  if (!Number.isFinite(c)) return TIERS.map(() => null)
  const cu = optionCostUah({ cost: c, currency: o.currency }, fx)
  return TIERS.map((_, i) => {
    const m = num(o.multipliers[i])
    const r = num(o.rounding[i])
    return m > 0 && r > 0 ? optionTierPrice(cu, m, r, amort) : null
  })
}

/** «—» in a select */
const NONE = 'none'
const CUT_LABEL: Record<CutType, string> = { kiss: 'Kiss-cut', die: 'Die-cut', pack: 'Стікерпак' }

const money = (x: number) => nNum(x, 2)

/** «Опції» (Equip-Card): ⋮⋮ · Опція · ✓ · Ціна від–до · Обовʼязкова · Вимикається · стрілка · ✕; one expanded at a time. */
export function OptionsCard({
  options,
  onChange,
  carrier,
  unit,
  amort,
  fx,
  equipmentId,
  canEdit,
  canSeeFinance,
  canSeePrices,
  errors,
}: {
  options: OptionDraft[]
  onChange: (o: OptionDraft[]) => void
  carrier: Carrier | null
  /** what the machine counts: клік, м… */
  unit: string
  amort: number
  fx: FxRates
  equipmentId: string | null
  canEdit: boolean
  canSeeFinance: boolean
  canSeePrices: boolean
  errors: DraftErrors
}) {
  // a new card opens with its empty option expanded
  const [open, setOpen] = useState<string | null>(() => (options.length === 1 && !options[0].id ? options[0].key : null))
  const [copyFrom, setCopyFrom] = useState<OptionDraft | null>(null)
  const [removing, setRemoving] = useState<{ o: OptionDraft; usage: OptionUsage } | null>(null)
  const up = (k: string, p: Partial<OptionDraft>) => onChange(options.map((o) => (o.key === k ? { ...o, ...p } : o)))
  const firstKey = options[0]?.key

  const remove = async (o: OptionDraft) => {
    if (o.id && equipmentId) {
      try {
        const usage = await fetchUsage(equipmentId, o.id)
        if (usage.groups.length || usage.items.length || usage.products.length) return setRemoving({ o, usage })
      } catch (e) {
        return toast.error('Не вдалося перевірити, де використовується опція', { description: e instanceof ApiError ? e.detail : undefined })
      }
    }
    onChange(options.filter((x) => x.key !== o.key))
  }

  const th = 'flex h-9 items-center border-b bg-card px-2 text-left text-xs font-medium text-muted-foreground'
  return (
    <NomCard
      title={
        <>
          Опції
          {options.length > 0 && <span className="num inline-flex h-[18px] min-w-5 items-center justify-center rounded-full bg-foreground/8 px-1.5 text-[11px] font-medium text-muted-foreground">{options.length}</span>}
        </>
      }
      bodyClassName="gap-0 p-0 phone:overflow-x-auto"
    >
      <div className="grid phone:min-w-[620px] grid-cols-[34px_minmax(0,1fr)_24px_110px_92px_92px_32px_40px] items-center">
        <span className={th} />
        <span className={th}>Опція</span>
        <span className={th} />
        <span className={th}>{canSeePrices ? 'Ціна' : ''}</span>
        <span className={cn(th, 'justify-center')}>Обовʼязкова</span>
        <span className={cn(th, 'justify-center')}>Вимикається</span>
        <span className={th} />
        <span className={th} />
      </div>
      <SortableRows ids={options.map((o) => o.key)} onReorder={(keys) => onChange(keys.map((k) => options.find((o) => o.key === k)!))} rowClassName="border-b last:border-b-0">
        {(k, h) => {
          const o = options.find((x) => x.key === k)!
          const isOpen = open === k
          const ps = prices(o, amort, fx)
          const valid = ps.filter((x): x is number => x !== null)
          const range = valid.length ? `${money(Math.min(...valid))}–${money(Math.max(...valid))} ₴` : '—'
          const cu = optionCostUah({ cost: num(o.cost) || 0, currency: o.currency }, fx)
          return (
            <div>
              <div className="grid min-h-14 phone:min-w-[620px] grid-cols-[34px_minmax(0,1fr)_24px_110px_92px_92px_32px_40px] items-center">
                <span className="flex justify-center">{canEdit && options.length > 1 && <Grip h={h} label={`Перемістити «${o.name || 'опцію'}»`} />}</span>
                <span className="py-2 pr-2">
                  <Input
                    aria-label="Опція"
                    placeholder="CMYK 4+0"
                    value={o.name}
                    disabled={!canEdit}
                    aria-invalid={Boolean(errors[`opt:${k}:name`])}
                    onChange={(e) => up(k, { name: e.target.value })}
                    className={cn('max-w-[188px]', DISABLED)}
                  />
                </span>
                <span>{k === firstKey && <DefaultMark />}</span>
                <span className="num truncate text-[13px]">{canSeePrices ? range : ''}</span>
                <span className="flex justify-center">
                  <Checkbox
                    aria-label="Обовʼязкова"
                    checked={o.required}
                    disabled={!canEdit}
                    // a required option is always in the calculation, so it cannot be switched off
                    onCheckedChange={(v) => up(k, { required: v === true, toggleable: v === true ? false : o.toggleable })}
                  />
                </span>
                <span className="flex justify-center">
                  <Switch aria-label="Вимикається" checked={o.toggleable} disabled={!canEdit || o.required} onCheckedChange={(v) => up(k, { toggleable: v })} />
                </span>
                <span className="flex justify-center">
                  <Button variant="ghost" size="icon-sm" aria-label={isOpen ? 'Згорнути ціну опції' : 'Ціна опції'} aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : k)}>
                    {isOpen ? <ChevronDown /> : <ChevronRight />}
                  </Button>
                </span>
                <span className="flex justify-center">
                  {canEdit && (
                    <Button variant="ghost" size="icon-sm" aria-label="Прибрати опцію" onClick={() => void remove(o)}>
                      <X />
                    </Button>
                  )}
                </span>
              </div>
              {isOpen && (
                <div className="flex flex-col gap-2.5 pb-1">
                  <div className="flex items-end gap-2.5 px-4 pt-1.5">
                    {canSeeFinance && (
                      <>
                        <Field label="Собівартість" error={errors[`opt:${k}:cost`]} className="w-[130px]">
                          <Input inputMode="decimal" placeholder="0,000" value={o.cost} disabled={!canEdit} aria-invalid={Boolean(errors[`opt:${k}:cost`])} onChange={(e) => up(k, { cost: e.target.value })} className={DISABLED} />
                        </Field>
                        <Field label="Валюта" className="w-[96px]">
                          <Select value={o.currency} disabled={!canEdit} onValueChange={(c) => up(k, { currency: c as Currency })}>
                            <SelectTrigger className="w-full">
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
                        <span className="num pb-3 text-xs whitespace-nowrap text-muted-foreground">= {uah2(cu)}</span>
                      </>
                    )}
                    {carrier !== 'roll' && (
                      <Field label="Макс. довжина" className="ml-2 w-[140px]">
                        <InputWithUnit unit="мм" value={o.maxLengthMm} disabled={!canEdit} onChange={(e) => up(k, { maxLengthMm: e.target.value.replace(/[^\d]/g, '') })} className={cn('pr-10 text-center', DISABLED)} />
                      </Field>
                    )}
                    {canEdit && canSeeFinance && (
                      <Button variant="ghost" className="ml-auto" disabled={options.length < 2} onClick={() => setCopyFrom(o)}>
                        <Copy />
                        Множники до всіх
                      </Button>
                    )}
                  </div>
                  <div className="grid grid-cols-3 gap-2.5 px-4">
                    <Field label="Друк">
                      <Select value={String(o.sides ?? NONE)} disabled={!canEdit} onValueChange={(v) => up(k, { sides: v === NONE ? null : Number(v) })}>
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={NONE}>—</SelectItem>
                          <SelectItem value="1">односторонній</SelectItem>
                          <SelectItem value="2">двосторонній</SelectItem>
                        </SelectContent>
                      </Select>
                    </Field>
                    <Field label="Плотерна різка">
                      <Select value={o.cutType ?? NONE} disabled={!canEdit} onValueChange={(v) => up(k, { cutType: v === NONE ? null : (v as CutType) })}>
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={NONE}>—</SelectItem>
                          {(Object.keys(CUT_LABEL) as CutType[]).map((c) => (
                            <SelectItem key={c} value={c}>
                              {CUT_LABEL[c]}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </Field>
                    <Field label="Мін. кількість">
                      <InputWithUnit unit={unit} inputMode="decimal" placeholder="0" value={o.minUnits} disabled={!canEdit} onChange={(e) => up(k, { minUnits: e.target.value.replace(/[^\d.,]/g, '') })} className={cn('pr-14', DISABLED)} />
                    </Field>
                  </div>
                  {(canSeeFinance || canSeePrices) && (
                    <TierTable
                      o={o}
                      prices={ps}
                      cost={cu}
                      amort={amort}
                      editable={canEdit}
                      showFinance={canSeeFinance}
                      errors={errors}
                      onTier={(i, p) =>
                        up(k, {
                          multipliers: p.m !== undefined ? o.multipliers.map((x, j) => (j === i ? p.m! : x)) : o.multipliers,
                          rounding: p.r !== undefined ? o.rounding.map((x, j) => (j === i ? p.r! : x)) : o.rounding,
                        })
                      }
                    />
                  )}
                </div>
              )}
            </div>
          )
        }}
      </SortableRows>
      {canEdit && (
        <div className="border-t px-4 py-2">
          <Button
            variant="ghost"
            size="sm"
            className="font-medium text-primary hover:text-primary"
            onClick={() => {
              const o = blankOption()
              onChange([...options, o])
              setOpen(o.key)
            }}
          >
            <Plus />
            Опція
          </Button>
        </div>
      )}

      <Dialog open={copyFrom !== null} onOpenChange={(v) => !v && setCopyFrom(null)}>
        <DialogContent className="w-[460px] sm:max-w-[460px]" showCloseButton={false}>
          <DialogTitle className="text-xl leading-7">Множники до всіх опцій?</DialogTitle>
          <DialogDescription>
            Множники й заокруглення «{copyFrom?.name || 'опції'}» замінять відповідні значення в {options.length - 1} {options.length - 1 === 1 ? 'іншій опції' : 'інших опціях'}.
          </DialogDescription>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setCopyFrom(null)}>
              Скасувати
            </Button>
            <Button
              onClick={() => {
                const src = copyFrom!
                setCopyFrom(null)
                onChange(options.map((o) => (o.key === src.key ? o : { ...o, multipliers: [...src.multipliers], rounding: [...src.rounding] })))
              }}
            >
              Скопіювати
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={removing !== null} onOpenChange={(v) => !v && setRemoving(null)}>
        <DialogContent role="alertdialog" className="w-[500px] sm:max-w-[500px]" showCloseButton={false}>
          <DialogTitle className="text-xl leading-7">Опція «{removing?.o.name}» використовується</DialogTitle>
          <DialogDescription>Після збереження її буде прибрано з усіх привʼязок.</DialogDescription>
          <div className="flex max-h-[300px] flex-col gap-3 overflow-auto text-[13px]">
            {removing?.usage.groups.length ? <UsageList title="Групи номенклатури" items={removing.usage.groups.map((g) => g.name)} /> : null}
            {removing?.usage.items.length ? <UsageList title="Позиції номенклатури" items={removing.usage.items.map((i) => i.name)} /> : null}
            {removing?.usage.products.length ? <UsageList title="Вироби конструктора (за замовчуванням)" items={removing.usage.products} /> : null}
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setRemoving(null)}>
              Скасувати
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                const o = removing!.o
                setRemoving(null)
                onChange(options.filter((x) => x.key !== o.key))
              }}
            >
              Прибрати опцію
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </NomCard>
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

/** 11 tiers: Множник / Заокр. / Ціна / Маржа — first column left, the rest centred; recalculated live. */
function TierTable({
  o,
  prices,
  cost,
  amort,
  editable,
  showFinance,
  errors,
  onTier,
}: {
  o: OptionDraft
  prices: (number | null)[]
  cost: number
  amort: number
  editable: boolean
  showFinance: boolean
  errors: DraftErrors
  onTier: (i: number, p: { m?: string; r?: string }) => void
}) {
  const td = 'h-8 px-1 text-center'
  const cellIn = 'h-[26px] w-full rounded-md border border-input-soft bg-background px-1 text-right text-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-invalid:border-destructive disabled:text-muted-foreground'
  return (
    <table className="tbl tbl-sub num w-full table-fixed border-collapse text-[13px]">
      <colgroup>
        <col className="w-[84px]" />
        {TIERS.map((t) => (
          <col key={t} />
        ))}
      </colgroup>
      <thead>
        <tr className="text-muted-foreground">
          <th className="h-7 pl-4 text-left font-normal" />
          {TIERS.map((t, i) => (
            <th key={t} className={cn('h-7 px-1 text-center font-normal', i === TIERS.length - 1 && 'pr-4')}>
              {t}+
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="[&>tr>td:last-child]:pr-4">
        {showFinance && (
          <>
            <tr className="border-b">
              <td className="h-8 pl-4 text-muted-foreground">Множник</td>
              {TIERS.map((t, i) => (
                <td key={t} className={td}>
                  <input aria-label={`Множник ${t}+`} disabled={!editable} aria-invalid={Boolean(errors[`opt:${o.key}:m${i}`])} className={cellIn} value={o.multipliers[i]} onChange={(e) => onTier(i, { m: e.target.value })} />
                </td>
              ))}
            </tr>
            <tr className="border-b">
              <td className="h-8 pl-4 text-muted-foreground">Заокр., ₴</td>
              {TIERS.map((t, i) => (
                <td key={t} className={td}>
                  <input aria-label={`Заокруглення ${t}+`} disabled={!editable} aria-invalid={Boolean(errors[`opt:${o.key}:r${i}`])} className={cellIn} value={o.rounding[i]} onChange={(e) => onTier(i, { r: e.target.value })} />
                </td>
              ))}
            </tr>
          </>
        )}
        <tr className={cn(showFinance && 'border-b')}>
          <td className="h-8 pl-4 text-muted-foreground">Ціна, ₴</td>
          {prices.map((p, i) => (
            <td key={i} className={cn(td, 'font-semibold')}>
              {p === null ? '—' : nNum(p, 2)}
            </td>
          ))}
        </tr>
        {showFinance && (
          <tr>
            <td className="h-8 pl-4 text-muted-foreground">Маржа</td>
            {prices.map((p, i) => (
              <td key={i} className={cn(td, 'text-muted-foreground')}>
                {p === null ? '—' : pct(optionMargin(p, cost, amort))}
              </td>
            ))}
          </tr>
        )}
      </tbody>
    </table>
  )
}
