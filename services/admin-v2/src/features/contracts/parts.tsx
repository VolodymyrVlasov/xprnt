import { Check, CircleAlert, Search, Upload } from 'lucide-react'
import { Slot } from 'radix-ui'
import { Fragment, type ReactNode, useRef, useState } from 'react'

import { useOrganizations } from '@/components/order/requisites/api'
import { DateInput } from '@/components/shared/DateInput'
import { Button } from '@/components/ui/button'
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Field, InputWithUnit } from '@/components/ui/field'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Switch } from '@/components/ui/switch'
import { Chip } from '@/features/money/parts'
import { sheetsCss } from '@/features/print-forms/print'
import { Pick } from '@/features/settings/Pick'
import { fileSize, formatInt } from '@/lib/format'
import { ORDER_STATUS_CLASS } from '@/lib/status'
import { cn } from '@/lib/utils'

import { fileFits, useContractBuyers } from './api'
import { EVERY_LABEL, PAY_KINDS, PAY_LABEL, STATE_LABEL } from './model'
import type { ContractBuyer, ContractState, PayTerms, Piece, Sheet, Terms } from './types'

export const MUTED = 'bg-foreground/8 text-muted-foreground'
export const OK = 'bg-success-soft text-success'
const STATE_CLASS: Record<ContractState, string> = { draft: MUTED, sent: ORDER_STATUS_CLASS.execution, signed: OK, soon: 'bg-warning-soft text-warning', ended: MUTED }
export const ContractBadge = ({ state }: { state: ContractState }) => <Chip className={STATE_CLASS[state]}>{STATE_LABEL[state]}</Chip>

// ---------------------------------------------------------------- the sheet

const PIECE = { text: '', gap: 'pf-gap', var: 'ct-v' }
const Pieces = ({ p }: { p: Piece[] }) =>
  p.map((x, i) =>
    x.kind === 'text' ? (
      <Fragment key={i}>{x.text}</Fragment>
    ) : (
      <span key={i} className={PIECE[x.kind]}>
        {x.text}
      </span>
    ),
  )

