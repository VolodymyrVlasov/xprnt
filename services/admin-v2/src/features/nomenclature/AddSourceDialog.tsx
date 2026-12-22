import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DefaultMark, Field } from '@/components/ui/field'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'

import { useEquipment, useGroup } from './api'
import { SELECT_TRIGGER } from './helpers'
import { Grip, SortableRows } from './parts'
import type { CoatingBinding, EquipmentBinding, NomNode } from './types'

export type SourceKind = 'print' | 'cut' | 'coat'

const TITLE: Record<SourceKind, string> = { print: 'Додати обладнання · Друк', cut: 'Додати обладнання · Порізка', coat: 'Додати покриття' }

/**
 * Nom-Group-Add-Equip / Nom-Group-Add-Coat — ONE form for print, cut and coatings:
 * source select on top, its variants with switches below (all ON at first), «Скасувати · Додати» (disabled only when all are off).
 * Print / cut: modes in drag order, the first enabled one is the default (grey ✓).
 */
export function AddSourceDialog({
  kind,
  onClose,
  excludeIds,
  coatingGroups,
  onAddEquipment,
  onAddCoating,
}: {
  kind: SourceKind | null
  onClose: () => void
  /** equipment ids already in THIS section (print or cut) / coating group ids already added */
  excludeIds: string[]
  /** groups that can be used as coatings (the «Покриття» folder of the tree) */
  coatingGroups: NomNode[]
  onAddEquipment: (b: EquipmentBinding) => void
  onAddCoating: (b: CoatingBinding) => void
}) {
  return (
    <Dialog open={kind !== null} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="w-[480px] gap-4 sm:max-w-[480px]" style={{ '--field-bg': 'var(--background)' } as React.CSSProperties}>
        {kind && (
          <Body
            key={kind}
            kind={kind}
            excludeIds={excludeIds}
            coatingGroups={coatingGroups}
            onCancel={onClose}
            onAddEquipment={(b) => {
              onAddEquipment(b)
              onClose()
            }}
            onAddCoating={(b) => {
              onAddCoating(b)
              onClose()
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

function Body({
  kind,
  excludeIds,
  coatingGroups,
  onCancel,
  onAddEquipment,
  onAddCoating,
}: {
  kind: SourceKind
  excludeIds: string[]
  coatingGroups: NomNode[]
  onCancel: () => void
  onAddEquipment: (b: EquipmentBinding) => void
  onAddCoating: (b: CoatingBinding) => void
}) {
  const eq = useEquipment()
  // no equipment kinds: every machine not yet in this section, by name; the user chooses the section
  const machines = (eq.data ?? []).filter((e) => !excludeIds.includes(e.id)).sort((a, b) => a.name.localeCompare(b.name, 'uk'))
  const groups = coatingGroups.filter((g) => !excludeIds.includes(g.id))
  const [source, setSource] = useState<string>('')
  const sourceId = source || (kind === 'coat' ? groups[0]?.id : machines[0]?.id) || ''
  const machine = machines.find((m) => m.id === sourceId)
  const coat = useGroup(kind === 'coat' && sourceId ? sourceId : null)

  // per source: row order + enabled set
  const [order, setOrder] = useState<Record<string, string[]>>({})
  const [on, setOn] = useState<Record<string, string[]>>({})
  const variants: { id: string; name: string; locked?: boolean }[] = machine ? machine.modes.map((m) => ({ ...m, locked: m.required || !m.toggleable })) : kind === 'coat' ? (coat.data?.items ?? []).map((i) => ({ id: String(i.id), name: i.name })) : []
  const ids = order[sourceId] ?? variants.map((v) => v.id)
  // after a source is chosen everything is ON; the user switches off what is not needed
  const enabled = on[sourceId] ?? ids
  const name = (id: string) => variants.find((v) => v.id === id)?.name ?? id
  const enabledInOrder = ids.filter((id) => enabled.includes(id) || Boolean(variants.find((v) => v.id === id)?.locked))
  const locked = (id: string) => Boolean(variants.find((v) => v.id === id)?.locked)
  const toggle = (id: string) => !locked(id) && setOn((m) => ({ ...m, [sourceId]: enabled.includes(id) ? enabled.filter((x) => x !== id) : [...enabled, id] }))

  const empty = kind === 'coat' ? groups.length === 0 : machines.length === 0

  return (
    <>
      <DialogHeader>
        <DialogTitle className="text-lg leading-7">{TITLE[kind]}</DialogTitle>
      </DialogHeader>
      {empty ? (
        <p className="m-0 text-sm text-muted-foreground">{kind === 'coat' ? 'Усі групи покриттів уже додано' : 'Усе обладнання вже додано в цей розділ'}</p>
      ) : (
        <>
          <Field label={kind === 'coat' ? 'Група покриттів' : 'Обладнання'}>
            <Select value={sourceId} onValueChange={setSource}>
              <SelectTrigger className={SELECT_TRIGGER}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {kind === 'coat'
                  ? groups.map((g) => (
                      <SelectItem key={g.id} value={g.id}>
                        {g.name}
                      </SelectItem>
                    ))
                  : machines.map((m) => (
                      <SelectItem key={m.id} value={m.id}>
                        {m.name} · {m.short}
                      </SelectItem>
                    ))}
              </SelectContent>
            </Select>
          </Field>
          <div className="flex flex-col">
            <span className="mb-1 text-xs leading-4 font-medium text-field-label">{kind === 'print' ? 'Режими друку' : kind === 'cut' ? 'Операції' : 'Варіанти'}</span>
            {kind === 'coat' ? (
              variants.map((v) => <VariantRow key={v.id} name={v.name} on={enabled.includes(v.id)} onToggle={() => toggle(v.id)} />)
            ) : (
              <SortableRows ids={ids} onReorder={(next) => setOrder((m) => ({ ...m, [sourceId]: next }))}>
                {(id, h) => (
                  <VariantRow name={name(id)} on={enabled.includes(id) || locked(id)} locked={locked(id)} onToggle={() => toggle(id)} isDefault={enabledInOrder[0] === id} grip={<Grip h={h} label={`Перемістити «${name(id)}»`} />} />
                )}
              </SortableRows>
            )}
          </div>
        </>
      )}
      <DialogFooter>
        <Button variant="ghost" onClick={onCancel}>
          Скасувати
        </Button>
        <Button
          disabled={enabledInOrder.length === 0}
          onClick={() =>
            kind === 'coat'
              ? onAddCoating({ groupId: sourceId, variants: enabledInOrder.map(Number) })
              : onAddEquipment({ equipmentId: sourceId, modes: enabledInOrder })
          }
        >
          Додати
        </Button>
      </DialogFooter>
    </>
  )
}

/** `locked`: a required or non-toggleable option of the machine — always on, the switch is disabled. */
function VariantRow({ name, on, onToggle, isDefault, grip, locked }: { name: string; on: boolean; onToggle: () => void; isDefault?: boolean; grip?: React.ReactNode; locked?: boolean }) {
  return (
    <div className="flex h-9 items-center gap-2 border-b text-sm">
      {grip}
      <span className={cn('flex min-w-0 flex-1 items-center gap-1 truncate', !on && 'text-muted-foreground')}>
        {name}
        {isDefault && <DefaultMark />}
      </span>
      <Switch checked={on} disabled={locked} onCheckedChange={onToggle} aria-label={name} />
    </div>
  )
}
