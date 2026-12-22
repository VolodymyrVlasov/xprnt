import { Check, Plus, TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'

import { Segmented } from '@/components/shared/Segmented'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Field, InputWithUnit } from '@/components/ui/field'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { plural } from '@/lib/format'

import { useBulkAssign, useEquipment, useTree } from './api'
import { coatingGroupsOf, SELECT_TRIGGER } from './helpers'
import { RemovableChip, ToggleChip } from './parts'
import type { BulkAction, EquipmentBinding, ItemRow } from './types'

const ACTIONS: { value: BulkAction; label: string }[] = [
  { value: 'keep', label: 'Не змінювати' },
  { value: 'add', label: 'Додати' },
  { value: 'replace', label: 'Замінити' },
  { value: 'remove', label: 'Прибрати' },
]

/** drying time is a single value: keep it or write the same hours into every item */
const DRY_ACTIONS = ACTIONS.filter((a) => a.value === 'keep' || a.value === 'replace')

/**
 * Nom-Bulk — «Масове призначення»: written into EACH selected item (the group does not keep it).
 * Every section has «Не змінювати · Додати · Замінити · Прибрати».
 */
export function BulkAssignDialog({ open, onOpenChange, rows, groupName }: { open: boolean; onOpenChange: (v: boolean) => void; rows: ItemRow[]; groupName: string | null }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-48px)] w-[720px] gap-3 overflow-auto sm:max-w-[720px]" style={{ '--field-bg': 'var(--background)' } as React.CSSProperties}>
        {open && <Body rows={rows} groupName={groupName} onClose={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  )
}

