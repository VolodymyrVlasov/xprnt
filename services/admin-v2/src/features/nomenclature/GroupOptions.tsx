import { GripVertical, Plus, TriangleAlert, X } from 'lucide-react'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useSortableList } from '@/lib/useSortableList'
import { cn } from '@/lib/utils'

import { removedParams, SCHEME_LABEL, SCHEME_PARAMS, SCHEMES } from './options'
import { KV } from './parts'
import type { GroupOption, OptionAnchor, OptionParam, OptionScheme } from './types'

/** a small picture of the item with the place of the parameter */
export function AnchorGlyph({ anchor }: { anchor: OptionAnchor }) {
  const x = anchor.endsWith('l') && anchor !== 'all' ? 3.5 : anchor === 'tr' || anchor === 'r' || anchor === 'br' ? 12.5 : 8
  const y = ['tl', 't', 'tr'].includes(anchor) ? 3.5 : ['bl', 'b', 'br'].includes(anchor) ? 8.5 : 6
  const path: Partial<Record<OptionAnchor, string>> = { v: 'M8 1V11', h: 'M1 6H15', all: 'M1 4A3 3 0 0 1 4 1M12 1A3 3 0 0 1 15 4M15 8A3 3 0 0 1 12 11M4 11A3 3 0 0 1 1 8', top: 'M1 4A3 3 0 0 1 4 1M12 1A3 3 0 0 1 15 4', bottom: 'M15 8A3 3 0 0 1 12 11M4 11A3 3 0 0 1 1 8' }
  const line = path[anchor]
  return (
    <svg width={16} height={12} viewBox="0 0 16 12" aria-hidden className="flex-none fill-none stroke-current">
      <rect x={0.5} y={0.5} width={15} height={11} rx={1} opacity={anchor === 'all' || anchor === 'top' || anchor === 'bottom' ? 0.35 : 1} />
      {line ? <path d={line} strokeWidth={1.5} strokeDasharray={anchor === 'v' || anchor === 'h' ? '2 1.5' : undefined} /> : <circle cx={x} cy={y} r={1.6} className="fill-current stroke-none" />}
    </svg>
  )
}

export function GroupOptionsView({ options }: { options: GroupOption[] }) {
  return (
    <>
      {options.map((o) => (
        <KV key={o.id} label={o.name}>
          {o.params.map((p) => p.name).join(', ')}
          {o.scheme !== 'none' && <span className="text-muted-foreground"> · на схемі: {SCHEME_LABEL[o.scheme].toLowerCase()}</span>}
        </KV>
      ))}
    </>
  )
}

type Ask = { kind: 'scheme'; id: string; scheme: OptionScheme } | { kind: 'option'; id: string } | { kind: 'param'; id: string; paramId: string }

