import { CircleAlert, Copy, History, LayoutGrid, Plus, Upload, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useBlocker, useNavigate, useParams, useSearchParams } from 'react-router'
import { toast } from 'sonner'

import { DocActions } from '@/components/shared/DocActions'
import { StateBlock } from '@/components/shared/StateBlock'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog'
import { Field, InputWithUnit } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { BranchField } from '@/features/branches/BranchField'
import { useBranchScope } from '@/features/branches/scope'
import { useFx } from '@/features/nomenclature/api'
import { nDec } from '@/features/nomenclature/format'
import { CardRule, NomCard } from '@/features/nomenclature/parts'
import { ApiError } from '@/lib/api'
import { inputClass } from '@/lib/fieldStyles'
import { usePageTitle } from '@/lib/usePageTitle'
import { cn } from '@/lib/utils'

import { useEquipmentAccess } from './access'
import { uploadFile, useDuplicateEquipment, useEquipmentItem, useSaveEquipment } from './api'
import { blankDraft, type DraftErrors, type EquipmentDraft, fromDraft, num, toDraft, validateDraft } from './draft'
import { DuplicateDialog } from './DuplicateDialog'
import { EquipIcon } from './EquipIcon'
import { HistorySheet } from './HistorySheet'
import { EQUIP_ICONS } from './icons'
import { OptionsCard } from './OptionsCard'
import { amortPerUnit } from './pricing'
import { TrainingCard } from './TrainingCard'
import type { Carrier, Currency, EquipmentDetail } from './types'

const DISABLED = 'disabled:bg-background disabled:text-muted-foreground'
const PIC_TYPES = ['image/jpeg', 'image/png', 'image/webp']
const PIC_MAX = 5 * 1024 * 1024

/** /workshop/equipment/:id — Equip-New / Equip-New-Icon / Equip-Card / Equip-Card-Roll. One form for every machine. */
export function EquipmentCard() {
  const { id = '' } = useParams()
  const [params] = useSearchParams()
  const isNew = id === 'new'
  const q = useEquipmentItem(isNew ? null : id)
  if (!isNew && q.isError)
    return (
      <section className="flex flex-1 rounded-lg border bg-card">
        <StateBlock className="flex-1" tone="error" icon={<CircleAlert />} title="Обладнання не знайдено" text={(q.error as Error).message} />
      </section>
    )
  if (!isNew && !q.data)
    return (
      <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] phone:grid-cols-1 gap-[14px]" aria-busy="true">
        <Skeleton className="h-[520px] rounded-lg" />
        <div className="flex flex-col gap-[14px]">
          <Skeleton className="h-[230px] rounded-lg" />
          <Skeleton className="h-[300px] rounded-lg" />
        </div>
      </div>
    )
  return <CardForm key={isNew ? 'new' : `${id}:${q.dataUpdatedAt}`} detail={q.data ?? null} folderId={params.get('folderId')} />
}

