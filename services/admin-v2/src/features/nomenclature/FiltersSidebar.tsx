import { Search } from 'lucide-react'
import { useState } from 'react'

import { FilterPanel, FilterSection } from '@/components/shared/FilterPanel'
import { Segmented } from '@/components/shared/Segmented'
import { Checkbox } from '@/components/ui/checkbox'
import { Field, InputWithUnit } from '@/components/ui/field'
import { Input } from '@/components/ui/input'

import { useEquipment, useSuppliers } from './api'
import { COLUMN_LABEL, DEFAULT_COLUMNS, type NomColumn, useNomPrefs, useNomStore } from './filters'
import { nInt } from './format'
import { Grip, SortableRows, ToggleChip } from './parts'
import type { Carrier } from './types'

/** Nom-List-Filters: right sidebar «Фільтри й налаштування» (the same panel as the orders journal). */
export function FiltersSidebar({ open, onOpenChange, total }: { open: boolean; onOpenChange: (v: boolean) => void; total: number | undefined }) {
  const { filters: f, setFilters, resetFilters } = useNomStore()
  const prefs = useNomPrefs()
  const eq = useEquipment()
  const sup = useSuppliers()
  const [section, setSection] = useState('equipment')
  const [supQ, setSupQ] = useState('')

  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v])
  const eqName = (id: string) => (id === 'none' ? 'Без обладнання' : (eq.data?.find((e) => e.id === id)?.short ?? id))
  const supName = (id: string) => sup.data?.find((s) => s.id === id)?.name ?? id
  const numOrNull = (v: string) => {
    const n = Number(v.replace(',', '.'))
    return v.trim() && n > 0 ? n : null
  }

  const stockSummary = [
    f.carriers.length === 2 ? null : f.carriers.length === 0 ? 'жодного носія' : f.carriers[0] === 'sheet' ? 'аркуш' : 'рулон',
    f.stock === 'some' ? 'залишок є' : f.stock === 'zero' ? 'залишок 0' : null,
    f.stockBelow ? `менше ${nInt(f.stockBelow)}` : null,
  ].filter(Boolean)
  const costSummary = [f.indiv && 'індивідуальні множники', f.marginBelow && `маржа 1+ < ${f.marginBelow} %`, f.scheduled && 'заплановані ціни'].filter(Boolean)
  const visible = prefs.columns.filter((c) => c.visible).length

  return (
    <FilterPanel
      context="Номенклатура"
      open={open}
      onOpenChange={onOpenChange}
      onReset={resetFilters}
      resetLabel="Скинути"
      showLabel={total === undefined ? 'Показати' : `Показати ${nInt(total)}`}
      section={section}
      onSectionChange={setSection}
    >
      <FilterSection value="search" title="Пошук" summary={f.q.trim() || '—'} changed={f.q.trim().length >= 2}>
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input autoFocus value={f.q} onChange={(e) => setFilters({ q: e.target.value })} placeholder="Назва, коротка назва, артикул, ID" className="pl-9" aria-label="Пошук" />
        </div>
      </FilterSection>

      <FilterSection value="equipment" title="Обладнання" summary={f.equipment.map(eqName).join(' · ') || 'усе'} changed={f.equipment.length > 0}>
        <div className="flex flex-wrap gap-1.5">
          {[...(eq.data ?? []).filter((e) => e.kind !== 'coat').map((e) => ({ id: e.id, label: e.short })), { id: 'none', label: 'Без обладнання' }].map((e) => (
            <ToggleChip key={e.id} on={f.equipment.includes(e.id)} onClick={() => setFilters({ equipment: toggle(f.equipment, e.id) })}>
              {e.label}
            </ToggleChip>
          ))}
        </div>
      </FilterSection>

      <FilterSection value="supplier" title="Постачальник" summary={f.suppliers.map(supName).join(', ') || 'усі'} changed={f.suppliers.length > 0}>
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={supQ} onChange={(e) => setSupQ(e.target.value)} placeholder="Пошук постачальника" className="pl-9" aria-label="Пошук постачальника" />
        </div>
        <div className="flex flex-col">
          {(sup.data ?? [])
            .filter((s) => s.name.toLowerCase().includes(supQ.trim().toLowerCase()))
            .map((s) => (
              <label key={s.id} className="flex h-9 cursor-pointer items-center gap-2.5 text-sm">
                <Checkbox checked={f.suppliers.includes(s.id)} onCheckedChange={() => setFilters({ suppliers: toggle(f.suppliers, s.id) })} />
                <span className="truncate">{s.name}</span>
              </label>
            ))}
        </div>
      </FilterSection>

      <FilterSection value="stock" title="Носій і залишок" summary={stockSummary.join(' · ') || 'усі'} changed={stockSummary.length > 0}>
        {(['sheet', 'roll'] as Carrier[]).map((c) => (
          <label key={c} className="flex h-9 cursor-pointer items-center gap-2.5 text-sm">
            <Checkbox checked={f.carriers.includes(c)} onCheckedChange={() => setFilters({ carriers: toggle(f.carriers, c) })} />
            {c === 'sheet' ? 'Аркуш' : 'Рулон'}
          </label>
        ))}
        <Segmented
          ariaLabel="Залишок"
          value={f.stock}
          onChange={(stock) => setFilters({ stock })}
          options={[
            { value: 'any', label: 'Будь-який' },
            { value: 'some', label: 'Залишок є' },
            { value: 'zero', label: 'Залишок 0' },
          ]}
        />
        <Field label="Залишок менше" className="w-[180px]">
          <InputWithUnit unit="арк / м.п." className="pr-[76px]" value={f.stockBelow ?? ''} onChange={(e) => setFilters({ stockBelow: numOrNull(e.target.value) })} />
        </Field>
      </FilterSection>

      <FilterSection value="cost" title="Вартість" summary={costSummary.join(' · ') || '—'} changed={costSummary.length > 0}>
        <label className="flex h-9 cursor-pointer items-center gap-2.5 text-sm">
          <Checkbox checked={f.indiv} onCheckedChange={(v) => setFilters({ indiv: v === true })} />
          Індивідуальні множники
        </label>
        <Field label="Маржа на порозі 1+ нижче" className="w-[220px]">
          <InputWithUnit unit="%" value={f.marginBelow ?? ''} onChange={(e) => setFilters({ marginBelow: numOrNull(e.target.value) })} />
        </Field>
        <label className="flex h-9 cursor-pointer items-center gap-2.5 text-sm">
          <Checkbox checked={f.scheduled} onCheckedChange={(v) => setFilters({ scheduled: v === true })} />
          Заплановані нові ціни
        </label>
      </FilterSection>

      <FilterSection value="table" title="Налаштування таблиці" summary={`Колонки: ${visible} з ${prefs.columns.length}`} changed={JSON.stringify(prefs.columns) !== JSON.stringify(DEFAULT_COLUMNS)}>
        <ColumnsList columns={prefs.columns} onChange={prefs.setColumns} />
      </FilterSection>
    </FilterPanel>
  )
}

function ColumnsList({ columns, onChange }: { columns: NomColumn[]; onChange: (c: NomColumn[]) => void }) {
  return (
    <div className="flex flex-col">
      <SortableRows
        ids={columns.map((c) => c.id)}
        onReorder={(ids) => onChange(ids.map((id) => columns.find((c) => c.id === id)!))}
        rowClassName="border-b last:border-b-0"
      >
        {(id, h) => {
          const c = columns.find((x) => x.id === id)!
          const fixed = c.id === 'name'
          return (
            <div className="flex h-9 items-center gap-2.5 text-sm">
              <Grip h={h} label={`Перемістити «${COLUMN_LABEL[c.id]}»`} />
              <Checkbox
                id={`col-${c.id}`}
                checked={c.visible}
                disabled={fixed}
                onCheckedChange={(v) => onChange(columns.map((x) => (x.id === c.id ? { ...x, visible: v === true } : x)))}
              />
              <label htmlFor={`col-${c.id}`} className="cursor-pointer">
                {COLUMN_LABEL[c.id]}
                {c.id === 'prices' && ' · усі 11'}
              </label>
            </div>
          )
        }}
      </SortableRows>
    </div>
  )
}
