import { Ban, Check, ClipboardCheck } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'

import { FormDialog } from '@/components/shared/FormDialog'
import { Segmented } from '@/components/shared/Segmented'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field, InputWithUnit } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { useBranchScope } from '@/features/branches/scope'
import { useCurrentUser } from '@/features/auth/authStore'
import { KeyValue } from '@/features/merged/parts'
import { attempt } from '@/features/money/form'
import { parseNum } from '@/features/nomenclature/format'
import { formatDateTime, formatInt, formatMoney } from '@/lib/format'

import { useDocument, useItemMovements, useStockGroups, useStockWrites } from './api'
import { DOC_LABEL, itemText, qtyText, qtyUnit, signed, UNIT, validQty } from './model'
import { BranchField, Dash, DocBadge, PickItem, td, th } from './parts'
import { type Balance, type CountScope, WRITEOFF_REASONS } from './types'

/** «Списання» (Stock-Writeoff): material that did not go to an order */
export function WriteoffDialog({ initial, onClose }: { initial: Balance | null; onClose: () => void }) {
  const scope = useBranchScope()
  const { writeOff } = useStockWrites()
  const [branchId, setBranchId] = useState(scope.branchId)
  const [b, setB] = useState(initial)
  const [roll, setRoll] = useState('')
  const [qtyInput, setQty] = useState('')
  const [reason, setReason] = useState('')
  const [comment, setComment] = useState('')
  const rolls = (b?.rolls ?? []).filter((r) => r.branchId === branchId)
  const chosen = rolls.find((r) => r.no === roll) ?? (rolls.length === 1 ? rolls[0] : undefined)
  const have = !b || !branchId ? null : b.carrier === 'roll' ? (chosen?.restMp ?? null) : (b.byBranch?.[branchId] ?? b.onHand)
  const qty = parseNum(qtyInput)
  const tooMuch = have !== null && qty > have
  const good = b && have !== null && qty > 0 && validQty(qty, b.unit) && !tooMuch && reason && (reason !== 'Інше' || comment.trim())
  return (
    <FormDialog
      title="Списання"
      width={520}
      onClose={onClose}
      action={{
        label: 'Списати',
        icon: <Check />,
        disabled: !good,
        run: () =>
          attempt('Не списано')(writeOff({ branchId, balanceId: b!.id, roll: chosen?.no ?? null, qty, reason, comment }), (r) => {
            toast.success(`${r.number}: списано ${qtyUnit(qty, b!.unit)}`)
            onClose()
          }),
      }}
    >
      <div className="flex flex-col gap-4">
        {scope.showBranch && <BranchField value={branchId} onChange={setBranchId} />}
        <Field label="Позиція">
          <PickItem text={b && itemText(b)} branchId={branchId} onPick={(x) => (setB(x), setRoll(''))} />
        </Field>
        {b?.carrier === 'roll' && (
          <Field label="Рулон">
            <Select value={chosen?.no ?? ''} onValueChange={setRoll}>
              <SelectTrigger className="num w-full" aria-label="Рулон">
                <SelectValue placeholder={rolls.length ? 'Виберіть рулон' : 'Рулонів немає'} />
              </SelectTrigger>
              <SelectContent>
                {rolls.map((r) => (
                  <SelectItem key={r.no} value={r.no}>
                    {r.no} · {qtyUnit(r.restMp, 'mp')}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Кількість" error={tooMuch ? 'На складі стільки немає' : undefined}>
            <InputWithUnit unit={UNIT[b?.unit ?? 'sheet']} aria-label="Кількість" aria-invalid={tooMuch || undefined} value={qtyInput} onChange={(e) => setQty(e.target.value)} />
          </Field>
          <Field label="Причина">
            <Select value={reason} onValueChange={setReason}>
              <SelectTrigger className="w-full" aria-label="Причина">
                <SelectValue placeholder="Виберіть" />
              </SelectTrigger>
              <SelectContent>
                {WRITEOFF_REASONS.map((r) => (
                  <SelectItem key={r} value={r}>
                    {r}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </div>
        {b && have !== null && (
          <div className="flex flex-col gap-2 text-sm">
            <KeyValue label="На складі">{qtyUnit(have, b.unit)}</KeyValue>
            <KeyValue label="Залишиться" strong>
              {qty > 0 && !tooMuch ? qtyUnit(Math.round((have - qty) * 100) / 100, b.unit) : '—'}
            </KeyValue>
          </div>
        )}
        <Field label="Коментар">
          <Input value={comment} aria-label="Коментар" onChange={(e) => setComment(e.target.value)} />
        </Field>
      </div>
    </FormDialog>
  )
}

const SCOPES = [
  { value: 'all', label: 'Весь склад' },
  { value: 'groups', label: 'Групи' },
  { value: 'items', label: 'Вибрані позиції' },
] satisfies Array<{ value: CountScope; label: string }>

/** «Новий переоблік» (Count-New) */
/** each roll is a row of its own */
const rowsOf = (b: Balance) => (b.carrier === 'roll' ? b.rolls.length : 1)
export function CountDialog({ picked, onClose }: { picked: Balance[]; onClose: () => void }) {
  const navigate = useNavigate()
  const branch = useBranchScope()
  const groups = useStockGroups().data
  const { startCount } = useStockWrites()
  const [branchId, setBranchId] = useState(branch.branchId)
  const [scope, setScope] = useState<CountScope>(picked.length ? 'items' : 'groups')
  const [ids, setIds] = useState<string[]>([])
  const [items, setItems] = useState(picked)
  const [showBook, setShowBook] = useState(true)
  const count = useMemo(() => (scope === 'items' ? items.reduce((s, b) => s + rowsOf(b), 0) : (groups ?? []).filter((g) => scope === 'all' || ids.includes(g.id)).reduce((s, g) => s + g.countRows, 0)), [scope, items, groups, ids])
  return (
    <FormDialog
      title="Новий переоблік"
      width={520}
      onClose={onClose}
      action={{
        label: 'Почати',
        icon: <ClipboardCheck />,
        disabled: !count || !branchId,
        run: () => attempt('Переоблік не почато')(startCount({ branchId, scope, groupIds: ids, balanceIds: items.map((b) => b.id), showBook }), (r) => void navigate(`/stock/counts/${encodeURIComponent(r.id)}`)),
      }}
    >
      <div className="flex flex-col gap-4">
        {branch.showBranch && <BranchField value={branchId} onChange={setBranchId} />}
        <Segmented ariaLabel="Що рахуємо" value={scope} onChange={setScope} options={SCOPES} className="self-start" />
        {scope === 'groups' && (
          <div className="max-h-72 overflow-auto rounded-lg border px-4 py-2">
            {!groups && <Skeleton className="my-2 h-24 w-full" />}
            {groups?.filter((g) => g.countRows).map((g) => (
              <label key={g.id} className="flex min-h-8 cursor-pointer items-center gap-2.5 text-sm">
                <Checkbox checked={ids.includes(g.id)} onCheckedChange={(v) => setIds(v ? [...ids, g.id] : ids.filter((x) => x !== g.id))} />
                <span className="flex-1">{g.name}</span>
                <span className="num text-[13px] text-muted-foreground">{formatInt(g.countRows)}</span>
              </label>
            ))}
          </div>
        )}
        {scope === 'items' && (
          <div className="flex flex-col gap-2">
            {items.map((b) => (
              <label key={b.id} className="flex min-h-8 cursor-pointer items-center gap-2.5 text-sm">
                <Checkbox checked onCheckedChange={() => setItems(items.filter((x) => x !== b))} />
                <span className="flex-1 truncate">{itemText(b)}</span>
              </label>
            ))}
            <PickItem text={null} branchId={branchId} onPick={(b) => setItems(items.some((x) => x.id === b.id) ? items : [...items, b])} />
          </div>
        )}
        <label className="flex cursor-pointer items-center justify-between gap-3 text-sm">
          Показувати облікову кількість
          <Switch checked={showBook} onCheckedChange={setShowBook} />
        </label>
        <KeyValue label="Позицій" strong>
          {formatInt(count)}
        </KeyValue>
      </div>
    </FormDialog>
  )
}

/** a write-off opened from «Документи» */
export function DocDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const admin = useCurrentUser().role.role === 'admin'
  const scope = useBranchScope()
  const { data: d, isError } = useDocument(id)
  const { cancelDocument } = useStockWrites()
  const [busy, setBusy] = useState(false)
  const cancel = async () => {
    setBusy(true)
    await attempt('Проведення не скасовано')(cancelDocument(id), (r) => {
      toast.success(`${r.number}: проведення скасовано`)
      onClose()
    })
    setBusy(false)
  }
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-[520px]">
        <DialogHeader>
          <DialogTitle>{d ? `${DOC_LABEL[d.type]} ${d.number}` : 'Документ'}</DialogTitle>
          <DialogDescription className="sr-only">Документ складу</DialogDescription>
        </DialogHeader>
        {isError && <p className="m-0 text-sm text-destructive">Не вдалося завантажити документ</p>}
        {!d && !isError && <Skeleton className="h-32 w-full" />}
        {d && (
          <div className="flex flex-col gap-2.5 text-sm">
            <KeyValue label="Стан">
              <DocBadge state={d.state} />
            </KeyValue>
            <KeyValue label="Дата">{formatDateTime(d.at)}</KeyValue>
            <KeyValue label="Хто">{d.author}</KeyValue>
            {scope.multi && <KeyValue label="Філія">{scope.nameOf(d.branchId)}</KeyValue>}
            {d.lines.map((l, i) => (
              <KeyValue key={i} label={itemText(l) + (l.roll ? ` · ${l.roll}` : '')} strong>
                {signed(l.qty)} {UNIT[l.unit]}
              </KeyValue>
            ))}
            {d.reason && <KeyValue label="Причина">{d.reason}</KeyValue>}
            {d.comment && <KeyValue label="Коментар">{d.comment}</KeyValue>}
            {admin && d.amount !== null && <KeyValue label="Сума за собівартістю">{formatMoney(d.amount)}</KeyValue>}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Закрити
          </Button>
          {d?.state === 'posted' && d.type === 'writeoff' && (
            <Button variant="destructive" disabled={busy} aria-busy={busy || undefined} onClick={() => void cancel()}>
              <Ban />
              Скасувати проведення
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** «Рух позиції» for the roles without the nomenclature; the others go to its card */
export function MovementDialog({ item, onClose }: { item: Balance; onClose: () => void }) {
  const { data, isError } = useItemMovements(item.itemId)
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-[760px]">
        <DialogHeader>
          <DialogTitle>{item.name}</DialogTitle>
          <DialogDescription className="sr-only">Рух залишку</DialogDescription>
        </DialogHeader>
        <div className="max-h-[60vh] overflow-auto rounded-lg border">
          <table className="tbl num w-full border-collapse text-[13px]">
            <thead>
              <tr>
                {['Дата', 'Документ', 'Зміна', 'Залишок', 'Хто'].map((h) => (
                  <th key={h} className={`${th} text-left`}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {!data && (
                <tr>
                  <td colSpan={5} className={`${td} h-10`}>
                    {isError ? 'Не вдалося завантажити рух' : <Skeleton className="h-3 w-1/2" />}
                  </td>
                </tr>
              )}
              {data?.length === 0 && (
                <tr>
                  <td colSpan={5} className={`${td} h-10 text-muted-foreground`}>
                    Рухів залишку ще немає
                  </td>
                </tr>
              )}
              {data?.map((m) => (
                <tr key={m.id} className="h-10">
                  <td className={`${td} whitespace-nowrap`}>{formatDateTime(m.at)}</td>
                  <td className={td}>
                    {[m.doc, m.orderNo, m.rollNo, m.note].filter(Boolean).join(' · ')}
                  </td>
                  <td className={`${td} font-semibold whitespace-nowrap`}>
                    {signed(m.delta)} {UNIT[m.unit]}
                  </td>
                  <td className={td}>{m.rest === null ? <Dash /> : qtyText(m.rest)}</td>
                  <td className={`${td} whitespace-nowrap`}>{m.who}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Закрити
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
