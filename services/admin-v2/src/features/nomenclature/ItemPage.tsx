import { Check, ChevronDown, Copy, History, Plus, SearchX, Undo2, X } from 'lucide-react'
import { useMemo, useState, useRef } from 'react'
import { Navigate, useNavigate, useParams, useSearchParams } from 'react-router'
import { toast } from 'sonner'

import { DocActions } from '@/components/shared/DocActions'
import { LeaveGuard } from '@/components/shared/LeaveGuard'
import { StateBlock } from '@/components/shared/StateBlock'
import { Button } from '@/components/ui/button'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DefaultMark, Field, InputWithUnit } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { inputClass } from '@/lib/fieldStyles'
import { notImplemented } from '@/lib/notImplemented'
import { usePageTitle } from '@/lib/usePageTitle'
import { cn } from '@/lib/utils'

import { useNomAccess } from './access'
import { AddSourceDialog, type SourceKind } from './AddSourceDialog'
import { attributeValuesOf, colorValues } from './attributes'
import { DRY_LABEL } from './drying'
import { type GroupDetail, type ItemDetail, useDuplicateItem, useEquipment, useFx, useGroup, useItem, useModeUsage, useSaveItem, useSuppliers, useTree } from './api'
import { UNIT_LABEL } from './filters'
import { nDec, nInt, nNum, parseNum, pct, uah2 } from './format'
import { coatingGroupsOf, SELECT_TRIGGER } from './helpers'
import { CardRule, Grip, NomCard, RemovableChip, SortableRows, ValueChip } from './parts'
import { costUah, kRoll, margin, tierPrice } from './pricing'
import { PriceHistory, StockTab } from './RollStock'
import { TIERS, type Currency, type Equipment, type Finishing, type CupSpec, type Item, type NomNode, type RollParams } from './types'

type Tab = 'data' | 'stock' | 'history'
type TierText = { mult: string; round: string }[]

const DISABLED = 'disabled:bg-background disabled:text-muted-foreground'
const UNIT_INPUT = 'pl-3.5 pr-12 text-left'
const tierText = (t: { mult: number; round: number }[]): TierText => t.map((x) => ({ mult: nNum(x.mult, 3), round: nNum(x.round, 2) }))

/** goods and works are counted by the piece: a format is not required */
const pieces = (g: GroupDetail | undefined) => g?.unit === 'pcs' || g?.unit === 'op'
const BLANK_CUP: CupSpec = { heightMm: 0, diameterMm: 0, printWidthMm: 0, printHeightMm: 0, colorHandle: false }
const CUP_FIELDS = [
  ['heightMm', 'Висота'],
  ['diameterMm', 'Діаметр'],
  ['printWidthMm', 'Друк · ширина'],
  ['printHeightMm', 'Друк · висота'],
] as const

function blankItem(groupId: string, group: GroupDetail | undefined): Item {
  const roll = group?.unit === 'm2'
  return {
    id: 0,
    article: '',
    name: '',
    shortName: '',
    groupId,
    supplierId: null,
    carrier: roll ? 'roll' : 'sheet',
    cost: { value: 0, currency: 'EUR' },
    tiers: null,
    finishing: null,
    sizes: roll || group?.service ? [] : [{ id: 's0', w: pieces(group) ? 0 : 320, h: pieces(group) ? 0 : 450, stock: 0 }],
    rollWidths: roll ? [{ id: 'w0', width: 610, lengthM: 30, restMp: 0 }] : [],
    roll: null,
    dryHours: null,
    underOrder: false,
  }
}

/** /catalog/nomenclature/:id — Nom-Material / -Indiv / -Roll / Nom-Roll-Stock. */
export function ItemPage() {
  const { id } = useParams()
  const [params] = useSearchParams()
  const isNew = id === 'new'
  const q = useItem(isNew ? null : Number(id))
  const { canEdit } = useNomAccess()
  const tree = useTree()
  const groupId = isNew ? (params.get('groupId') ?? tree.data?.find((n) => n.kind === 'group')?.id ?? null) : (q.data?.groupId ?? null)
  const group = useGroup(groupId)
  // the tab survives refetches (the form below remounts with fresh server data)
  const [tab, setTab] = useState<Tab>(params.get('tab') === 'stock' && !isNew ? 'stock' : 'data')

  if (!isNew && q.isError) return <StateBlock icon={<SearchX className="size-7" />} tone="error" title="Позицію не знайдено" text={(q.error as Error).message} />
  if (isNew && (!canEdit || (tree.data && !groupId))) return <Navigate to="/catalog/nomenclature" replace />
  if ((!isNew && !q.data) || !group.data || !groupId) return <ItemSkeleton />
  const initial = q.data ? { ...q.data, cost: q.data.cost ?? { value: 0, currency: 'UAH' as const } } : blankItem(groupId, group.data)
  return <ItemForm key={`${id}:${q.dataUpdatedAt}`} detail={q.data ?? null} initial={initial} tab={tab} setTab={setTab} />
}

function ItemSkeleton() {
  return (
    <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] phone:grid-cols-1 gap-[14px]" aria-busy="true">
      <Skeleton className="h-[540px] rounded-lg" />
      <div className="flex flex-col gap-[14px]">
        <Skeleton className="h-[230px] rounded-lg" />
        <Skeleton className="h-[220px] rounded-lg" />
      </div>
    </div>
  )
}