function Body({ rows, groupName, onClose }: { rows: ItemRow[]; groupName: string | null; onClose: () => void }) {
  const eq = useEquipment()
  const tree = useTree()
  const bulk = useBulkAssign()
  // no equipment kinds: both sections offer every machine, by name
  const machines = [...(eq.data ?? [])].sort((a, b) => a.name.localeCompare(b.name, 'uk'))
  const printers = machines
  const cutters = machines
  const coatGroups = coatingGroupsOf(tree.data ?? [])

  const [print, setPrint] = useState<{ action: BulkAction; ids: string[] }>({ action: 'keep', ids: [] })
  const [modes, setModes] = useState<{ action: BulkAction; equipmentId: string | null; modes: string[]; defaultMode: string | null }>({ action: 'keep', equipmentId: null, modes: [], defaultMode: null })
  const [cut, setCut] = useState<{ action: BulkAction; bindings: EquipmentBinding[] }>({ action: 'keep', bindings: [] })
  const [coat, setCoat] = useState<{ action: BulkAction; ids: string[] }>({ action: 'keep', ids: [] })
  const [dry, setDry] = useState<{ action: 'keep' | 'replace'; hours: number }>({ action: 'keep', hours: 0 })

  const modesMachineId = modes.equipmentId ?? print.ids[0] ?? printers[0]?.id ?? null
  const modesMachine = printers.find((p) => p.id === modesMachineId)
  const touched = [print.action, modes.action, cut.action, coat.action, dry.action].some((a) => a !== 'keep')
  const n = touched ? rows.length : 0

  // items whose current default mode on that machine is not the chosen one
  const defaultName = modesMachine?.modes.find((m) => m.id === modes.defaultMode)?.name
  const defaultChanges =
    modes.action !== 'keep' && modes.action !== 'remove' && modes.defaultMode && modesMachineId
      ? rows.filter((r) => modesMachineId in r.printDefaults && r.printDefaults[modesMachineId] !== modes.defaultMode).length
      : 0
  const removedDefault =
    modes.action === 'remove' && modesMachineId ? rows.filter((r) => modes.modes.includes(r.printDefaults[modesMachineId] ?? '')).length : 0

  const submit = () =>
    bulk.mutate(
      {
        itemIds: rows.map((r) => r.id),
        print: { action: print.action, equipmentIds: print.ids },
        modes: { ...modes, equipmentId: modesMachineId },
        cut,
        coatings: { action: coat.action, groupIds: coat.ids },
        dry,
      },
      {
        onSuccess: (res) => {
          toast.success(`Призначено ${res.changed} ${plural(res.changed, ['позиції', 'позиціям', 'позиціям'])}`)
          onClose()
        },
        onError: (e) => toast.error('Не вдалося призначити', { description: e.message }),
      },
    )

  return (
    <>
      <DialogHeader className="gap-0.5">
        <DialogTitle className="text-xl leading-7">Масове призначення</DialogTitle>
        <DialogDescription className="text-xs">
          {rows.length} {plural(rows.length, ['позиція', 'позиції', 'позицій'])}
          {groupName ? ` · група «${groupName}»` : ''}
        </DialogDescription>
      </DialogHeader>

      <Block title="Обладнання друку" action={print.action} onAction={(action) => setPrint({ ...print, action })}>
        <ChipPicker
          chosen={print.ids.map((id) => ({ id, name: printers.find((p) => p.id === id)?.name ?? id }))}
          options={printers.filter((p) => !print.ids.includes(p.id)).map((p) => ({ id: p.id, name: `${p.name} · ${p.short}` }))}
          addLabel="обладнання"
          onAdd={(id) => setPrint({ ...print, ids: [...print.ids, id] })}
          onRemove={(id) => setPrint({ ...print, ids: print.ids.filter((x) => x !== id) })}
        />
      </Block>

      <Block title="Режими друку" action={modes.action} onAction={(action) => setModes({ ...modes, action })}>
        {printers.length > 1 && (
          <Field label="Обладнання" className="w-[360px]">
            <Select value={modesMachineId ?? ''} onValueChange={(id) => setModes({ ...modes, equipmentId: id, modes: [], defaultMode: null })}>
              <SelectTrigger className={SELECT_TRIGGER}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {printers.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.name} · {p.short}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        )}
        <RadioGroup value={modes.defaultMode ?? ''} onValueChange={(v) => setModes({ ...modes, defaultMode: v, modes: modes.modes.includes(v) ? modes.modes : [...modes.modes, v] })} className="gap-0">
          <div className="flex justify-end pr-1 text-muted-foreground" title="За замовчуванням">
            <Check className="size-3.5" />
          </div>
          {(modesMachine?.modes ?? []).map((m) => (
            <div key={m.id} className="flex h-6 items-center gap-2.5 text-sm">
              <Checkbox
                id={`bm-${m.id}`}
                checked={modes.modes.includes(m.id)}
                onCheckedChange={(v) => setModes({ ...modes, modes: v ? [...modes.modes, m.id] : modes.modes.filter((x) => x !== m.id), defaultMode: !v && modes.defaultMode === m.id ? null : modes.defaultMode })}
              />
              <label htmlFor={`bm-${m.id}`} className="flex-1 cursor-pointer">
                {m.name}
              </label>
              <RadioGroupItem value={m.id} aria-label={`«${m.name}» за замовчуванням`} disabled={modes.action === 'remove'} />
            </div>
          ))}
        </RadioGroup>
      </Block>

      <Block title="Обладнання порізки й операції" action={cut.action} onAction={(action) => setCut({ ...cut, action })}>
        {cutters.map((m) => {
          const b = cut.bindings.find((x) => x.equipmentId === m.id)
          const setOps = (ops: string[]) =>
            setCut({ ...cut, bindings: ops.length ? [...cut.bindings.filter((x) => x.equipmentId !== m.id), { equipmentId: m.id, modes: ops }] : cut.bindings.filter((x) => x.equipmentId !== m.id) })
          return (
            <div key={m.id} className="flex flex-wrap items-center gap-1.5">
              <span className="w-[200px] truncate text-[13px] font-medium">
                {m.name} · {m.short}
              </span>
              {m.modes.map((op) => {
                const on = Boolean(b?.modes.includes(op.id))
                return (
                  <ToggleChip key={op.id} on={on} onClick={() => setOps(on ? b!.modes.filter((x) => x !== op.id) : [...(b?.modes ?? []), op.id])}>
                    {op.name}
                  </ToggleChip>
                )
              })}
            </div>
          )
        })}
      </Block>

      <Block title="Групи покриттів" action={coat.action} onAction={(action) => setCoat({ ...coat, action })}>
        <ChipPicker
          chosen={coat.ids.map((id) => ({ id, name: coatGroups.find((g) => g.id === id)?.name ?? id }))}
          options={coatGroups.filter((g) => !coat.ids.includes(g.id)).map((g) => ({ id: g.id, name: g.name }))}
          addLabel="група"
          onAdd={(id) => setCoat({ ...coat, ids: [...coat.ids, id] })}
          onRemove={(id) => setCoat({ ...coat, ids: coat.ids.filter((x) => x !== id) })}
        />
      </Block>

      <Block title="Відлежування" action={dry.action} onAction={(action) => setDry({ ...dry, action: action as 'keep' | 'replace' })} options={DRY_ACTIONS}>
        <Field label="Відлежування після друку" className="w-[192px]">
          <InputWithUnit unit="год" aria-label="Відлежування після друку, год" value={dry.hours} onChange={(e) => setDry({ ...dry, hours: Number(e.target.value.replace(/\D/g, '')) || 0 })} className="pr-12 text-center" />
        </Field>
      </Block>

      {(defaultChanges > 0 || removedDefault > 0) && (
        <div className="flex items-center gap-2.5 rounded-lg bg-warning-soft px-4 py-3 text-sm text-warning">
          <TriangleAlert className="size-4 flex-none" />
          {defaultChanges > 0
            ? `У ${defaultChanges} ${plural(defaultChanges, ['позиції', 'позиціях', 'позиціях'])} режим за замовчуванням зміниться на «${defaultName}».`
            : `У ${removedDefault} ${plural(removedDefault, ['позиції', 'позиціях', 'позиціях'])} буде вимкнено поточний режим за замовчуванням — першим стане наступний увімкнений.`}
        </div>
      )}

      <DialogFooter className="items-center sm:justify-between">
        <span className="num text-xs text-muted-foreground">
          Зміниться {n} {plural(n, ['позиція', 'позиції', 'позицій'])}
        </span>
        <span className="flex gap-2">
          <Button variant="ghost" onClick={onClose}>
            Скасувати
          </Button>
          <Button disabled={!touched || bulk.isPending} onClick={submit}>
            Застосувати до {rows.length}
          </Button>
        </span>
      </DialogFooter>
    </>
  )
}

