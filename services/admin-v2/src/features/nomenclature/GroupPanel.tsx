import { CalendarDays, ChevronDown, ChevronRight, Pencil, Plus, TriangleAlert, X } from 'lucide-react'
import { uk } from 'date-fns/locale'
import { useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Calendar } from '@/components/ui/calendar'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field, InputWithUnit } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { Switch } from '@/components/ui/switch'
import { inputClass } from '@/lib/fieldStyles'
import { plural } from '@/lib/format'
import { cn } from '@/lib/utils'

import { useNomAccess } from './access'
import { AddSourceDialog, type SourceKind } from './AddSourceDialog'
import { DRY_LABEL } from './drying'
import { type GroupDetail, useCreateNode, useEquipment, useGroup, usePatchNode, useSaveGroup, useTree } from './api'
import { UNIT_LABEL } from './filters'
import { dmy, nNum, parseNum, tomorrowIso, uah, uah2 } from './format'
import { coatingGroupsOf, equipmentSummary, folderOptions, getOpenSections, SELECT_TRIGGER, setOpenSections } from './helpers'
import { GroupAttributesEdit, GroupAttributesView } from './GroupAttributes'
import { GroupGarments } from './GroupGarments'
import { GroupOptionsEdit, GroupOptionsView } from './GroupOptions'
import { optionErrors } from './options'
import { KV, RemovableChip, ToggleChip, ValueChip } from './parts'
import { tierPrice } from './pricing'
import { TIERS, type CoatingBinding, type EquipmentBinding, type Finishing, type Group, type NomNode, type RollParams, type Tier, type Unit } from './types'
import { garmentsSummary, useGroupGarments } from './useGroupGarments'

export type PanelTarget = { kind: 'group'; id: string; edit?: boolean } | { kind: 'new-group'; folderId: string } | { kind: 'folder'; id: string } | null

/** by the number of sides one price covers */
const SIDES = ['не покриття', '1+0 · одна сторона', '1+1 · обидві сторони']

const DEFAULT_ROLL: RollParams = { loadMm: 70, layoutMarginMm: 20, sideMarginMm: 5, rollWasteMm: 750 }

/**
 * Group settings — right panel 560 px (Nom-Group-View / -Collapsed / Nom-Group / Nom-Group-Roll / Nom-Group-Confirm).
 * VIEW by default (values as text, no footer); the pencil switches to EDIT; a new group opens in EDIT.
 * Folder settings use the same panel with one section.
 */
export function GroupPanel({ target, onClose, onCreated }: { target: PanelTarget; onClose: () => void; onCreated: (groupId: string) => void }) {
  // the open form decides whether Esc / overlay / ✕ may close the panel (edit mode → back to view, dirty → confirm)
  const guardRef = useRef<Guard>(null)
  const tryClose = () => {
    if (guardRef.current && !guardRef.current()) return
    onClose()
  }
  return (
    <Sheet open={target !== null} onOpenChange={(v) => !v && tryClose()}>
      <SheetContent side="right" showCloseButton={false} className="w-[560px] gap-0 p-0 sm:max-w-[560px]" style={{ '--field-bg': 'var(--background)' } as React.CSSProperties}>
        {target?.kind === 'folder' ? (
          <FolderBody key={target.id} id={target.id} onClose={onClose} guardRef={guardRef} />
        ) : target ? (
          <GroupBody key={target.kind === 'group' ? target.id : `new-${target.folderId}`} target={target} onClose={onClose} onCreated={onCreated} guardRef={guardRef} />
        ) : null}
      </SheetContent>
    </Sheet>
  )
}

type Guard = (() => boolean) | null
type GuardRef = React.RefObject<Guard>

// ---------------------------------------------------------------- panel chrome

export function PanelHead({ title, onEdit, onClose }: { title: string; onEdit?: () => void; onClose: () => void }) {
  return (
    <div className="flex h-14 flex-none items-center gap-2 border-b pr-3 pl-5">
      <SheetTitle className="min-w-0 flex-1 truncate text-[15px] leading-5">{title}</SheetTitle>
      <SheetDescription className="sr-only">{title}</SheetDescription>
      <span className="flex items-center gap-0.5">
        {onEdit && (
          <Button variant="ghost" size="icon-sm" aria-label="Редагувати" onClick={onEdit}>
            <Pencil />
          </Button>
        )}
        <Button variant="ghost" size="icon-sm" aria-label="Закрити панель" onClick={onClose}>
          <X />
        </Button>
      </span>
    </div>
  )
}