/** A4 page of a contract or the offer; the same markup goes to the printer */
export function Paper({ sheet, zoom = 0.84, box }: { sheet: Sheet; zoom?: number; box?: React.Ref<HTMLDivElement> }) {
  return (
    <div className="flex min-h-0 flex-1 items-start justify-center overflow-auto bg-muted p-5 phone:justify-start phone:p-3">
      <style>{sheetsCss}</style>
      <div ref={box} style={{ zoom }}>
        <article className="pf pf-rs ct">
          <h1 className="pf-t c">
            <Pieces p={sheet.title} />
          </h1>
          {sheet.city && (
            <p className="ct-city">
              <span>{sheet.city}</span>
              <span>{sheet.date}</span>
            </p>
          )}
          {sheet.preamble.length > 0 && (
            <p>
              <Pieces p={sheet.preamble} />
            </p>
          )}
          {sheet.sections.map((s, i) => (
            <section key={i}>
              <h2>
                {i + 1}. {s.title}
              </h2>
              {s.clauses.map((c, j) => (
                <p key={j}>
                  {i + 1}.{j + 1}. <Pieces p={c} />
                </p>
              ))}
            </section>
          ))}
          {sheet.signers && (
            <div className="pf-sg">
              {(['Продавець', 'Покупець'] as const).map((label, i) => (
                <div key={label}>
                  {label}
                  <div className="pf-ln" style={{ gridTemplateColumns: '1fr 1.4fr' }}>
                    <span>підпис</span>
                    <span>
                      <i>{sheet.signers![i]}</i>
                      ПІБ
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </article>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- rows and fields

export function Warning({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div role="status" className="flex min-h-11 flex-none items-center gap-2.5 rounded-lg bg-warning-soft px-3 py-1.5 text-[13px] leading-5">
      <CircleAlert className="size-4 flex-none text-warning" />
      <span className="num flex-1">{children}</span>
      {action}
    </div>
  )
}

const STEPS = ['Чернетка', 'Надіслано', 'Підписано']
export function Steps({ state }: { state: ContractState }) {
  const current = state === 'draft' ? 0 : state === 'sent' ? 1 : 3
  return (
    <ol aria-label="Етапи договору" className="mx-auto flex w-full max-w-[420px] min-w-0 flex-1 items-start phone:order-last phone:basis-full">
      {STEPS.map((s, i) => {
        const done = i < current
        const cur = i === current
        return (
          <li key={s} aria-current={cur ? 'step' : undefined} className="relative flex min-w-0 flex-1 flex-col items-center gap-1">
            {i > 0 && <span className={cn('absolute top-[9px] right-1/2 left-[-50%] h-px', done || cur ? 'bg-primary' : 'bg-border')} />}
            <span className={cn('num relative z-[1] grid size-[18px] place-items-center rounded-full text-[10px] font-semibold', done && 'bg-primary text-primary-foreground', cur && 'bg-background text-primary shadow-[0_0_0_2px_var(--primary),0_0_0_5px_color-mix(in_oklab,var(--primary)_18%,transparent)]', !done && !cur && 'border bg-background text-muted-foreground')}>
              {done ? <Check className="size-3" strokeWidth={3} /> : i + 1}
            </span>
            <span className={cn('text-[11px] leading-[14px]', cur ? 'font-semibold text-primary' : done ? 'text-foreground' : 'text-muted-foreground')}>{s}</span>
          </li>
        )
      })}
    </ol>
  )
}

/** whole number; an empty field is 0, and the form does not let it go */
export function NumberInput({ label, unit, value, onChange, max = 9_999_999 }: { label: string; unit: string; value: number; onChange: (n: number) => void; max?: number }) {
  return (
    <Field label={label}>
      <InputWithUnit
        unit={unit}
        inputMode="numeric"
        className={cn(unit.length > 3 && 'pr-[76px]')}
        aria-label={label}
        aria-invalid={!value || undefined}
        value={value ? formatInt(value) : ''}
        onChange={(e) => {
          const n = Number(e.target.value.replace(/\D/g, ''))
          if (n <= max) onChange(n)
        }}
      />
    </Field>
  )
}

export function PayFields({ pay, onChange, limit }: { pay: PayTerms; onChange: (p: Partial<PayTerms>) => void; limit: ReactNode }) {
  const days = <NumberInput label="Оплатити протягом" unit={pay.kind === 'deferral' ? 'днів' : 'роб. днів'} max={180} value={pay.days} onChange={(n) => onChange({ days: n })} />
  return (
    <>
      <Pick label="Умови оплати" value={pay.kind} options={PAY_KINDS.map((value) => ({ value, label: PAY_LABEL[value] }))} onPick={(kind) => onChange({ kind })} />
      {pay.kind === 'period' && (
        <div className="grid grid-cols-2 gap-3">
          <Pick label="Період" value={pay.every} options={(['month', 'twoWeeks'] as const).map((value) => ({ value, label: EVERY_LABEL[value] }))} onPick={(every) => onChange({ every })} />
          {days}
        </div>
      )}
      {pay.kind === 'sum' && (
        <div className="grid grid-cols-2 gap-3">
          <NumberInput label="Рахунок від суми" unit="₴" value={pay.amount} onChange={(n) => onChange({ amount: n })} />
          {days}
        </div>
      )}
      {pay.kind === 'deferral' && days}
      {pay.kind === 'parts' && <NumberInput label="Наперед" unit="%" max={99} value={pay.advance} onChange={(n) => onChange({ advance: n })} />}
      {pay.kind === 'prepay' ? null : limit}
    </>
  )
}
export function TermsFields({ value, onChange, untilLabel = 'Діє до' }: { value: Terms; onChange: (t: Terms) => void; untilLabel?: string }) {
  const until = (
    <Field label={untilLabel}>
      <DateInput className="h-10" ariaLabel={untilLabel} value={value.until || null} onChange={(d) => onChange({ ...value, until: d ?? '' })} invalid={!value.until} />
    </Field>
  )
  return (
    <>
      <PayFields
        pay={value.pay}
        onChange={(p) => onChange({ ...value, pay: { ...value.pay, ...p } })}
        limit={
          <div className="grid grid-cols-2 gap-3">
            <NumberInput label="Ліміт боргу" unit="₴" value={value.limit} onChange={(limit) => onChange({ ...value, limit })} />
            {until}
          </div>
        }
      />
      {value.pay.kind === 'prepay' && until}
    </>
  )
}
export function SwitchRow({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex min-h-6 items-center justify-between gap-3 text-[13px]">
      {label}
      <Switch checked={checked} onCheckedChange={onChange} />
    </label>
  )
}
export function SellerPick({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const orgs = useOrganizations().data ?? []
  return <Pick label="Продавець" value={value} options={orgs.map((o) => ({ value: o.id, label: o.name }))} onPick={onChange} />
}

export function BuyerSelect({ text, onPick }: { text: string; onPick: (b: ContractBuyer) => void }) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const list = useContractBuyers({ q }, open)
  return (
    <Field label="Покупець">
      <Popover open={open} onOpenChange={setOpen} modal>
        <PopoverTrigger asChild>
          <button type="button" role="combobox" aria-expanded={open} aria-label="Покупець" className="flex h-10 w-full cursor-pointer items-center justify-between gap-2 rounded-md border border-input-soft bg-background px-3.5 text-left text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50">
            <span className="truncate">{text}</span>
            <Search className="size-4 flex-none text-muted-foreground" />
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-(--radix-popover-trigger-width) p-0">
          <Command shouldFilter={false}>
            <CommandInput value={q} onValueChange={setQ} placeholder="Назва, ПІБ або ЄДРПОУ" />
            <CommandList>
              <CommandEmpty>{list.isFetching ? 'Шукаємо…' : 'Нікого не знайдено'}</CommandEmpty>
              {list.data?.map((b) => (
                <CommandItem key={b.id} value={b.id} onSelect={() => (onPick(b), setOpen(false))}>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate">{b.name}</span>
                    <span className="num truncate text-xs text-muted-foreground">{b.sub}</span>
                  </span>
                  {b.contract && <span className="num text-xs text-muted-foreground">№ {b.contract.number}</span>}
                </CommandItem>
              ))}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </Field>
  )
}

const FILES = 'application/pdf,image/*'
/** the child, a button, opens the choice of a file */
export function FilePicker({ onPick, children }: { onPick: (f: File) => void; children: ReactNode }) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <>
      <Slot.Root onClick={() => input.current?.click()}>{children}</Slot.Root>
      <input
        ref={input}
        type="file"
        accept={FILES}
        hidden
        aria-label="Файл"
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f && fileFits(f)) onPick(f)
          e.target.value = ''
        }}
      />
    </>
  )
}
export function DropScan({ file, onFile }: { file: File | null; onFile: (f: File | null) => void }) {
  const [over, setOver] = useState(false)
  return (
    <div
      onDragOver={(e) => (e.preventDefault(), setOver(true))}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault()
        setOver(false)
        const f = e.dataTransfer.files[0]
        if (f && fileFits(f)) onFile(f)
      }}
      className={cn('flex flex-col items-center gap-2 rounded-lg border-[1.5px] border-dashed border-input px-4 py-5 text-center text-sm', over && 'border-primary')}
    >
      <Upload className="size-6 text-muted-foreground" />
      <b className="max-w-full truncate font-semibold">{file?.name ?? 'Скан договору'}</b>
      {file && <span className="num text-xs text-muted-foreground">{fileSize(file.size)}</span>}
      <FilePicker onPick={onFile}>
        <Button variant="outline" size="sm">
          {file ? 'Вибрати інший' : 'Вибрати файл'}
        </Button>
      </FilePicker>
    </div>
  )
}