function CardForm({ detail, folderId }: { detail: EquipmentDetail | null; folderId: string | null }) {
  const { multi, branches, branchId } = useBranchScope()
  const [copying, setCopying] = useState(false)
  /** unfinished work of the machine that moves to another branch */
  const [moving, setMoving] = useState<string | null>(null)
  const navigate = useNavigate()
  const access = useEquipmentAccess()
  const fx = useFx()
  const save = useSaveEquipment()
  const duplicate = useDuplicateEquipment()
  const isNew = detail === null
  const [initial] = useState<EquipmentDraft>(() => (detail ? toDraft(detail) : blankDraft(folderId, branchId ?? '')))
  const [d, setD] = useState<EquipmentDraft>(initial)
  const [errors, setErrors] = useState<DraftErrors>({})
  const [history, setHistory] = useState(false)
  const leaving = useRef(false)
  /** «Зберегти і закрити»: also after the question about moving to another branch */
  const closing = useRef(false)
  const up = (p: Partial<EquipmentDraft>) => setD((x) => ({ ...x, ...p }))
  usePageTitle(d.name.trim() || (isNew ? 'Нове обладнання' : null))

  const dirty = JSON.stringify(d) !== JSON.stringify(initial)
  const canSave = access.canEdit && dirty && (!isNew || (d.name.trim() !== '' && d.carrier !== null && (!multi || d.branchId !== '')))
  const rates = fx.data ?? { EUR: 55, USD: 50, UAH: 1 }
  const amort = amortPerUnit(num(d.amortCost) || null, num(d.amortUnits) || null, d.amortCurrency, rates)

  // ask before leaving with unsaved changes (the constructor's pattern)
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && !leaving.current && currentLocation.pathname !== nextLocation.pathname)
  useEffect(() => {
    if (!dirty) return
    const h = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', h)
    return () => window.removeEventListener('beforeunload', h)
  }, [dirty])

  const submit = (move = false) => {
    const e = validateDraft(d)
    setErrors(e)
    if (Object.keys(e).length) return toast.error('Перевірте поля картки')
    save.mutateAsync({ id: detail?.id ?? null, body: fromDraft(d), move }).then(
      (res) => {
        setMoving(null)
        toast.success(isNew ? `«${res.name}» додано` : `«${res.name}» збережено`)
        if (closing.current) {
          leaving.current = true
          close()
        } else if (isNew) {
          leaving.current = true
          navigate(`/workshop/equipment/${res.id}`, { replace: true })
        }
      },
      (err) => {
        if (err instanceof ApiError && err.status === 409 && !move) return setMoving(err.detail)
        toast.error('Не вдалося зберегти', { description: err instanceof ApiError ? err.detail : undefined })
      },
    )
  }
  const copy = (to?: string) =>
    detail &&
    duplicate.mutate(
      { id: detail.id, branchId: to },
      {
        onSuccess: (c) => {
          toast.success(`Створено копію «${detail.name}»`)
          navigate(`/workshop/equipment/${c.id}`)
        },
      },
    )

  const close = () => void navigate('/workshop/equipment')

  return (
    <>
      {/* ---- action row ---- */}
      <div className="flex min-h-9 flex-wrap items-center gap-2">
        {access.canEdit && (
          <DocActions
            dirty={dirty}
            create={isNew}
            canSave={canSave}
            busy={save.isPending}
            onClose={close}
            onSave={(stop) => {
              closing.current = stop
              submit()
            }}
          />
        )}
        <div className="ml-auto flex items-center gap-1">
          <IconAction
            label="Дублювати"
            icon={Copy}
            disabled={isNew || !access.canEdit}
            onClick={() => (multi ? setCopying(true) : copy())}
          />
          <IconAction label="Хронологія змін" icon={History} disabled={isNew} onClick={() => setHistory(true)} />
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-auto" style={{ '--field-bg': 'var(--card)' } as React.CSSProperties}>
        <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] phone:grid-cols-1 items-start gap-[14px]">
          {/* ---- left ---- */}
          <div className="flex min-w-0 flex-col gap-[14px]">
            <NomCard title="Обладнання">
              <Picture d={d} up={up} canEdit={access.canEdit} />
              <Field label="Назва" error={errors.name}>
                <Input value={d.name} placeholder="Konica Minolta C4065" autoFocus={isNew} disabled={!access.canEdit} aria-invalid={Boolean(errors.name)} onChange={(e) => up({ name: e.target.value })} className={DISABLED} />
              </Field>
              <Field label="Коротка назва">
                <Input value={d.shortName} placeholder="4065" maxLength={10} disabled={!access.canEdit} onChange={(e) => up({ shortName: e.target.value })} className={DISABLED} />
              </Field>
              {multi && <BranchField value={d.branchId} branches={branches} disabled={!access.canEdit} onChange={(id) => up({ branchId: id })} />}
              <Field label="Опис">
                <textarea
                  value={d.description}
                  rows={3}
                  maxLength={1000}
                  disabled={!access.canEdit}
                  onChange={(e) => up({ description: e.target.value })}
                  className={cn(inputClass, 'h-auto min-h-[84px] resize-y pt-3.5 leading-5', DISABLED)}
                />
              </Field>
              {access.canSeeFinance && (
                <>
                  <CardRule className="mt-1.5" />
                  <div className="flex items-center justify-between pt-1">
                    <span className="text-sm font-semibold">Амортизація</span>
                    {amort > 0 && (
                      <span className="num text-xs text-muted-foreground">
                        {nDec(amort, 2)} ₴{d.unit.trim() ? ` / ${d.unit.trim()}` : ''}
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-[minmax(0,1fr)_96px] gap-x-2.5 gap-y-3.5">
                    <Field label="Вартість обладнання" error={errors.amortCost}>
                      <Input inputMode="decimal" placeholder="0" value={d.amortCost} disabled={!access.canEdit} aria-invalid={Boolean(errors.amortCost)} onChange={(e) => up({ amortCost: e.target.value })} className={DISABLED} />
                    </Field>
                    <Field label="Валюта">
                      <Select value={d.amortCurrency} disabled={!access.canEdit} onValueChange={(c) => up({ amortCurrency: c as Currency })}>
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
                    <Field label="Ресурс" error={errors.amortUnits}>
                      <Input inputMode="numeric" placeholder="0" value={d.amortUnits} disabled={!access.canEdit} aria-invalid={Boolean(errors.amortUnits)} onChange={(e) => up({ amortUnits: e.target.value })} className={DISABLED} />
                    </Field>
                    <Field label="Одиниця">
                      <Input placeholder="клік" value={d.unit} disabled={!access.canEdit} onChange={(e) => up({ unit: e.target.value })} className={DISABLED} />
                    </Field>
                  </div>
                </>
              )}
            </NomCard>
            <TrainingCard items={d.trainingMaterials} onChange={(trainingMaterials) => up({ trainingMaterials })} canEdit={access.canEdit} />
          </div>

          {/* ---- right ---- */}
          <div className="flex min-w-0 flex-col gap-[14px]">
            <Limits d={d} up={up} canEdit={access.canEdit} errors={errors} />
            <OptionsCard
              options={d.options}
              onChange={(options) => up({ options })}
              carrier={d.carrier}
              unit={d.unit.trim()}
              amort={amort}
              fx={rates}
              equipmentId={detail?.id ?? null}
              canEdit={access.canEdit}
              canSeeFinance={access.canSeeFinance}
              canSeePrices={access.canSeePrices}
              errors={errors}
            />
          </div>
        </div>
      </div>

      <HistorySheet machine={history && detail ? { id: detail.id, name: detail.name } : null} onClose={() => setHistory(false)} showCost={access.canSeeFinance} />

      <DuplicateDialog machine={copying ? detail : null} onClose={() => setCopying(false)} onPick={copy} />
      <Dialog open={moving !== null} onOpenChange={(v) => !v && setMoving(null)}>
        <DialogContent className="w-[440px] sm:max-w-[440px]" showCloseButton={false}>
          <DialogTitle className="text-xl leading-7">{moving}</DialogTitle>
          <DialogDescription>Вони залишаться в старій філії без машини: графік покаже їх серед робіт, які нема кому зробити.</DialogDescription>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setMoving(null)} autoFocus>
              Скасувати
            </Button>
            <Button disabled={save.isPending} onClick={() => submit(true)}>
              Перенести
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={blocker.state === 'blocked'} onOpenChange={(v) => !v && blocker.reset?.()}>
        <DialogContent className="w-[440px] sm:max-w-[440px]" showCloseButton={false}>
          <DialogTitle className="text-xl leading-7">Вийти без збереження?</DialogTitle>
          <DialogDescription>Зміни обладнання «{d.name || 'нове'}» буде втрачено.</DialogDescription>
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

/** Picture: «Завантажити» (JPG / PNG / WebP ≤ 5 МБ, or drop on the tile) or «Вибрати іконку»; each replaces the other. */
function Picture({ d, up, canEdit }: { d: EquipmentDraft; up: (p: Partial<EquipmentDraft>) => void; canEdit: boolean }) {
  const input = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const [pick, setPick] = useState(false)
  const load = async (f: File | undefined) => {
    if (!f) return
    if (!PIC_TYPES.includes(f.type)) return toast.error('Лише JPG, PNG або WebP')
    if (f.size > PIC_MAX) return toast.error('Зображення більше 5 МБ')
    try {
      const res = await uploadFile(f)
      up({ imageId: res.id, imageUrl: res.url, icon: null })
    } catch (e) {
      toast.error('Не вдалося завантажити зображення', { description: e instanceof ApiError ? e.detail : undefined })
    }
  }
  return (
    <div className="flex items-center gap-3.5">
      <div
        onDragOver={(e) => {
          if (!canEdit) return
          e.preventDefault()
          setOver(true)
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault()
          setOver(false)
          if (canEdit) void load(e.dataTransfer.files[0])
        }}
        className={cn('grid size-24 flex-none place-items-center overflow-hidden rounded-lg bg-muted text-foreground', over && 'ring-2 ring-primary')}
      >
        {d.imageUrl ? <img src={d.imageUrl} alt="" className="size-full object-cover" /> : <EquipIcon id={d.icon} className="size-10" />}
      </div>
      {canEdit && (
        <div className="flex flex-col gap-2">
          <Button variant="outline" onClick={() => input.current?.click()} className="justify-start">
            <Upload />
            Завантажити
          </Button>
          <Popover open={pick} onOpenChange={setPick}>
            <PopoverTrigger asChild>
              <Button variant="outline" className="justify-start" aria-label="Вибрати іконку">
                <LayoutGrid />
                Вибрати іконку
              </Button>
            </PopoverTrigger>
            <PopoverContent align="start" className="grid w-auto grid-cols-[repeat(8,40px)] gap-1 p-2">
              {EQUIP_ICONS.map((ic, i) => {
                const on = !d.imageUrl && d.icon === ic.id
                return (
                  <button
                    key={ic.id}
                    type="button"
                    aria-label={`Іконка ${i + 1}`}
                    aria-pressed={on}
                    onClick={() => {
                      up({ icon: ic.id, imageId: null, imageUrl: null })
                      setPick(false)
                    }}
                    className={cn('grid size-10 cursor-pointer place-items-center rounded-md border border-transparent bg-transparent p-0 text-foreground hover:bg-accent', on && 'border-primary text-primary')}
                  >
                    <EquipIcon id={ic.id} className="size-[22px]" />
                  </button>
                )
              })}
            </PopoverContent>
          </Popover>
          <input
            ref={input}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            hidden
            onChange={(e) => {
              void load(e.target.files?.[0])
              e.target.value = ''
            }}
          />
        </div>
      )}
    </div>
  )
}

/** «Технічні межі»: Носій · format (sheet) or roll width · Відступи · «Одиниць за довжиною аркуша» (sheet only). */
function Limits({ d, up, canEdit, errors }: { d: EquipmentDraft; up: (p: Partial<EquipmentDraft>) => void; canEdit: boolean; errors: DraftErrors }) {
  const mm = (k: 'minW' | 'minH' | 'maxW' | 'maxH' | 'rollMinW' | 'rollMaxW', label: string, ph: string) => (
    <Field label={label}>
      <InputWithUnit unit="мм" placeholder={ph} value={d[k]} disabled={!canEdit} onChange={(e) => up({ [k]: e.target.value.replace(/[^\d]/g, '') })} className={cn('pl-3.5 text-left', DISABLED)} />
    </Field>
  )
  const margin = (k: keyof EquipmentDraft['margins'], label: string) => (
    <Field label={label}>
      <InputWithUnit unit="мм" placeholder="0" value={d.margins[k]} disabled={!canEdit} onChange={(e) => up({ margins: { ...d.margins, [k]: e.target.value.replace(/[^\d]/g, '') } })} className={cn('pr-12 text-center', DISABLED)} />
    </Field>
  )
  return (
    <NomCard title="Технічні межі">
      <div className="flex flex-col gap-1.5">
        <span className="text-xs leading-4 font-medium text-field-label">Носій</span>
        <div role="radiogroup" aria-label="Носій" aria-invalid={Boolean(errors.carrier)} className={cn('grid grid-cols-2 gap-0.5 rounded-md bg-muted p-0.5', errors.carrier && 'ring-1 ring-destructive')}>
          {(
            [
              ['sheet', 'Листовий'],
              ['roll', 'Рулонний'],
            ] as [Carrier, string][]
          ).map(([v, label]) => {
            const on = d.carrier === v
            return (
              <button
                key={v}
                type="button"
                role="radio"
                aria-checked={on}
                disabled={!canEdit}
                onClick={() => up({ carrier: v })}
                className={cn('h-7 cursor-pointer rounded-sm border-none text-[13px] font-medium disabled:cursor-default', on ? 'bg-background text-foreground shadow-xs' : 'bg-transparent text-muted-foreground hover:text-foreground')}
              >
                {label}
              </button>
            )
          })}
        </div>
      </div>
      {d.carrier === 'roll' ? (
        <div className="grid grid-cols-2 gap-x-4 gap-y-3.5">
          {mm('rollMinW', 'Ширина рулону · мін', '297')}
          {mm('rollMaxW', 'Ширина рулону · макс', '914')}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-x-4 gap-y-3.5">
          {mm('minW', 'Мін. формат · ширина', '100')}
          {mm('minH', 'Мін. формат · висота', '148')}
          {mm('maxW', 'Макс. формат · ширина', '330')}
          {mm('maxH', 'Макс. формат · висота', '487')}
        </div>
      )}
      <CardRule className="mt-1.5" />
      <span className="pt-1 text-[13px] font-semibold">Відступи</span>
      <div className="grid grid-cols-4 phone:grid-cols-2 gap-2.5">
        {margin('top', 'Верх')}
        {margin('bottom', 'Низ')}
        {margin('left', 'Ліво')}
        {margin('right', 'Право')}
      </div>
      {d.carrier !== 'roll' && (
        <>
          <CardRule className="mt-1.5" />
          <div className="-my-1 flex items-center justify-between">
            <span className="text-[13px] font-semibold">Одиниць за довжиною аркуша</span>
            {canEdit && (
              <Button variant="ghost" size="sm" className="font-medium text-primary hover:text-primary" onClick={() => up({ lengthUnits: [...d.lengthUnits, { key: crypto.randomUUID(), maxLengthMm: '', units: '' }] })}>
                <Plus />
                Довжина
              </Button>
            )}
          </div>
          {d.lengthUnits.length > 0 && (
            <div className="grid grid-cols-2 gap-x-4 gap-y-3.5 phone:grid-cols-1">
              {d.lengthUnits.map((r) => (
                <div key={r.key} className="grid grid-cols-[minmax(0,1fr)_96px_32px] items-start gap-2">
                  <Field label="Довжина до" error={errors[`len:${r.key}:len`]}>
                    <InputWithUnit
                      unit="мм"
                      value={r.maxLengthMm}
                      disabled={!canEdit}
                      aria-invalid={Boolean(errors[`len:${r.key}:len`])}
                      onChange={(e) => up({ lengthUnits: d.lengthUnits.map((x) => (x.key === r.key ? { ...x, maxLengthMm: e.target.value.replace(/[^\d]/g, '') } : x)) })}
                      // rows are kept sorted by length
                      onBlur={() => up({ lengthUnits: [...d.lengthUnits].sort((a, b) => (num(a.maxLengthMm) || Infinity) - (num(b.maxLengthMm) || Infinity)) })}
                      className={cn('pr-12 text-center', DISABLED)}
                    />
                  </Field>
                  <Field label="Одиниць" error={errors[`len:${r.key}:units`]}>
                    <Input
                      inputMode="numeric"
                      value={r.units}
                      disabled={!canEdit}
                      aria-invalid={Boolean(errors[`len:${r.key}:units`])}
                      onChange={(e) => up({ lengthUnits: d.lengthUnits.map((x) => (x.key === r.key ? { ...x, units: e.target.value.replace(/[^\d]/g, '') } : x)) })}
                      className={DISABLED}
                    />
                  </Field>
                  <span className="flex h-12 items-end justify-center pb-1">
                    {canEdit && (
                      <Button variant="ghost" size="icon-sm" aria-label="Прибрати довжину" onClick={() => up({ lengthUnits: d.lengthUnits.filter((x) => x.key !== r.key) })}>
                        <X />
                      </Button>
                    )}
                  </span>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </NomCard>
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
