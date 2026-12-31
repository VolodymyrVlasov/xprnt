import { Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router'

import { Segmented } from '@/components/shared/Segmented'
import { Button } from '@/components/ui/button'
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from '@/components/ui/context-menu'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useContractCount } from '@/features/contracts/api'
import { formatInt } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { ClientKind, ClientTab } from '@/types/clients'

import { defaultClientFilters, useClientCounts, useClientsStore, useClientTabs, useSaveClientTabs, useSuppliers } from './api'

export const CONTRACTS_TAB = 'contracts'
export const SUPPLIERS_TAB = 'suppliers'

/** tabs of «Клієнти»: contacts, companies, saved filters, suppliers and the contracts, which have a page of their own */
export function ClientTabs({ value }: { value: string }) {
  const go = useNavigate()
  const store = useClientsStore()
  const saveTabs = useSaveClientTabs()
  const custom = useClientTabs().data ?? []
  const counts = useClientCounts(['contacts', 'companies', ...custom.map((t) => t.id)], store.filters)
  const suppliers = useSuppliers(store.filters.q ?? '').data?.length
  const contracts = useContractCount()
  const open = (id: string) => {
    store.setTab(id)
    if (value === CONTRACTS_TAB) void go('/clients')
  }
  return (
    <div role="tablist" aria-label="Вкладки клієнтів" className="inline-flex h-9 items-center gap-0.5 rounded-lg bg-muted p-[3px] [&>button]:flex-none">
      {[{ id: 'contacts', name: 'Контакти' }, { id: 'companies', name: 'Компанії' }, ...custom].map((t) => (
        <TabButton key={t.id} label={t.name} count={counts[t.id]} on={value === t.id} onClick={() => open(t.id)} onDelete={'kind' in t ? () => saveTabs.mutate(custom.filter((x) => x.id !== t.id)) : undefined} />
      ))}
      <TabButton label="Постачальники" count={suppliers} on={value === SUPPLIERS_TAB} onClick={() => open(SUPPLIERS_TAB)} />
      <TabButton label="Договори" count={contracts} on={value === CONTRACTS_TAB} onClick={() => void go('/clients/contracts')} />
      <NewTabButton onCreate={(t) => (saveTabs.mutate([...custom, t]), open(t.id))} />
    </div>
  )
}

function TabButton({ label, count, on, onClick, onDelete }: { label: string; count?: number; on: boolean; onClick: () => void; onDelete?: () => void }) {
  const btn = (
    <button
      type="button"
      role="tab"
      aria-selected={on}
      onClick={onClick}
      className={cn('inline-flex h-[30px] cursor-pointer items-center gap-1.5 rounded-md border-none px-2.5 text-[13px] font-medium whitespace-nowrap text-muted-foreground', on ? 'bg-background text-foreground shadow-xs' : 'bg-transparent hover:text-foreground')}
    >
      {label}
      <span className="num inline-flex h-[18px] min-w-[22px] items-center justify-center rounded-full bg-foreground/8 px-1.5 text-[11px] text-muted-foreground">{count === undefined ? '…' : formatInt(count)}</span>
    </button>
  )
  if (!onDelete) return btn
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{btn}</ContextMenuTrigger>
      <ContextMenuContent className="w-48">
        <ContextMenuItem variant="destructive" onSelect={onDelete}>
          <Trash2 />
          Видалити вкладку
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  )
}

/** «+» → a saved filter as a tab (e.g. «З боргом»). */
function NewTabButton({ onCreate }: { onCreate: (t: ClientTab) => void }) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [kind, setKind] = useState<ClientKind>('contacts')
  const [balance, setBalance] = useState<'all' | 'debt' | 'overpaid'>('debt')
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" aria-label="Нова вкладка" className="grid size-[30px] cursor-pointer place-items-center rounded-md border-none bg-transparent text-muted-foreground hover:text-foreground">
          <Plus className="size-4" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="flex w-80 flex-col gap-3 p-4">
        <span className="text-base font-semibold">Нова вкладка</span>
        <Field label="Назва">
          <Input autoFocus maxLength={24} value={name} onChange={(e) => setName(e.target.value)} aria-label="Назва вкладки" />
        </Field>
        <Field label="Записи" plain>
          <Segmented ariaLabel="Записи" value={kind} onChange={setKind} options={[{ value: 'contacts', label: 'Контакти' }, { value: 'companies', label: 'Компанії' }]} />
        </Field>
        <Field label="Баланс" plain>
          <Segmented ariaLabel="Баланс вкладки" value={balance} onChange={setBalance} options={[{ value: 'all', label: 'Усі' }, { value: 'debt', label: 'Борг' }, { value: 'overpaid', label: 'Переплата' }]} />
        </Field>
        <div className="flex gap-2">
          <Button
            disabled={!name.trim()}
            onClick={() => {
              onCreate({ id: `ctab-${Date.now().toString(36)}`, name: name.trim(), kind, filter: { ...defaultClientFilters(), balance }, order: 99 })
              setOpen(false)
              setName('')
            }}
          >
            Створити
          </Button>
          <Button variant="ghost" onClick={() => setOpen(false)}>
            Скасувати
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}