/** «Опції» of a group (Nom-Group-Options): what the calculator asks together with the item; never changes the price */
export function GroupOptionsEdit({ options, onChange, errors, usage }: { options: GroupOption[]; onChange: (o: GroupOption[]) => void; errors: Record<string, string>; usage: Record<string, string[]> }) {
  const [ask, setAsk] = useState<Ask | null>(null)
  const patch = (id: string, p: Partial<GroupOption>) => onChange(options.map((o) => (o.id === id ? { ...o, ...p } : o)))
  const sortable = useSortableList({
    ids: options.map((o) => o.id),
    onMove: (id, to) => {
      const rest = options.filter((o) => o.id !== id)
      onChange([...rest.slice(0, to), options.find((o) => o.id === id)!, ...rest.slice(to)])
    },
    label: (id) => options.find((o) => o.id === id)?.name || 'Опція',
  })
  const run = (a: Ask) => {
    if (a.kind === 'option') onChange(options.filter((o) => o.id !== a.id))
    else if (a.kind === 'param') patch(a.id, { params: options.find((o) => o.id === a.id)!.params.filter((p) => p.id !== a.paramId) })
    else patch(a.id, { scheme: a.scheme, params: structuredClone(SCHEME_PARAMS[a.scheme]) })
  }
  /** a change that loses parameters or is used by products is confirmed */
  const request = (a: Ask) => {
    const o = options.find((x) => x.id === a.id)!
    if (a.kind === 'scheme' ? o.params.length > 0 : (usage[a.id]?.length ?? 0) > 0) setAsk(a)
    else run(a)
  }
  const used = ask && ask.kind !== 'scheme' ? (usage[ask.id] ?? []) : []

  return (
    <>
      {options.map((o) => (
        <div key={o.id} {...sortable.itemProps(o.id)} className="flex flex-col gap-2 rounded-lg border px-3 pt-2.5 pb-2.5">
          <div className="grid grid-cols-[14px_minmax(0,1fr)_minmax(0,1fr)_36px] items-start gap-2.5">
            <button type="button" {...sortable.handleProps(o.id)} aria-label={`Перемістити опцію «${o.name || 'без назви'}»`} className="mt-2 grid h-10 cursor-grab place-items-center border-none bg-transparent p-0 text-muted-foreground">
              <GripVertical className="size-4" />
            </button>
            <Field label="Назва опції" error={errors[o.id]}>
              <Input value={o.name} placeholder="Наприклад, Колір" aria-label="Назва опції" aria-invalid={Boolean(errors[o.id])} onChange={(e) => patch(o.id, { name: e.target.value })} />
            </Field>
            <Field label="На схемі">
              <Select value={o.scheme} onValueChange={(v) => v !== o.scheme && request({ kind: 'scheme', id: o.id, scheme: v as OptionScheme })}>
                <SelectTrigger className="w-full" aria-label="На схемі">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SCHEMES.map((s) => (
                    <SelectItem key={s} value={s}>
                      {SCHEME_LABEL[s]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Button variant="ghost" size="icon" className="mt-2 h-10 w-9" aria-label={`Прибрати опцію «${o.name || 'без назви'}»`} onClick={() => request({ kind: 'option', id: o.id })}>
              <X />
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {o.params.map((p) => (
              <ParamChip key={p.id} param={p} onRename={(name) => patch(o.id, { params: o.params.map((x) => (x.id === p.id ? { ...x, name } : x)) })} onRemove={() => request({ kind: 'param', id: o.id, paramId: p.id })} />
            ))}
            <AddParam option={o} onAdd={(p) => patch(o.id, { params: [...o.params, p] })} />
          </div>
        </div>
      ))}
      <span className="sr-only" aria-live="polite">
        {sortable.announce}
      </span>
      <Button variant="ghost" size="sm" className="self-start font-medium text-primary hover:text-primary" onClick={() => onChange([...options, { id: `op-${crypto.randomUUID().slice(0, 8)}`, name: '', scheme: 'none', params: [] }])}>
        <Plus />
        Опція
      </Button>

      <Dialog open={ask !== null} onOpenChange={(v) => !v && setAsk(null)}>
        <DialogContent role="alertdialog" className="w-[440px] sm:max-w-[440px]" showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>{ask?.kind === 'scheme' ? 'Замінити параметри опції?' : ask?.kind === 'option' ? 'Прибрати опцію?' : 'Прибрати параметр?'}</DialogTitle>
            <DialogDescription>
              {ask?.kind === 'scheme' ? `Теперішні параметри буде замінено готовими для «${SCHEME_LABEL[ask.scheme]}».` : 'Її вже використовують вироби конструктора. У старих замовленнях текст лишиться.'}
            </DialogDescription>
          </DialogHeader>
          {used.length > 0 && (
            <div className="flex items-start gap-2.5 rounded-md bg-warning-soft px-4 py-3 text-sm text-warning">
              <TriangleAlert className="mt-0.5 size-4 flex-none" />
              {used.join(', ')}
            </div>
          )}
          <DialogFooter>
            <Button variant="ghost" autoFocus onClick={() => setAsk(null)}>
              Скасувати
            </Button>
            <Button
              variant={ask?.kind === 'scheme' ? 'default' : 'destructive'}
              onClick={() => {
                if (ask) run(ask)
                setAsk(null)
              }}
            >
              {ask?.kind === 'scheme' ? 'Замінити' : 'Прибрати'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

/** a click on the name renames the parameter */
function ParamChip({ param, onRename, onRemove }: { param: OptionParam; onRename: (name: string) => void; onRemove: () => void }) {
  const [edit, setEdit] = useState(false)
  return (
    <span className="inline-flex h-6 items-center gap-1 rounded-sm bg-muted pr-1 pl-2 text-xs leading-none font-medium whitespace-nowrap">
      {param.anchor && <AnchorGlyph anchor={param.anchor} />}
      {edit ? (
        <NameInput initial={param.name} onDone={(name) => (name && onRename(name), setEdit(false))} />
      ) : (
        <button type="button" title="Перейменувати" onClick={() => setEdit(true)} className="cursor-text border-none bg-transparent p-0 text-inherit">
          {param.name}
        </button>
      )}
      <button type="button" aria-label={`Прибрати «${param.name}»`} onClick={onRemove} className="grid size-5 cursor-pointer place-items-center rounded-sm border-none bg-transparent p-0 text-muted-foreground hover:text-foreground">
        <X className="size-3.5" />
      </button>
    </span>
  )
}

function NameInput({ initial, onDone }: { initial: string; onDone: (name: string) => void }) {
  const [v, setV] = useState(initial)
  return (
    <input
      autoFocus
      aria-label="Назва параметра"
      value={v}
      size={Math.max(8, v.length)}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => onDone(v.trim())}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur()
        else if (e.key === 'Escape') {
          e.stopPropagation()
          onDone('')
        }
      }}
      className="h-5 rounded-sm border border-input bg-background px-1 text-xs font-medium outline-none"
    />
  )
}

/** ready parameters come back from a menu; without a scheme the name is free; nothing to add — no button */
function AddParam({ option, onAdd }: { option: GroupOption; onAdd: (p: OptionParam) => void }) {
  const [typing, setTyping] = useState(false)
  const removed = removedParams(option)
  const cls = cn('h-7 rounded-full px-2.5 text-xs')
  if (option.scheme === 'none')
    return typing ? (
      <span className="inline-flex h-6 items-center rounded-sm bg-muted px-1.5">
        <NameInput
          initial=""
          onDone={(name) => {
            if (name && !option.params.some((p) => p.name.toLowerCase() === name.toLowerCase())) onAdd({ id: `p-${crypto.randomUUID().slice(0, 8)}`, name })
            setTyping(false)
          }}
        />
      </span>
    ) : (
      <Button variant="outline" size="sm" className={cls} onClick={() => setTyping(true)}>
        <Plus />
        Параметр
      </Button>
    )
  if (!removed.length) return null
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" className={cls}>
          <Plus />
          Параметр
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {removed.map((p) => (
          <DropdownMenuItem key={p.id} onSelect={() => onAdd(structuredClone(p))}>
            <AnchorGlyph anchor={p.anchor!} />
            {p.name}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