export function PanelFoot({ onCancel, onApply, busy }: { onCancel: () => void; onApply: () => void; busy: boolean }) {
  return (
    <div className="flex flex-none items-center justify-end gap-2 border-t px-6 py-4">
      <Button variant="ghost" onClick={onCancel}>
        Скасувати
      </Button>
      <Button onClick={onApply} disabled={busy}>
        Застосувати
      </Button>
    </div>
  )
}

/** Accordion section: title (+ inline actions) · chevron; collapsed shows a one-line summary. */
export function Section({
  id,
  open,
  onToggle,
  title,
  titleExtra,
  summary,
  children,
}: {
  id: string
  open: boolean
  onToggle: (id: string) => void
  title: string
  titleExtra?: React.ReactNode
  summary: string
  children: React.ReactNode
}) {
  return (
    <div className="border-b">
      <div className="flex min-h-14 items-center gap-0.5 hover:bg-accent">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={`sec-${id}`}
          onClick={() => onToggle(id)}
          className={cn('flex min-h-14 min-w-0 cursor-pointer flex-col justify-center border-none bg-transparent py-2.5 pl-5 text-left text-foreground', titleExtra ? 'pr-1' : 'flex-1 pr-4')}
        >
          <span className="text-sm leading-5 font-medium">{title}</span>
          {!open && <span className="num truncate text-xs leading-4 font-semibold text-muted-foreground">{summary}</span>}
        </button>
        {titleExtra}
        <button type="button" tabIndex={-1} aria-hidden onClick={() => onToggle(id)} className="flex min-h-14 flex-1 cursor-pointer items-center justify-end border-none bg-transparent pr-4 text-muted-foreground">
          {open ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
        </button>
      </div>
      {open && (
        <div id={`sec-${id}`} role="region" className="flex flex-col gap-3 px-5 pb-[18px]">
          {children}
        </div>
      )}
    </div>
  )
}

export function DiscardDialog({ open, onKeep, onDiscard }: { open: boolean; onKeep: () => void; onDiscard: () => void }) {
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onKeep()}>
      <DialogContent role="alertdialog" className="w-[420px] sm:max-w-[420px]" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>Скасувати зміни?</DialogTitle>
          <DialogDescription>Внесені зміни не буде збережено.</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="ghost" onClick={onKeep}>
            Продовжити редагування
          </Button>
          <Button variant="destructive" onClick={onDiscard}>
            Скасувати зміни
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ---------------------------------------------------------------- group

type Draft = Omit<Group, 'id' | 'tiers'> & { tiers: { mult: string; round: string }[]; applyToItems: boolean }

const toDraft = (g: Omit<Group, 'id' | 'tiers'> & { tiers: Tier[] | null }): Draft => ({
  ...structuredClone(g),
  tiers: (g.tiers ?? []).map((t) => ({ mult: nNum(t.mult, 3), round: nNum(t.round, 2) })),
  applyToItems: true,
})

function blankGroup(folderId: string): Omit<Group, 'id'> {
  return {
    name: '',
    folderId,
    description: '',
    unit: 'sheet',
    tiers: [4.1, 3.1, 2.1, 1.8, 1.8, 1.3, 1.3, 1.3, 1.3, 1.3, 1.3].map((mult, i) => ({ mult, round: i === 0 ? 5 : 1 })),
    priceFrom: tomorrowIso(new Date()),
    finishing: { print: [], cut: [], coatings: [] },
    roll: null,
    dryHours: 0,
    options: [],
  }
}

function GroupBody({
  target,
  onClose,
  onCreated,
  guardRef,
}: {
  target: Exclude<PanelTarget, null | { kind: 'folder' }>
  onClose: () => void
  onCreated: (id: string) => void
  guardRef: GuardRef
}) {
  const isNew = target.kind === 'new-group'
  const q = useGroup(isNew ? null : target.id)
  if (!isNew && !q.data) return <PanelHead title="Група" onClose={onClose} />
  return <GroupForm key={q.dataUpdatedAt} detail={q.data ?? null} newFolder={isNew ? target.folderId : null} startEdit={isNew || (target.kind === 'group' && Boolean(target.edit))} onClose={onClose} onCreated={onCreated} guardRef={guardRef} />
}

function GroupForm({
  detail,
  newFolder,
  startEdit,
  onClose,
  onCreated,
  guardRef,
}: {
  detail: GroupDetail | null
  newFolder: string | null
  startEdit: boolean
  onClose: () => void
  onCreated: (id: string) => void
  guardRef: GuardRef
}) {
  const { canEdit, canSeeFinance } = useNomAccess()
  const tree = useTree()
  const eq = useEquipment()
  const save = useSaveGroup()
  const create = useCreateNode()
  const garments = useGroupGarments(detail?.id ?? null)
  const initial = useMemo(() => toDraft(detail ?? blankGroup(newFolder!)), [detail, newFolder])
  const [mode, setMode] = useState<'view' | 'edit'>(startEdit && canEdit ? 'edit' : 'view')
  const [draft, setDraft] = useState<Draft>(initial)
  const [open, setOpen] = useState<string[]>(getOpenSections)
  const [exampleId, setExampleId] = useState<number | null>(() => detail?.items.find((i) => i.name.includes('200'))?.id ?? detail?.items[0]?.id ?? null)
  const [adding, setAdding] = useState<SourceKind | null>(null)
  const [confirm, setConfirm] = useState(false)
  const [discard, setDiscard] = useState<null | 'view' | 'close'>(null)
  const [keepIndividual, setKeepIndividual] = useState<'keep' | 'replace'>('keep')
  const [errors, setErrors] = useState<Record<string, string>>({})

  const nodes = tree.data ?? []
  const folders = folderOptions(nodes)
  const coatGroups = coatingGroupsOf(nodes)
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial)
  const edit = mode === 'edit'
  const up = (p: Partial<Draft>) => setDraft((d) => ({ ...d, ...p }))
  const upFin = (fn: (f: Finishing) => Finishing) => setDraft((d) => ({ ...d, finishing: fn(structuredClone(d.finishing)) }))
  const toggle = (id: string) => {
    const next = open.includes(id) ? open.filter((x) => x !== id) : [...open, id]
    setOpenSections(next)
    setOpen(next)
  }

  // guardRef for Esc / overlay / ✕ while editing
  const requestLeave = (to: 'view' | 'close') => {
    if (mode === 'edit' && dirty) {
      setDiscard(to)
      return false
    }
    if (to === 'view' && !newFolder) {
      setMode('view')
      return false
    }
    return true
  }
  useEffect(() => {
    guardRef.current = edit ? () => requestLeave(newFolder ? 'close' : 'view') : null

    return () => {
      guardRef.current = null
    }
  })

  const items = detail?.items ?? []
  const attributed = { attributes: draft.attributes ?? [], swatches: draft.swatches ?? {} }
  const example = items.find((i) => i.id === exampleId) ?? items[0]
  const exCost = example?.costUah ?? 0
  const individuals = items.filter((i) => i.individual)
  const eqName = (id: string) => eq.data?.find((e) => e.id === id)
  const folderLabel = folders.find((f) => f.id === draft.folderId)?.path ?? ''
  const parsedTiers = draft.tiers.map((t) => ({ mult: parseNum(t.mult), round: parseNum(t.round) }))
  const title = newFolder ? 'Нова група' : `Група «${detail?.name}»`

  const validate = () => {
    const e: Record<string, string> = {}
    if (!draft.name.trim()) e.name = 'Вкажіть назву'
    parsedTiers.forEach((t, i) => {
      if (!(t.mult > 0)) e[`m${i}`] = '!'
      if (!(t.round > 0)) e[`r${i}`] = '!'
    })
    const bad = optionErrors(draft.options)
    for (const [id, text] of Object.entries(bad)) e[`o:${id}`] = text
    setErrors(e)
    if (Object.keys(e).length) {
      if (e.name && !open.includes('params')) toggle('params')
      else if (!e.name && Object.keys(e).some((k) => /^[mr]\d/.test(k)) && !open.includes('price')) toggle('price')
      else if (Object.keys(bad).length && !open.includes('options')) toggle('options')
    }
    return Object.keys(e).length === 0
  }

  const doSave = async (keep: boolean) => {
    setConfirm(false)
    const body = {
      name: draft.name.trim(),
      folderId: draft.folderId,
      description: draft.description,
      unit: draft.unit,
      tiers: parsedTiers,
      priceFrom: draft.priceFrom,
      finishing: draft.finishing,
      roll: draft.unit === 'm2' ? (draft.roll ?? DEFAULT_ROLL) : null,
      dryHours: draft.dryHours,
      options: draft.options.map((o) => ({ ...o, name: o.name.trim() })),
      attributes: draft.attributes ?? [],
      swatches: draft.swatches ?? {},
      sides: draft.sides ?? null,
      service: draft.service ?? false,
      applyToItems: draft.applyToItems,
      keepIndividual: keep,
    }
    try {
      let id = detail?.id
      if (!id) {
        const node = await create.mutateAsync({ kind: 'group', name: body.name, parentId: draft.folderId })
        id = node.id
      }
      await save.mutateAsync({ id, ...body })
      toast.success(newFolder ? `Групу «${body.name}» створено` : `Групу «${body.name}» збережено`, { description: `Вартість діє з ${dmy(body.priceFrom)}` })
      if (newFolder) onCreated(id)
      else setMode('view')
    } catch (e) {
      toast.error('Не вдалося зберегти групу', { description: (e as Error).message })
    }
  }

  const apply = () => {
    if (!validate()) return
    if (individuals.length) setConfirm(true)
    else void doSave(true)
  }

  // ---- summaries of collapsed sections
  const sumParams = [draft.name || '—', nodes.find((n) => n.id === draft.folderId)?.name, UNIT_LABEL[draft.unit]].filter(Boolean).join(' · ')
  const sumPrice = `1+ × ${draft.tiers[0]?.mult} … 1000+ × ${draft.tiers[10]?.mult}`
  const sumEquip = equipmentSummary(draft.finishing, (id) => eqName(id)?.short ?? id)

  return (
    <>
      <PanelHead title={title} onEdit={edit || !canEdit ? undefined : () => setMode('edit')} onClose={() => (requestLeave('close') ? onClose() : undefined)} />
      <div className="min-h-0 flex-1 overflow-auto text-sm">
        {/* 1 — Параметри групи */}
        <Section id="params" open={open.includes('params')} onToggle={toggle} title="Параметри групи" summary={sumParams}>
          {edit ? (
            <>
              <Field label="Назва" error={errors.name}>
                <Input value={draft.name} onChange={(e) => up({ name: e.target.value })} aria-invalid={Boolean(errors.name)} autoFocus={Boolean(newFolder)} />
              </Field>
              <div className="grid grid-cols-2 gap-4">
                <Field label="Папка">
                  <Select value={draft.folderId} onValueChange={(folderId) => up({ folderId })}>
                    <SelectTrigger className={SELECT_TRIGGER}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {folders.map((f) => (
                        <SelectItem key={f.id} value={f.id}>
                          {f.path}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field label="Одиниця">
                  <Select value={draft.unit} onValueChange={(u) => up({ unit: u as Unit, roll: u === 'm2' ? (draft.roll ?? DEFAULT_ROLL) : draft.roll })}>
                    <SelectTrigger className={SELECT_TRIGGER}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {(Object.keys(UNIT_LABEL) as Unit[]).map((u) => (
                        <SelectItem key={u} value={u}>
                          {UNIT_LABEL[u]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <Field label={DRY_LABEL}>
                  <InputWithUnit unit="год" aria-label={`${DRY_LABEL}, год`} value={draft.dryHours} onChange={(e) => up({ dryHours: Number(e.target.value.replace(/\D/g, '')) || 0 })} className="pr-12 text-center" />
                </Field>
                <Field label="Сторони покриття">
                  <Select value={String(draft.sides ?? 0)} onValueChange={(v) => up({ sides: Number(v) || null })}>
                    <SelectTrigger className={SELECT_TRIGGER}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {[0, 1, 2].map((n) => (
                        <SelectItem key={n} value={String(n)}>
                          {SIDES[n]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              </div>
              <label className="flex items-center justify-between gap-3 text-[13px]">
                Робота без складу
                <Switch checked={Boolean(draft.service)} onCheckedChange={(service) => up({ service })} />
              </label>
              <Field label="Опис">
                <textarea value={draft.description} maxLength={500} rows={3} onChange={(e) => up({ description: e.target.value })} className={cn(inputClass, 'h-auto min-h-[84px] resize-y pt-3.5 leading-5')} />
              </Field>
              {draft.unit === 'm2' && <RollEdit value={draft.roll ?? DEFAULT_ROLL} onChange={(roll) => up({ roll })} />}
            </>
          ) : (
            <>
              <KV label="Назва">{draft.name}</KV>
              <KV label="Папка">{folderLabel}</KV>
              <KV label="Одиниця">{UNIT_LABEL[draft.unit]}</KV>
              <KV label={DRY_LABEL}>{draft.dryHours ? `${draft.dryHours} год` : 'немає'}</KV>
              {draft.sides && <KV label="Сторони покриття">{SIDES[draft.sides]}</KV>}
              {draft.service && <KV label="Склад">робота без складу</KV>}
              {draft.description && (
                <KV label="Опис" block>
                  {draft.description}
                </KV>
              )}
              {draft.unit === 'm2' && draft.roll && (
                <>
                  <div className="-mx-5 mt-1 border-t" />
                  <span className="pt-2 text-[13px] font-semibold">Рулон</span>
                  <KV label="Заправка на сеанс">{draft.roll.loadMm} мм</KV>
                  <KV label="Поле на розкладку">{draft.roll.layoutMarginMm} мм</KV>
                  <KV label="Поля по ширині">{draft.roll.sideMarginMm} мм з кожного боку</KV>
                  <KV label="Відхід на рулон">{draft.roll.rollWasteMm} мм</KV>
                </>
              )}
            </>
          )}
        </Section>

        {/* 2 — Вартість діє з …: only with «Фінансові дані» */}
        {canSeeFinance && (
          <Section
            id="price"
            open={open.includes('price')}
            onToggle={toggle}
            title={`Вартість діє з ${dmy(draft.priceFrom)}`}
            summary={sumPrice}
            titleExtra={edit ? <PriceDate value={draft.priceFrom} onChange={(priceFrom) => up({ priceFrom })} /> : undefined}
          >
            {items.length > 0 && (
              <Field label="Приклад">
                <Select value={example ? String(example.id) : ''} onValueChange={(v) => setExampleId(Number(v))}>
                  <SelectTrigger className={SELECT_TRIGGER}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {items.map((i) => (
                      <SelectItem key={i.id} value={String(i.id)}>
                        {i.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            )}
            <div className="flex flex-col phone:overflow-x-auto">
              <div className="-mx-5 grid phone:min-w-[480px] min-h-8 grid-cols-[44px_minmax(0,1fr)_minmax(0,0.8fr)_56px_84px] items-center gap-2.5 bg-muted px-5 text-xs text-muted-foreground [&>span:not(:first-child)]:text-center">
                <span>Поріг</span>
                <span>Множник</span>
                <span>Заокр.</span>
                <span>Ціна</span>
                <span>Собівартість</span>
              </div>
              {TIERS.map((t, i) => {
                const pt = parsedTiers[i]
                const price = example && pt.mult > 0 && pt.round > 0 ? tierPrice(exCost, pt) : null
                return (
                  <div
                    key={t}
                    className={cn(
                      'grid phone:min-w-[480px] grid-cols-[44px_minmax(0,1fr)_minmax(0,0.8fr)_56px_84px] items-center gap-2.5 border-b border-border/60 text-[13px] last:border-b-0 [&>*:not(:first-child)]:text-center',
                      edit ? 'py-[3px]' : 'min-h-[31px] py-[5px]',
                    )}
                  >
                    <span className="num text-muted-foreground">{t}+</span>
                    {edit ? (
                      <>
                        <TierInput value={draft.tiers[i].mult} unit="×" invalid={Boolean(errors[`m${i}`])} label={`Множник ${t}+`} onChange={(v) => up({ tiers: draft.tiers.map((x, k) => (k === i ? { ...x, mult: v } : x)) })} />
                        <TierInput value={draft.tiers[i].round} unit="₴" invalid={Boolean(errors[`r${i}`])} label={`Заокруглення ${t}+`} onChange={(v) => up({ tiers: draft.tiers.map((x, k) => (k === i ? { ...x, round: v } : x)) })} />
                      </>
                    ) : (
                      <>
                        <span className="num text-muted-foreground">× {draft.tiers[i].mult}</span>
                        <span className="num text-muted-foreground">{draft.tiers[i].round} ₴</span>
                      </>
                    )}
                    <span className="num font-semibold">{price === null ? '—' : uah(price)}</span>
                    <span className="num text-muted-foreground">{example ? uah2(exCost) : '—'}</span>
                  </div>
                )
              })}
            </div>
          </Section>
        )}

        {/* 3 — Обладнання й сумісність */}
        <Section id="equip" open={open.includes('equip')} onToggle={toggle} title="Обладнання й сумісність" summary={sumEquip}>
          {(['print', 'cut'] as const).map((kind) => (
            <div key={kind} className="flex flex-col gap-3">
              <div className="-mx-5 border-t px-5 pt-3.5 text-[13px] font-semibold">{kind === 'print' ? 'Друк' : 'Порізка'}</div>
              {draft.finishing[kind].length === 0 && !edit && <span className="text-muted-foreground">—</span>}
              {draft.finishing[kind].map((b) => {
                const m = eqName(b.equipmentId)
                const label = m ? `${m.name} · ${m.short}` : b.equipmentId
                if (!edit)
                  return (
                    <div key={b.equipmentId} className="flex flex-col gap-1.5 pb-1">
                      <span className="text-[13px] font-semibold">{label}</span>
                      <div className="flex flex-wrap gap-1.5">
                        {b.modes.map((id, k) => (
                          <ValueChip key={id} isDefault={k === 0 && kind === 'print'}>
                            {m?.modes.find((x) => x.id === id)?.name ?? id}
                          </ValueChip>
                        ))}
                      </div>
                    </div>
                  )
                return (
                  <div key={b.equipmentId} className="flex flex-col gap-2 rounded-md border px-3 py-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="min-w-0 truncate text-[13px] font-semibold">{label}</span>
                      <Button variant="ghost" size="icon-sm" aria-label="Прибрати обладнання" onClick={() => upFin((f) => ({ ...f, [kind]: f[kind].filter((x) => x.equipmentId !== b.equipmentId) }))}>
                        <X />
                      </Button>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {(m?.modes ?? []).map((mode) => {
                        // required / non-toggleable options stay on
                        const locked = mode.required || !mode.toggleable
                        const on = b.modes.includes(mode.id) || locked
                        return (
                          <ToggleChip
                            key={mode.id}
                            on={on}
                            disabled={locked}
                            isDefault={b.modes[0] === mode.id && kind === 'print'}
                            onClick={() =>
                              upFin((f) => ({
                                ...f,
                                [kind]: f[kind].map((x) => (x.equipmentId === b.equipmentId ? { ...x, modes: on ? x.modes.filter((y) => y !== mode.id) : [...x.modes, mode.id] } : x)),
                              }))
                            }
                          >
                            {mode.name}
                          </ToggleChip>
                        )
                      })}
                    </div>
                  </div>
                )
              })}
              {edit && (
                <Button variant="ghost" size="sm" className="self-start font-medium text-primary hover:text-primary" onClick={() => setAdding(kind)}>
                  <Plus />
                  Обладнання
                </Button>
              )}
            </div>
          ))}
          <div className="-mx-5 border-t px-5 pt-3.5 text-[13px] font-semibold">Покриття</div>
          <div className="flex flex-wrap items-center gap-1.5">
            {draft.finishing.coatings.length === 0 && !edit && <span className="text-muted-foreground">—</span>}
            {draft.finishing.coatings.map((c) => {
              const name = nodes.find((n) => n.id === c.groupId)?.name ?? c.groupId
              return edit ? (
                <RemovableChip key={c.groupId} label={`Прибрати «${name}»`} onRemove={() => upFin((f) => ({ ...f, coatings: f.coatings.filter((x) => x.groupId !== c.groupId) }))}>
                  {name}
                </RemovableChip>
              ) : (
                <ValueChip key={c.groupId}>{name}</ValueChip>
              )
            })}
            {edit && (
              <Button variant="outline" size="sm" className="h-[26px] rounded-[5px] px-2 text-xs" onClick={() => setAdding('coat')}>
                <Plus />
                Покриття
              </Button>
            )}
          </div>
          {edit && !newFolder && (
            <label className="mt-2 flex items-center justify-between gap-3 text-[13px]">
              <span>Застосувати до наявних позицій ({items.length})</span>
              <Switch checked={draft.applyToItems} onCheckedChange={(v) => up({ applyToItems: v })} />
            </label>
          )}
        </Section>

        {/* 4 — Опції: an empty section is not shown in the view mode */}
        {(edit || draft.options.length > 0) && (
          <Section id="options" open={open.includes('options')} onToggle={toggle} title="Опції" summary={draft.options.map((o) => o.name).filter(Boolean).join(' · ') || 'немає'}>
            {edit ? (
              <GroupOptionsEdit
                options={draft.options}
                onChange={(options) => up({ options })}
                errors={Object.fromEntries(Object.entries(errors).flatMap(([k, v]) => (k.startsWith('o:') ? [[k.slice(2), v]] : [])))}
                usage={detail?.optionProducts ?? {}}
              />
            ) : (
              <GroupOptionsView options={draft.options} />
            )}
          </Section>
        )}

        {/* 5 — Характеристики: an empty section is not shown in the view mode */}
        {(edit || attributed.attributes.length > 0) && (
          <Section id="attributes" open={open.includes('attributes')} onToggle={toggle} title="Характеристики" summary={attributed.attributes.join(' · ') || 'немає'}>
            {edit ? <GroupAttributesEdit value={attributed} items={items} onChange={up} /> : <GroupAttributesView value={attributed} items={items} />}
          </Section>
        )}

        {/* 6 — Лекала: only for clothes and only in the view mode, the rows lead to another page */}
        {!edit && garments && (
          <Section id="garments" open={open.includes('garments')} onToggle={toggle} title="Лекала" summary={garmentsSummary(garments)}>
            <GroupGarments {...garments} />
          </Section>
        )}
      </div>
      {edit && <PanelFoot onCancel={() => (requestLeave(newFolder ? 'close' : 'view') ? onClose() : undefined)} onApply={apply} busy={save.isPending || create.isPending} />}

      <AddSourceDialog
        kind={adding}
        onClose={() => setAdding(null)}
        excludeIds={adding === 'coat' ? draft.finishing.coatings.map((c) => c.groupId) : adding ? draft.finishing[adding].map((b) => b.equipmentId) : []}
        coatingGroups={coatGroups}
        onAddEquipment={(b: EquipmentBinding) => upFin((f) => ({ ...f, [adding === 'cut' ? 'cut' : 'print']: [...f[adding === 'cut' ? 'cut' : 'print'], b] }))}
        onAddCoating={(b: CoatingBinding) => upFin((f) => ({ ...f, coatings: [...f.coatings, b] }))}
      />

      <Dialog open={confirm} onOpenChange={setConfirm}>
        <DialogContent role="alertdialog" className="w-[520px] gap-4 sm:max-w-[520px]" showCloseButton={false}>
          <DialogHeader>
            <DialogTitle className="text-xl leading-7">Застосувати множники групи «{draft.name}»?</DialogTitle>
            <DialogDescription className="sr-only">Позиції з власними множниками</DialogDescription>
          </DialogHeader>
          <div className="flex items-center gap-2.5 rounded-lg bg-warning-soft px-4 py-3 text-sm text-warning">
            <TriangleAlert className="size-4 flex-none" />
            {individuals.length} {plural(individuals.length, ['позиція групи має', 'позиції групи мають', 'позицій групи мають'])} власні множники або заокруглення.
          </div>
          <div className="flex flex-col">
            {individuals.map((i) => (
              <div key={i.id} className="flex min-h-[31px] items-center justify-between gap-3 border-b text-[13px]">
                <span className="truncate">{i.name}</span>
                <span className="flex-none text-xs text-muted-foreground">{i.individual}</span>
              </div>
            ))}
          </div>
          <RadioGroup value={keepIndividual} onValueChange={(v) => setKeepIndividual(v as 'keep' | 'replace')} className="gap-2">
            <label className="flex cursor-pointer items-center gap-2.5 text-[13px]">
              <RadioGroupItem value="keep" />
              Лишити їхні множники
            </label>
            <label className="flex cursor-pointer items-center gap-2.5 text-[13px]">
              <RadioGroupItem value="replace" />
              Замінити груповими
            </label>
          </RadioGroup>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirm(false)}>
              Скасувати
            </Button>
            <Button onClick={() => void doSave(keepIndividual === 'keep')}>Підтвердити</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <DiscardDialog
        open={discard !== null}
        onKeep={() => setDiscard(null)}
        onDiscard={() => {
          const to = discard
          setDiscard(null)
          setDraft(initial)
          setErrors({})
          if (to === 'close' || newFolder) onClose()
          else setMode('view')
        }}
      />
    </>
  )
}

function TierInput({ value, unit, onChange, invalid, label }: { value: string; unit: string; onChange: (v: string) => void; invalid: boolean; label: string }) {
  return (
    <InputWithUnit
      unit={unit}
      aria-label={label}
      aria-invalid={invalid}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="h-[30px] pr-7 pl-2.5 text-center"
      wrapClassName="[&>span]:right-2"
    />
  )
}

function PriceDate({ value, onChange }: { value: string; onChange: (iso: string) => void }) {
  const [open, setOpen] = useState(false)
  const d = new Date(`${value}T00:00:00`)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label="Змінити дату, з якої діє вартість">
          <CalendarDays />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto p-0">
        <Calendar
          mode="single"
          locale={uk}
          selected={d}
          defaultMonth={d}
          onSelect={(x) => {
            if (!x) return
            onChange(`${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`)
            setOpen(false)
          }}
        />
      </PopoverContent>
    </Popover>
  )
}

function RollEdit({ value, onChange }: { value: RollParams; onChange: (r: RollParams) => void }) {
  const f = (k: keyof RollParams, label: string) => (
    <Field label={label}>
      <InputWithUnit unit="мм" value={value[k]} onChange={(e) => onChange({ ...value, [k]: Math.max(0, Number(e.target.value.replace(/\D/g, '')) || 0) })} className="pl-3.5 text-left" />
    </Field>
  )
  return (
    <>
      <div className="-mx-5 mt-1 border-t" />
      <span className="pt-1 text-[13px] font-semibold">Рулон</span>
      <div className="grid grid-cols-2 gap-x-4 gap-y-3">
        {f('loadMm', 'Заправка на сеанс')}
        {f('layoutMarginMm', 'Поле на розкладку')}
        {f('sideMarginMm', 'Поля по ширині')}
        {f('rollWasteMm', 'Відхід на рулон')}
      </div>
    </>
  )
}

// ---------------------------------------------------------------- folder (one section: Назва · Батьківська папка · Опис)

function FolderBody({ id, onClose, guardRef }: { id: string; onClose: () => void; guardRef: GuardRef }) {
  const tree = useTree()
  const node = tree.data?.find((n) => n.id === id)
  if (!node) return <PanelHead title="Папка" onClose={onClose} />
  return <FolderForm key={`${node.id}:${node.name}:${node.parentId}:${node.description}`} node={node} nodes={tree.data!} onClose={onClose} guardRef={guardRef} />
}

function FolderForm({ node, nodes, onClose, guardRef }: { node: NomNode; nodes: NomNode[]; onClose: () => void; guardRef: GuardRef }) {
  const { canEdit } = useNomAccess()
  const patch = usePatchNode()
  const initial = { name: node.name, parentId: node.parentId ?? 'root', description: node.description }
  const [mode, setMode] = useState<'view' | 'edit'>('view')
  const [draft, setDraft] = useState(initial)
  const [discard, setDiscard] = useState<null | 'view' | 'close'>(null)
  const [error, setError] = useState('')
  const [open, setOpen] = useState(true)
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial)
  const edit = mode === 'edit'
  // the folder itself and its descendants are not valid parents
  const inside = (fid: string): boolean => {
    for (let n = nodes.find((x) => x.id === fid); n; n = n.parentId ? nodes.find((x) => x.id === n!.parentId) : undefined) if (n.id === node.id) return true
    return false
  }
  const folders = folderOptions(nodes).filter((f) => !inside(f.id))
  const parentLabel = draft.parentId === 'root' ? '—' : (folderOptions(nodes).find((f) => f.id === draft.parentId)?.path ?? '—')

  const requestLeave = (to: 'view' | 'close') => {
    if (edit && dirty) {
      setDiscard(to)
      return false
    }
    if (to === 'view') {
      setMode('view')
      return false
    }
    return true
  }
  useEffect(() => {
    guardRef.current = edit ? () => requestLeave('view') : null

    return () => {
      guardRef.current = null
    }
  })

  const apply = () => {
    if (!draft.name.trim()) return setError('Вкажіть назву')
    patch.mutate(
      { id: node.id, name: draft.name.trim(), parentId: draft.parentId === 'root' ? null : draft.parentId, description: draft.description },
      {
        onSuccess: () => toast.success(`Папку «${draft.name.trim()}» збережено`),
        onError: (e) => toast.error('Не вдалося зберегти папку', { description: e.message }),
      },
    )
    setMode('view')
  }

  return (
    <>
      <PanelHead title={`Папка «${node.name}»`} onEdit={edit || !canEdit ? undefined : () => setMode('edit')} onClose={() => (requestLeave('close') ? onClose() : undefined)} />
      <div className="min-h-0 flex-1 overflow-auto text-sm">
        <Section id="folder" open={open} onToggle={() => setOpen(!open)} title="Параметри папки" summary={[draft.name, parentLabel].join(' · ')}>
          {edit ? (
            <>
              <Field label="Назва" error={error}>
                <Input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} aria-invalid={Boolean(error)} />
              </Field>
              <Field label="Батьківська папка">
                <Select value={draft.parentId} onValueChange={(parentId) => setDraft({ ...draft, parentId })}>
                  <SelectTrigger className={SELECT_TRIGGER}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="root">— (верхній рівень)</SelectItem>
                    {folders.map((f) => (
                      <SelectItem key={f.id} value={f.id}>
                        {f.path}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Опис">
                <textarea value={draft.description} maxLength={500} rows={3} onChange={(e) => setDraft({ ...draft, description: e.target.value })} className={cn(inputClass, 'h-auto min-h-[84px] resize-y pt-3.5 leading-5')} />
              </Field>
            </>
          ) : (
            <>
              <KV label="Назва">{draft.name}</KV>
              <KV label="Батьківська папка">{parentLabel}</KV>
              <KV label="Опис" block>
                {draft.description || '—'}
              </KV>
            </>
          )}
        </Section>
      </div>
      {edit && <PanelFoot onCancel={() => requestLeave('view')} onApply={apply} busy={patch.isPending} />}
      <DiscardDialog
        open={discard !== null}
        onKeep={() => setDiscard(null)}
        onDiscard={() => {
          const to = discard
          setDiscard(null)
          setDraft(initial)
          if (to === 'close') onClose()
          else setMode('view')
        }}
      />
    </>
  )
}