function Block({ title, action, onAction, children, options = ACTIONS }: { title: string; action: BulkAction; onAction: (a: BulkAction) => void; children: React.ReactNode; options?: { value: BulkAction; label: string }[] }) {
  return (
    <section className="flex flex-col gap-3 rounded-[10px] border px-3.5 py-3">
      <div className="flex items-center justify-between gap-3">
        <h3 className="m-0 text-sm font-semibold">{title}</h3>
        <Segmented ariaLabel={title} value={action} onChange={onAction} options={options} />
      </div>
      {action !== 'keep' && children}
    </section>
  )
}

function ChipPicker({
  chosen,
  options,
  addLabel,
  onAdd,
  onRemove,
}: {
  chosen: { id: string; name: string }[]
  options: { id: string; name: string }[]
  addLabel: string
  onAdd: (id: string) => void
  onRemove: (id: string) => void
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {chosen.map((c) => (
        <RemovableChip key={c.id} label={`Прибрати «${c.name}»`} onRemove={() => onRemove(c.id)}>
          {c.name}
        </RemovableChip>
      ))}
      <DropdownMenu>
        <DropdownMenuTrigger asChild disabled={options.length === 0}>
          <Button variant="outline" size="sm" className="h-7 rounded-full px-2.5 text-xs">
            <Plus />
            {addLabel}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-72">
          {options.map((o) => (
            <DropdownMenuItem key={o.id} onSelect={() => onAdd(o.id)}>
              {o.name}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