function ItemForm({ detail, initial, tab, setTab }: { detail: ItemDetail | null; initial: Item; tab: Tab; setTab: (t: Tab) => void }) {
  const { canEdit, canSeeFinance } = useNomAccess()
  const navigate = useNavigate()
  const isNew = detail === null
  const [draft, setDraft] = useState<Item>(() => structuredClone(initial))
  const group = useGroup(draft.groupId)
  const g = group.data
  const tree = useTree()
  const eq = useEquipment()
  const fx = useFx()
  const sup = useSuppliers()
  const usage = useModeUsage()
  const save = useSaveItem()
  const duplicate = useDuplicateItem()

  const [costText, setCostText] = useState(() => (initial.cost.value ? nDec(initial.cost.value, initial.cost.value < 1 ? 3 : 2) : ''))
  const [tiersText, setTiersText] = useState<TierText>(() => tierText(initial.tiers ?? g?.tiers ?? []))
  const [thickText, setThickText] = useState(() => (initial.thickness ? nNum(initial.thickness, 3) : ''))
  const [warn, setWarn] = useState<{ mode: string; machine: string; products: string[] }[] | null>(null)
  const [errors, setErrors] = useState<Record<string, string>>({})
  usePageTitle(draft.name || (isNew ? 'Нова позиція' : null))

  const up = (p: Partial<Item>) => setDraft((d) => ({ ...d, ...p }))
  const roll = draft.carrier === 'roll'
  const cup = pieces(g) ? (draft.cup ?? null) : null
  const individual = draft.tiers !== null
  const rates = fx.data ?? { EUR: 55, USD: 50, UAH: 1 }
  const cost = draft.customerOwned ? 0 : parseNum(costText)
  const cu = cost >= 0 ? costUah({ value: cost, currency: draft.cost.currency }, rates) : NaN
  const groupRoll = g?.roll ?? null
  const rollParams: RollParams | null = draft.roll ?? groupRoll
  const k = roll && rollParams ? kRoll((draft.rollWidths[0]?.lengthM ?? 30) * 1000, rollParams.rollWasteMm) : 1
  const tiers = individual ? tiersText.map((t) => ({ mult: parseNum(t.mult), round: parseNum(t.round) })) : (g?.tiers ?? [])
  const fin: Finishing = draft.finishing ?? g?.finishing ?? { print: [], cut: [], coatings: [] }
  const setFin = (fn: (f: Finishing) => Finishing) => up({ finishing: fn(structuredClone(fin)) })
  const groups = (tree.data ?? []).filter((n) => n.kind === 'group').sort((a, b) => a.name.localeCompare(b.name, 'uk'))

  const typed = [draft, costText, tiersText, thickText]
  // the form as it was opened: the same expressions as the first values of the state
  const [opened] = useState(() => JSON.stringify(typed))
  const dirty = JSON.stringify(typed) !== opened
  const passing = useRef(false)
  const closing = useRef(false)
  const close = () => void navigate('/catalog/nomenclature')

  // ---- save: validation → warning about disabled default modes used by constructor products → PUT / POST
  const disabledDefaults = () => {
    const before = initial.finishing ?? g?.finishing
    const after = fin
    const enabled = (f: Finishing | undefined, eqId: string, mode: string) => [...(f?.print ?? []), ...(f?.cut ?? [])].some((b) => b.equipmentId === eqId && b.modes.includes(mode))
    return (usage.data ?? [])
      .filter((u) => enabled(before, u.equipmentId, u.modeId) && !enabled(after, u.equipmentId, u.modeId))
      .map((u) => {
        const m = eq.data?.find((e) => e.id === u.equipmentId)
        return { mode: m?.modes.find((x) => x.id === u.modeId)?.name ?? u.modeId, machine: m?.short ?? u.equipmentId, products: u.products }
      })
  }

  const doSave = () => {
    setWarn(null)
    const body: Item & { isNew?: boolean } = {
      ...draft,
      name: draft.name.trim(),
      shortName: draft.shortName.trim(),
      cost: { ...draft.cost, value: cost },
      tiers: individual ? tiers : null,
      finishing: draft.finishing,
      ...(g?.service ? { sizes: [], rollWidths: [], carrier: 'sheet' as const } : {}),
      thickness: parseNum(thickText) > 0 ? parseNum(thickText) : null,
      attributes: Object.fromEntries((g?.attributes ?? []).map((key) => [key, (draft.attributes?.[key] ?? '').trim()]).filter(([, v]) => v)),
      cup,
      isNew,
    }
    save.mutateAsync(body).then(
      (res) => {
        toast.success(isNew ? `Позицію «${res.name}» створено` : `Позицію «${res.name}» збережено`)
        passing.current = closing.current || isNew
        if (closing.current) close()
        else if (isNew) navigate(`/catalog/nomenclature/${res.id}`, { replace: true })
      },
      (e) => toast.error('Не вдалося зберегти позицію', { description: e.message }),
    )
  }

  const submit = () => {
    const e: Record<string, string> = {}
    if (!draft.name.trim()) e.name = 'Вкажіть назву'
    if (!(cost >= 0)) e.cost = 'Вкажіть собівартість'
    if (individual) tiers.forEach((t, i) => (!(t.mult > 0) || !(t.round > 0)) && (e[`t${i}`] = '!'))
    if (!g?.service && !roll && draft.sizes.some((s) => (pieces(g) ? s.w > 0 !== s.h > 0 : !(s.w > 0) || !(s.h > 0)))) e.sizes = 'Вкажіть розміри'
    if (cup && CUP_FIELDS.some(([key]) => !(cup[key] > 0))) e.cup = 'Вкажіть розміри чашки'
    if (!g?.service && roll && draft.rollWidths.some((w) => !(w.width > 0) || !(w.lengthM > 0))) e.sizes = 'Вкажіть ширину й довжину рулону'
    setErrors(e)
    if (Object.keys(e).length) {
      setTab('data')
      return toast.error('Перевірте поля позиції')
    }
    const w = disabledDefaults()
    if (w.length) setWarn(w)
    else doSave()
  }

  const unitLabel = g ? (g.unit === 'sheet' ? '' : UNIT_LABEL[g.unit]) : ''

  return (
    <>
      <LeaveGuard dirty={canEdit && dirty} passing={passing} name={draft.name.trim() || 'Нова позиція'} />
      {/* ---- action row ---- */}
      <div className="flex min-h-9 flex-wrap items-center gap-2">
        {canEdit && (
          <DocActions
            dirty={dirty}
            create={isNew}
            canSave={Boolean(usage.data)}
            busy={save.isPending}
            onClose={close}
            onSave={(stop) => {
              closing.current = stop
              submit()
            }}
          />
        )}
        <PageTabs
          value={tab}
          onChange={setTab}
          tabs={[
            { value: 'data', label: 'Дані' },
            { value: 'stock', label: 'Рух залишку', disabled: isNew },
            { value: 'history', label: 'Історія цін', disabled: isNew },
          ]}
        />
        <div className="ml-auto flex items-center gap-1">
          <IconAction
            label="Дублювати"
            icon={Copy}
            disabled={isNew || !canEdit}
            onClick={() =>
              detail &&
              duplicate.mutate(detail.id, {
                onSuccess: (c) => {
                  toast.success(`Створено копію «${detail.name}»`)
                  navigate(`/catalog/nomenclature/${c.id}`)
                },
                onError: (e) => toast.error('Не вдалося дублювати', { description: e.message }),
              })
            }
          />
          <IconAction label="Хронологія змін" icon={History} disabled={isNew} onClick={() => notImplemented(`Хронологія змін «${draft.name}»`)} />
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-auto" style={{ '--field-bg': 'var(--card)' } as React.CSSProperties}>
        {tab === 'stock' && detail && <StockTab itemId={detail.id} itemName={detail.name} isRoll={detail.carrier === 'roll'} widthIds={detail.rollWidths.map((w) => w.id)} rollWasteMm={rollParams?.rollWasteMm ?? 750} />}
        {tab === 'history' && detail && <PriceHistory versions={detail.priceHistory} />}
        {tab === 'data' && (
          <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] phone:grid-cols-1 items-start gap-[14px]">
            {/* ---- left: Назва і облік ---- */}
            {/* native controls inside of a disabled fieldset are read-only */}
            <fieldset disabled={!canEdit} className="m-0 min-w-0 border-none p-0 [&_[data-slot=field]_:is(input,button):disabled]:bg-background [&_[data-slot=field]_:is(input,button):disabled]:text-muted-foreground [&_[data-slot=field]_:is(input,button):disabled]:opacity-100">
              <NomCard title="Назва і облік">
                <Field label="Назва" error={errors.name}>
                  <Input value={draft.name} onChange={(e) => up({ name: e.target.value })} aria-invalid={Boolean(errors.name)} autoFocus={isNew} />
                </Field>
                <Field label="Коротка назва">
                  <Input value={draft.shortName} onChange={(e) => up({ shortName: e.target.value })} />
                </Field>
                <Field label="Група">
                  <Select value={draft.groupId} onValueChange={(groupId) => up({ groupId })}>
                    <SelectTrigger className={SELECT_TRIGGER}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {groups.map((x) => (
                        <SelectItem key={x.id} value={x.id}>
                          {x.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <div className="grid grid-cols-2 phone:grid-cols-1 gap-4">
                  <Field label="ID">
                    <Input value={isNew ? '' : String(draft.id)} disabled className={DISABLED} />
                  </Field>
                  <Field label="Постачальник">
                    <SupplierPicker value={draft.supplierId} options={sup.data ?? []} onChange={(supplierId) => up({ supplierId })} />
                  </Field>
                </div>
                <div className="grid grid-cols-[minmax(0,1fr)_256px] phone:grid-cols-1 gap-4">
                  <Field label="Артикул">
                    <Input value={draft.article} onChange={(e) => up({ article: e.target.value })} />
                  </Field>
                  <Field label={DRY_LABEL}>
                    {/* empty = the group's value (shown as the placeholder); a value overrides it */}
                    <InputWithUnit
                      unit="год"
                      aria-label={`${DRY_LABEL}, год`}
                      placeholder={String(g?.dryHours ?? 0)}
                      value={draft.dryHours ?? ''}
                      onChange={(e) => {
                        const v = e.target.value.replace(/\D/g, '')
                        up({ dryHours: v === '' ? null : Number(v) })
                      }}
                      className={UNIT_INPUT}
                    />
                  </Field>
                </div>
                <Field label="Опис">
                  <textarea value={draft.description ?? ''} maxLength={500} rows={3} onChange={(e) => up({ description: e.target.value })} className={cn(inputClass, 'h-auto min-h-[84px] resize-y pt-3.5 leading-5')} />
                </Field>
                {(g?.attributes?.length ?? 0) > 0 && (
                  <>
                    <CardRule />
                    <div className="grid grid-cols-2 gap-4">
                      {g!.attributes!.map((key, n) => (
                        <Field key={key} label={key}>
                          <Input list={`attr-${n}`} aria-label={key} value={draft.attributes?.[key] ?? ''} onChange={(e) => up({ attributes: { ...draft.attributes, [key]: e.target.value } })} />
                          <datalist id={`attr-${n}`}>
                            {(g!.swatches?.[key] ? colorValues({ attributes: g!.attributes!, swatches: g!.swatches }, g!.items, key) : attributeValuesOf(g!.items, key)).map((v) => (
                              <option key={v} value={v} />
                            ))}
                          </datalist>
                        </Field>
                      ))}
                    </div>
                  </>
                )}
                {pieces(g) && (
                  <>
                    <CardRule />
                    <label className="flex items-center justify-between text-sm font-semibold">
                      Розміри чашки
                      <Switch checked={cup !== null} onCheckedChange={(v) => up({ cup: v ? { ...BLANK_CUP } : null })} />
                    </label>
                    {cup && (
                      <>
                        <div className="grid grid-cols-2 gap-x-4 gap-y-2.5">
                          {CUP_FIELDS.map(([key, label]) => (
                            <Field key={key} label={label}>
                              <InputWithUnit unit="мм" aria-label={label} value={cup[key] || ''} onChange={(e) => up({ cup: { ...cup, [key]: Number(e.target.value.replace(/\D/g, '')) || 0 } })} className={UNIT_INPUT} />
                            </Field>
                          ))}
                        </div>
                        {errors.cup && <p className="m-0 text-xs text-destructive">{errors.cup}</p>}
                        <label className="flex items-center justify-between text-[13px]">
                          Ручка в колір чашки
                          <Switch checked={cup.colorHandle} onCheckedChange={(colorHandle) => up({ cup: { ...cup, colorHandle } })} />
                        </label>
                      </>
                    )}
                  </>
                )}
                {!g?.service && (
                  <>
                    <CardRule />
                    <div className="flex flex-col gap-1.5">
                      <span className="text-xs leading-4 font-medium text-field-label">Носій</span>
                      <WideSegmented
                        value={draft.carrier}
                        onChange={(carrier) =>
                          up({
                            carrier,
                            sizes: carrier === 'sheet' && !draft.sizes.length ? [{ id: `s${Date.now()}`, w: 320, h: 450, stock: 0 }] : draft.sizes,
                            rollWidths: carrier === 'roll' && !draft.rollWidths.length ? [{ id: `w${Date.now()}`, width: 610, lengthM: 30, restMp: 0 }] : draft.rollWidths,
                          })
                        }
                        options={[
                          { value: 'sheet', label: 'Аркуш' },
                          { value: 'roll', label: 'Рулон' },
                        ]}
                      />
                    </div>
                    {roll ? (
                      <RollRows draft={draft} isNew={isNew} up={up} error={errors.sizes} />
                    ) : (
                      <SizeRows draft={draft} unit={pieces(g) ? 'шт' : 'арк'} isNew={isNew} up={up} error={errors.sizes} />
                    )}
                    {!roll && !pieces(g) && (
                      <Field label="Товщина" className="w-[180px]">
                        <InputWithUnit unit="мм" aria-label="Товщина" inputMode="decimal" value={thickText} onChange={(e) => setThickText(e.target.value.replace(/[^\d.,]/g, ''))} className={UNIT_INPUT} />
                      </Field>
                    )}
                    <label className="flex items-center justify-between text-[13px]">
                      Матеріал замовника
                      <Switch checked={Boolean(draft.customerOwned)} onCheckedChange={(customerOwned) => up({ customerOwned })} />
                    </label>
                  </>
                )}
                {roll && rollParams && (
                  <>
                    <CardRule />
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-semibold">Відходи</span>
                      <label className="flex items-center gap-2.5 text-[13px]">
                        Як у групі
                        <Switch checked={draft.roll === null} onCheckedChange={(v) => up({ roll: v ? null : { ...(groupRoll ?? rollParams) } })} />
                      </label>
                    </div>
                    <div className="grid grid-cols-2 gap-x-4 gap-y-2.5">
                      {(
                        [
                          ['loadMm', 'Заправка на сеанс'],
                          ['layoutMarginMm', 'Поле на розкладку'],
                          ['sideMarginMm', 'Поля по ширині'],
                          ['rollWasteMm', 'Відхід на рулон'],
                        ] as [keyof RollParams, string][]
                      ).map(([key, label]) => (
                        <Field key={key} label={label}>
                          <InputWithUnit
                            unit="мм"
                            disabled={draft.roll === null}
                            className={cn(UNIT_INPUT, DISABLED)}
                            value={rollParams[key]}
                            onChange={(e) => up({ roll: { ...rollParams, [key]: Number(e.target.value.replace(/\D/g, '')) || 0 } })}
                          />
                        </Field>
                      ))}
                    </div>
                  </>
                )}
              </NomCard>
            </fieldset>

            {/* ---- right: Ціна + Оздоблення ---- */}
            <div className="flex min-w-0 flex-col gap-[14px]">
              <NomCard
                title={
                  <>
                    {roll ? 'Ціна за м²' : 'Ціна'}
                    {roll && <span className="num text-[13px] font-normal text-muted-foreground">· коеф. рулону ×{nDec(k, 3)}</span>}
                    {individual && <span className="inline-flex h-5 items-center rounded-[4px] border bg-background px-1.5 text-xs font-medium">індивідуальні</span>}
                  </>
                }
                actions={
                  individual && canEdit ? (
                    <Button variant="ghost" size="sm" onClick={() => up({ tiers: null })}>
                      <Undo2 />
                      Скинути до групи
                    </Button>
                  ) : undefined
                }
                bodyClassName="gap-0 p-0"
              >
                {canSeeFinance && (
                  <fieldset disabled={!canEdit} className="m-0 flex min-w-0 items-center gap-2 border-none px-4 pt-3 pb-2">
                    <Field label="Собівартість" error={errors.cost} className="w-[130px]">
                      <Input value={draft.customerOwned ? '0' : costText} disabled={draft.customerOwned} className={DISABLED} inputMode="decimal" onChange={(e) => setCostText(e.target.value)} aria-invalid={Boolean(errors.cost)} />
                    </Field>
                    <Field label="Валюта" className="w-[96px]">
                      <Select value={draft.cost.currency} onValueChange={(c) => up({ cost: { ...draft.cost, currency: c as Currency } })}>
                        <SelectTrigger className={SELECT_TRIGGER}>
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
                    <span className="num pt-2 pl-2 text-xs text-muted-foreground">
                      = {Number.isFinite(cu) ? uah2(cu) : '—'}
                      {roll ? '/м²' : ''}
                    </span>
                    <label className="ml-auto flex items-center gap-2.5 pt-2 text-[13px]">
                      Індивідуальні множники
                      <Switch
                        checked={individual}
                        onCheckedChange={(v) => {
                          if (v) setTiersText(tierText(g?.tiers ?? []))
                          up({ tiers: v ? (g?.tiers ?? []).map((t) => ({ ...t })) : null })
                        }}
                      />
                    </label>
                  </fieldset>
                )}
                <PriceTable known={canSeeFinance ? null : (detail?.prices ?? [])} unitLabel={unitLabel} tiers={tiers} tiersText={tiersText} individual={individual && canEdit} cost={cu} errors={errors} onTier={(i, p) => setTiersText((t) => t.map((x, j) => (j === i ? { ...x, ...p } : x)))} />
              </NomCard>

              <FinishingCard canEdit={canEdit} fin={fin} setFin={setFin} equipment={eq.data ?? []} coatingGroups={coatingGroupsOf(tree.data ?? [])} />
            </div>
          </div>
        )}
      </div>

      <Dialog open={warn !== null} onOpenChange={(v) => !v && setWarn(null)}>
        <DialogContent role="alertdialog" className="w-[520px] sm:max-w-[520px]" showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>Вимкнені режими використовуються у виробах</DialogTitle>
            <DialogDescription>Ці режими стоять за замовчуванням у виробах конструктора:</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col text-sm">
            {warn?.map((w) => (
              <div key={`${w.machine}:${w.mode}`} className="flex flex-col gap-0.5 border-b py-2 last:border-b-0">
                <span className="font-medium">
                  {w.machine} · {w.mode}
                </span>
                <span className="text-muted-foreground">{w.products.join(', ')}</span>
              </div>
            ))}
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setWarn(null)}>
              Скасувати
            </Button>
            <Button onClick={doSave}>Зберегти</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

// ---------------------------------------------------------------- left card parts

function SizeRows({ draft, unit, isNew, up, error }: { draft: Item; unit: string; isNew: boolean; up: (p: Partial<Item>) => void; error?: string }) {
  const set = (id: string, p: Partial<Item['sizes'][number]>) => up({ sizes: draft.sizes.map((s) => (s.id === id ? { ...s, ...p } : s)) })
  const num = (v: string) => Number(v.replace(/\D/g, '')) || 0
  return (
    <div className="flex flex-col gap-2.5">
      {draft.sizes.map((s) => (
        <div key={s.id} className="grid grid-cols-[repeat(3,minmax(0,1fr))_40px] items-end gap-2.5">
          <Field label="Ширина">
            <InputWithUnit unit="мм" value={s.w || ''} onChange={(e) => set(s.id, { w: num(e.target.value) })} className={UNIT_INPUT} />
          </Field>
          <Field label="Висота">
            <InputWithUnit unit="мм" value={s.h || ''} onChange={(e) => set(s.id, { h: num(e.target.value) })} className={UNIT_INPUT} />
          </Field>
          <Field label="Залишок">
            <InputWithUnit unit={unit} disabled={!isNew} value={nInt(s.stock)} onChange={(e) => set(s.id, { stock: num(e.target.value) })} className={cn(UNIT_INPUT, DISABLED)} />
          </Field>
          <Button variant="ghost" size="icon" aria-label="Прибрати розмір" disabled={draft.sizes.length === 1} onClick={() => up({ sizes: draft.sizes.filter((x) => x.id !== s.id) })}>
            <X />
          </Button>
        </div>
      ))}
      {error && <p className="m-0 text-xs text-destructive">{error}</p>}
      <Button variant="ghost" size="sm" className="self-start font-medium text-primary hover:text-primary" onClick={() => up({ sizes: [...draft.sizes, { id: `s${Date.now()}`, w: 0, h: 0, stock: 0 }] })}>
        <Plus />
        Розмір
      </Button>
    </div>
  )
}

function RollRows({ draft, isNew, up, error }: { draft: Item; isNew: boolean; up: (p: Partial<Item>) => void; error?: string }) {
  const set = (id: string, p: Partial<Item['rollWidths'][number]>) => up({ rollWidths: draft.rollWidths.map((w) => (w.id === id ? { ...w, ...p } : w)) })
  const num = (v: string) => Number(v.replace(',', '.').replace(/[^\d.]/g, '')) || 0
  return (
    <div className="flex flex-col">
      <SortableRows ids={draft.rollWidths.map((w) => w.id)} onReorder={(ids) => up({ rollWidths: ids.map((id) => draft.rollWidths.find((w) => w.id === id)!) })} rowClassName="rounded-md">
        {(id, h) => {
          const w = draft.rollWidths.find((x) => x.id === id)!
          return (
            <div className="grid grid-cols-[16px_repeat(3,minmax(0,1fr))_40px] items-end gap-2.5 pb-2.5">
              <span className="flex h-10 items-center">
                <Grip h={h} label={`Перемістити рулон ${w.width} мм`} />
              </span>
              <Field label="Ширина">
                <InputWithUnit unit="мм" value={w.width || ''} onChange={(e) => set(id, { width: num(e.target.value) })} className={UNIT_INPUT} />
              </Field>
              <Field label="Довжина">
                <InputWithUnit unit="м" value={w.lengthM || ''} onChange={(e) => set(id, { lengthM: num(e.target.value) })} className={UNIT_INPUT} />
              </Field>
              <Field label="Залишок">
                <InputWithUnit unit="м.п." disabled={!isNew} value={isNew ? w.restMp || '' : nDec(w.restMp, 1)} onChange={(e) => set(id, { restMp: num(e.target.value) })} className={cn(UNIT_INPUT, 'pr-14', DISABLED)} />
              </Field>
              <Button variant="ghost" size="icon" aria-label="Прибрати рулон" disabled={draft.rollWidths.length === 1} onClick={() => up({ rollWidths: draft.rollWidths.filter((x) => x.id !== id) })}>
                <X />
              </Button>
            </div>
          )
        }}
      </SortableRows>
      {error && <p className="m-0 text-xs text-destructive">{error}</p>}
      <Button variant="ghost" size="sm" className="self-start font-medium text-primary hover:text-primary" onClick={() => up({ rollWidths: [...draft.rollWidths, { id: `w${Date.now()}`, width: 0, lengthM: 30, restMp: 0 }] })}>
        <Plus />
        Рулон
      </Button>
    </div>
  )
}

function SupplierPicker({ value, options, onChange }: { value: string | null; options: { id: string; name: string }[]; onChange: (id: string) => void }) {
  const [open, setOpen] = useState(false)
  const current = options.find((o) => o.id === value)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" role="combobox" aria-expanded={open} className={cn(inputClass, 'flex cursor-pointer items-center justify-between gap-2 text-left')}>
          <span className={cn('min-w-0 truncate', !current && 'text-muted-foreground')}>{current?.name ?? 'Виберіть постачальника'}</span>
          <ChevronDown className="size-4 flex-none opacity-50" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-(--radix-popover-trigger-width) p-0">
        <Command>
          <CommandInput placeholder="Пошук постачальника" />
          <CommandList>
            <CommandEmpty>Не знайдено</CommandEmpty>
            <CommandGroup>
              {options.map((o) => (
                <CommandItem
                  key={o.id}
                  value={o.name}
                  onSelect={() => {
                    onChange(o.id)
                    setOpen(false)
                  }}
                >
                  <span className="truncate">{o.name}</span>
                  {o.id === value && <Check className="ml-auto" />}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}

// ---------------------------------------------------------------- right card parts

function PriceTable({
  known,
  unitLabel,
  tiers,
  tiersText,
  individual,
  cost,
  errors,
  onTier,
}: {
  /** the server's prices when the cost and the multipliers are hidden */
  known: number[] | null
  unitLabel: string
  tiers: { mult: number; round: number }[]
  tiersText: TierText
  individual: boolean
  cost: number
  errors: Record<string, string>
  onTier: (i: number, p: Partial<TierText[number]>) => void
}) {
  const prices = known ?? tiers.map((t) => (Number.isFinite(cost) && t.mult > 0 && t.round > 0 ? tierPrice(cost, t) : null))
  const cellIn = 'h-[26px] w-full rounded-md border border-input-soft bg-background px-1 text-right text-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-invalid:border-destructive'
  const td = 'h-[26px] px-1 text-center'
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
          <th className="h-[26px] pl-4 text-left font-normal">{unitLabel}</th>
          {TIERS.map((t) => (
            <th key={t} className="h-[26px] px-1 text-center font-normal">
              {t}+
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="[&>tr>td:last-child]:pr-3">
        {!known && (
          <>
            <tr className="border-b">
              <td className="h-[30px] pl-4 text-muted-foreground">Множник</td>
              {tiers.map((t, i) => (
                <td key={i} className={cn(td, !individual && 'text-muted-foreground')}>
                  {individual ? (
                    <input aria-label={`Множник ${TIERS[i]}+`} aria-invalid={Boolean(errors[`t${i}`])} className={cellIn} value={tiersText[i]?.mult ?? ''} onChange={(e) => onTier(i, { mult: e.target.value })} />
                  ) : (
                    nNum(t.mult, 3)
                  )}
                </td>
              ))}
            </tr>
            <tr className="border-b">
              <td className="h-[30px] pl-4 text-muted-foreground">Заокр., ₴</td>
              {tiers.map((t, i) => (
                <td key={i} className={cn(td, !individual && 'text-muted-foreground')}>
                  {individual ? (
                    <input aria-label={`Заокруглення ${TIERS[i]}+`} aria-invalid={Boolean(errors[`t${i}`])} className={cellIn} value={tiersText[i]?.round ?? ''} onChange={(e) => onTier(i, { round: e.target.value })} />
                  ) : (
                    nNum(t.round, 2)
                  )}
                </td>
              ))}
            </tr>
          </>
        )}
        <tr className={cn(!known && 'border-b')}>
          <td className="h-[26px] pl-4 text-muted-foreground">Ціна, ₴</td>
          {prices.map((p, i) => (
            <td key={i} className={cn(td, 'font-semibold')}>
              {p === null ? '—' : nInt(p)}
            </td>
          ))}
        </tr>
        {!known && (
          <tr>
            <td className="h-[26px] pl-4 text-muted-foreground">Маржа</td>
            {prices.map((p, i) => (
              <td key={i} className={cn(td, 'text-muted-foreground')}>
                {p === null ? '—' : pct(margin(p, cost))}
              </td>
            ))}
          </tr>
        )}
      </tbody>
    </table>
  )
}

function FinishingCard({ canEdit, fin, setFin, equipment, coatingGroups }: { canEdit: boolean; fin: Finishing; setFin: (fn: (f: Finishing) => Finishing) => void; equipment: Equipment[]; coatingGroups: NomNode[] }) {
  const [tab, setTab] = useState<'print' | 'cut' | 'coat'>('print')
  const [machine, setMachine] = useState<Record<string, string>>({})
  const [adding, setAdding] = useState<SourceKind | null>(null)
  const binds = tab === 'coat' ? [] : fin[tab]
  const activeId = tab === 'coat' ? '' : binds.find((b) => b.equipmentId === machine[tab])?.equipmentId ?? binds[0]?.equipmentId ?? ''
  const active = binds.find((b) => b.equipmentId === activeId)
  const m = equipment.find((e) => e.id === activeId)
  // enabled modes in priority order, then the switched-off ones in the machine's order
  const rowIds = useMemo(() => (m && active ? [...active.modes, ...m.modes.map((x) => x.id).filter((id) => !active.modes.includes(id))] : []), [m, active])

  const setModes = (modes: string[]) => setFin((f) => (tab === 'coat' ? f : { ...f, [tab]: f[tab].map((b) => (b.equipmentId === activeId ? { ...b, modes } : b)) }))

  return (
    <NomCard
      title="Оздоблення"
      actions={
        <PageTabs
          small
          value={tab}
          onChange={setTab}
          tabs={[
            { value: 'print', label: 'Друк' },
            { value: 'cut', label: 'Порізка' },
            { value: 'coat', label: 'Покриття' },
          ]}
        />
      }
      bodyClassName="gap-2 px-4 py-2.5"
    >
      {tab === 'coat' ? (
        <div className="flex flex-wrap items-center gap-1.5 py-1">
          {fin.coatings.map((c) => {
            const name = coatingGroups.find((g) => g.id === c.groupId)?.name ?? c.groupId
            if (!canEdit) return <ValueChip key={c.groupId}>{name}</ValueChip>
            return (
              <RemovableChip key={c.groupId} label={`Прибрати «${name}»`} onRemove={() => setFin((f) => ({ ...f, coatings: f.coatings.filter((x) => x.groupId !== c.groupId) }))}>
                {name}
              </RemovableChip>
            )
          })}
          {canEdit && (
            <Button variant="outline" size="sm" className="h-[26px] rounded-[5px] px-2 text-xs" onClick={() => setAdding('coat')}>
              <Plus />
              Покриття
            </Button>
          )}
        </div>
      ) : (
        <>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[13px] text-muted-foreground">Обладнання</span>
            <span className="flex items-center gap-0.5 rounded-lg bg-muted p-[3px]">
              {binds.map((b) => {
                const on = b.equipmentId === activeId
                return (
                  <button
                    key={b.equipmentId}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setMachine((x) => ({ ...x, [tab]: b.equipmentId }))}
                    className={cn('h-[26px] cursor-pointer rounded-md border-none px-2.5 text-[13px] font-medium', on ? 'bg-background text-foreground shadow-xs' : 'bg-transparent text-muted-foreground hover:text-foreground')}
                  >
                    {equipment.find((e) => e.id === b.equipmentId)?.short ?? b.equipmentId}
                  </button>
                )
              })}
              {canEdit && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button type="button" aria-label="Додати обладнання" onClick={() => setAdding(tab)} className="inline-flex size-[26px] cursor-pointer items-center justify-center rounded-md border-none bg-transparent text-muted-foreground hover:text-foreground">
                      <Plus className="size-4" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent>Додати обладнання</TooltipContent>
                </Tooltip>
              )}
            </span>
          </div>
          {m && active ? (
            <div className="-mx-4 flex flex-col">
              <SortableRows ids={rowIds} onReorder={(ids) => setModes(ids.filter((id) => active.modes.includes(id)))} rowClassName="border-b last:border-b-0">
                {(id, h) => {
                  const mode = m.modes.find((x) => x.id === id)
                  // required / non-toggleable options of the machine stay on
                  const locked = Boolean(mode && (mode.required || !mode.toggleable))
                  const on = active.modes.includes(id) || locked
                  const name = mode?.name ?? id
                  return (
                    <div className="flex h-7 items-center gap-2 px-4 text-[13px]">
                      {canEdit && <Grip h={h} label={`Перемістити «${name}»`} />}
                      <span className={cn('flex min-w-0 flex-1 items-center gap-1 truncate', !on && 'text-muted-foreground')}>
                        {name}
                        {tab === 'print' && active.modes[0] === id && <DefaultMark />}
                      </span>
                      <Switch checked={on} disabled={locked || !canEdit} aria-label={name} onCheckedChange={(v) => setModes(v ? [...active.modes, id] : active.modes.filter((x) => x !== id))} />
                    </div>
                  )
                }}
              </SortableRows>
            </div>
          ) : (
            <p className="m-0 py-1 text-[13px] text-muted-foreground">Обладнання не додано</p>
          )}
        </>
      )}
      <AddSourceDialog
        kind={adding}
        onClose={() => setAdding(null)}
        excludeIds={adding === 'coat' ? fin.coatings.map((c) => c.groupId) : adding ? fin[adding].map((b) => b.equipmentId) : []}
        coatingGroups={coatingGroups}
        onAddEquipment={(b) => {
          const kind = adding === 'cut' ? 'cut' : 'print'
          setFin((f) => ({ ...f, [kind]: [...f[kind], b] }))
          setMachine((x) => ({ ...x, [kind]: b.equipmentId }))
        }}
        onAddCoating={(b) => setFin((f) => ({ ...f, coatings: [...f.coatings, b] }))}
      />
    </NomCard>
  )
}

// ---------------------------------------------------------------- small controls

function PageTabs<T extends string>({ value, onChange, tabs, small }: { value: T; onChange: (v: T) => void; tabs: { value: T; label: string; disabled?: boolean }[]; small?: boolean }) {
  return (
    <div role="tablist" className={cn('inline-flex items-center gap-0.5 rounded-lg bg-muted p-[3px]', small ? 'h-8' : 'ml-1 h-9')}>
      {tabs.map((t) => {
        const on = value === t.value
        return (
          <button
            key={t.value}
            type="button"
            role="tab"
            aria-selected={on}
            disabled={t.disabled}
            onClick={() => onChange(t.value)}
            className={cn(
              'inline-flex cursor-pointer items-center rounded-md border-none px-3 text-[13px] font-medium whitespace-nowrap disabled:cursor-default disabled:opacity-50',
              small ? 'h-[26px]' : 'h-[30px]',
              on ? 'bg-background text-foreground shadow-xs' : 'bg-transparent text-muted-foreground hover:text-foreground',
            )}
          >
            {t.label}
          </button>
        )
      })}
    </div>
  )
}

function WideSegmented<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[] }) {
  return (
    <div role="radiogroup" aria-label="Носій" className="grid grid-cols-2 gap-0.5 rounded-md bg-muted p-0.5">
      {options.map((o) => {
        const on = o.value === value
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(o.value)}
            className={cn('h-7 cursor-pointer rounded-sm border-none text-[13px] font-medium', on ? 'bg-background text-foreground shadow-xs' : 'bg-transparent text-muted-foreground hover:text-foreground')}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}

function IconAction({ label, icon: Icon, disabled, onClick }: { label: string; icon: typeof Plus; disabled?: boolean; onClick: () => void }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span>
          <Button variant="ghost" size="icon" aria-label={label} disabled={disabled} onClick={onClick}>
            <Icon />
          </Button>
        </span>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}
