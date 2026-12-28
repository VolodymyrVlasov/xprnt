import { useQuery, useQueryClient } from '@tanstack/react-query'
import { format } from 'date-fns'
import { Check, Lock, LoaderCircle, RotateCcw, Search, Trash2, TriangleAlert } from 'lucide-react'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'

import { ForbiddenPage } from '@/components/shared/ForbiddenPage'
import { Segmented } from '@/components/shared/Segmented'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useCurrentUser } from '@/features/auth/authStore'
import { useSelection } from '@/features/orders/useSelection'
import { api, ApiError } from '@/lib/api'
import { formatInt } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { PurgeLogEntry, PurgeRow, PurgeType, TrashItem } from '@/types/purge'

const TYPES: Array<{ value: PurgeType; label: string }> = [
  { value: 'orders', label: 'Замовлення' },
  { value: 'products', label: 'Вироби' },
  { value: 'nomenclature', label: 'Номенклатура' },
  { value: 'clients', label: 'Клієнти' },
  { value: 'employees', label: 'Працівники' },
  { value: 'documents', label: 'Документи' },
]
const REASONS = ['Дубль іншого обʼєкта', 'Тестовий запис', 'Помилка створення', 'Інше']
const ACTION: Record<PurgeLogEntry['action'], string> = { trash: 'У кошик', restore: 'Відновлено', destroy: 'Видалено назавжди' }

/** System → «Видалення обʼєктів» (/admin/purge, Admin-Purge, Admin-Purge-Confirm) — admin only. */
export function PurgePage() {
  const role = useCurrentUser().role.role
  if (role !== 'admin') return <ForbiddenPage />
  return <Purge />
}

function Purge() {
  const qc = useQueryClient()
  const [view, setView] = useState<'objects' | 'trash' | 'log'>('objects')
  const [type, setType] = useState<PurgeType>('orders')
  const [q, setQ] = useState('')
  const objects = useQuery({ queryKey: ['purge', 'objects', type, q], queryFn: () => api.get<{ total: number; items: PurgeRow[] }>('/admin/purge/objects', { type, q: q || undefined }) })
  const trash = useQuery({ queryKey: ['purge', 'trash'], queryFn: () => api.get<TrashItem[]>('/admin/purge/trash') })
  const log = useQuery({ queryKey: ['purge', 'log'], queryFn: () => api.get<PurgeLogEntry[]>('/admin/purge/log'), enabled: view === 'log' })
  const items = useMemo(() => objects.data?.items ?? [], [objects.data])
  const ids = useMemo(() => items.map((r) => r.id), [items])
  const sel = useSelection(ids, type)
  const selected = items.filter((r) => sel.selected.includes(r.id))
  const canDelete = selected.length > 0 && selected.every((r) => !r.blocked)
  const [confirm, setConfirm] = useState(false)
  const [destroy, setDestroy] = useState<TrashItem | null>(null)
  const refresh = () => qc.invalidateQueries({ queryKey: ['purge'] })

  return (
    <>
      <div className="flex flex-none flex-wrap items-center gap-3">
        <Segmented
          ariaLabel="Розділ"
          value={view}
          onChange={setView}
          options={[
            { value: 'objects', label: 'Обʼєкти' },
            { value: 'trash', label: `Кошик ${trash.data?.length ?? ''}` },
            { value: 'log', label: 'Журнал видалень' },
          ]}
        />
        {view === 'objects' && <Segmented ariaLabel="Тип обʼєктів" value={type} onChange={(t) => (setType(t), sel.clear())} options={TYPES} />}
      </div>

      {view === 'objects' && (
        <>
          <div className="flex flex-none items-center gap-3 phone:gap-2">
            <label className="flex h-10 w-[300px] phone:w-auto phone:min-w-0 phone:flex-1 items-center gap-2 rounded-md border border-input-soft px-3">
              <Search className="size-4 text-muted-foreground" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Номер або назва" aria-label="Пошук обʼєктів" className="min-w-0 flex-1 border-none bg-transparent text-sm outline-none" />
            </label>
            <Button variant="outline" className="ml-auto border-destructive/50 text-destructive hover:bg-destructive-soft" disabled={!canDelete} onClick={() => setConfirm(true)} title={canDelete ? undefined : 'Виберіть обʼєкти, які можна видалити'}>
              <Trash2 />
              Видалити…
            </Button>
          </div>
          <div className="flex flex-none gap-2 rounded-lg bg-warning-soft px-4 py-3 text-[13px] text-warning">
            <TriangleAlert className="mt-0.5 size-4 flex-none" />
            Видалені обʼєкти 30 днів зберігаються в кошику, потім видаляються назавжди. Документи з грошовими й фіскальними операціями видалити не можна — лише архівувати.
          </div>
          <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border bg-card">
            <div className="min-h-0 flex-1 overflow-auto">
              <table className="tbl mob-list num w-full table-fixed border-collapse text-sm" aria-multiselectable="true">
                <colgroup>
                  <col />
                  <col style={{ width: 170 }} />
                  <col style={{ width: 130 }} />
                  <col style={{ width: 270 }} />
                  <col style={{ width: 320 }} />
                </colgroup>
                <thead>
                  <tr className="[&>th]:sticky [&>th]:top-0 [&>th]:h-10 [&>th]:border-b [&>th]:bg-muted [&>th]:px-3 [&>th]:text-left [&>th]:text-[13px] [&>th]:font-medium [&>th]:text-muted-foreground">
                    <th>Обʼєкт</th>
                    <th>Створено</th>
                    <th>Стан</th>
                    <th>Звʼязки</th>
                    <th>Видалення</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((r) => {
                    const on = sel.selected.includes(r.id)
                    return (
                      <tr
                        key={r.id}
                        aria-selected={on}
                        onClick={(e) => sel.click(r.id, e)}
                        className={cn('cursor-default select-none [&>td]:h-14 [&>td]:border-b [&>td]:px-3', on ? '[&>td]:bg-accent [&>td:first-child]:shadow-[inset_3px_0_0_var(--primary)]' : 'hover:[&>td]:bg-accent/60')}
                      >
                        <td className="m-l1 min-w-0">
                          <span className="mono block truncate">{r.number}</span>
                          <span className="block truncate text-xs text-muted-foreground">{r.title}</span>
                        </td>
                        <td className="m-l2 m-one">{format(new Date(r.created_at), 'dd.MM.yyyy HH:mm')}</td>
                        <td className="m-r1">{r.status ? <StatusBadge status={r.status} /> : '—'}</td>
                        <td className="truncate text-muted-foreground">{r.links}</td>
                        <td className="m-w3">
                          {r.blocked ? (
                            <span className="flex items-center gap-1.5 text-destructive">
                              <Lock className="size-4 flex-none" />
                              <span className="truncate">{r.blocked}</span>
                            </span>
                          ) : (
                            <span className="flex items-center gap-1.5 text-success">
                              <Check className="size-4" />
                              Можна видалити
                            </span>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                  {objects.data && items.length === 0 && (
                    <tr>
                      <td colSpan={5} className="px-3 py-10 text-center text-muted-foreground">
                        Обʼєктів не знайдено
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <footer className="num flex h-12 flex-none items-center border-t px-4 text-[13px] text-muted-foreground">
              {formatInt(items.length)} з {formatInt(objects.data?.total ?? 0)}
              {selected.length > 0 && ` · вибрано ${selected.length}`}
            </footer>
          </section>
        </>
      )}

      {view === 'trash' && (
        <section className="min-h-0 flex-1 overflow-auto rounded-lg border bg-card">
          <table className="tbl mob-list num w-full border-collapse text-sm">
            <thead>
              <tr className="[&>th]:sticky [&>th]:top-0 [&>th]:h-10 [&>th]:border-b [&>th]:bg-muted [&>th]:px-3 [&>th]:text-left [&>th]:text-[13px] [&>th]:font-medium [&>th]:text-muted-foreground">
                <th>Обʼєкт</th>
                <th>Видалено</th>
                <th>Причина</th>
                <th>Остаточно</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {(trash.data ?? []).map((t) => (
                <tr key={t.id} className="[&>td]:h-14 [&>td]:border-b [&>td]:px-3">
                  <td className="m-w1">
                    <span className="mono block">{t.number}</span>
                    <span className="text-xs text-muted-foreground">{t.title}</span>
                  </td>
                  <td className="m-w2 m-one">
                    {format(new Date(t.deleted_at), 'dd.MM.yyyy HH:mm')} · {t.by}
                  </td>
                  <td className="m-w3">{t.reason}</td>
                  <td>{t.purge_at ? format(new Date(t.purge_at), 'dd.MM.yyyy') : '—'}</td>
                  <td className="m-w4 text-right whitespace-nowrap">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={async () => {
                        await api.post('/admin/purge/restore', { ids: [t.id] })
                        toast.success(`${t.number} відновлено`)
                        await refresh()
                      }}
                    >
                      <RotateCcw />
                      Відновити
                    </Button>
                    <Button variant="ghost" size="sm" className="text-destructive" onClick={() => setDestroy(t)}>
                      <Trash2 />
                      Видалити назавжди
                    </Button>
                  </td>
                </tr>
              ))}
              {trash.data?.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-3 py-10 text-center text-muted-foreground">
                    Кошик порожній
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </section>
      )}

      {view === 'log' && (
        <section className="min-h-0 flex-1 overflow-auto rounded-lg border bg-card">
          <table className="tbl mob-list num w-full border-collapse text-sm">
            <thead>
              <tr className="[&>th]:sticky [&>th]:top-0 [&>th]:h-10 [&>th]:border-b [&>th]:bg-muted [&>th]:px-3 [&>th]:text-left [&>th]:text-[13px] [&>th]:font-medium [&>th]:text-muted-foreground">
                <th>Коли</th>
                <th>Хто</th>
                <th>Дія</th>
                <th>Обʼєкт</th>
                <th>Причина</th>
              </tr>
            </thead>
            <tbody>
              {(log.data ?? []).map((e, i) => (
                <tr key={i} className="[&>td]:h-11 [&>td]:border-b [&>td]:px-3">
                  <td className="m-r2 m-one">{format(new Date(e.at), 'dd.MM.yyyy HH:mm')}</td>
                  <td className="m-l2 m-one">{e.by}</td>
                  <td className="m-r1">{ACTION[e.action]}</td>
                  <td className="m-l1 mono">{e.number}</td>
                  <td>{e.reason || '—'}</td>
                </tr>
              ))}
              {log.data?.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-3 py-10 text-center text-muted-foreground">
                    Записів ще немає — аудит не видаляється
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </section>
      )}

      {confirm && (
        <ConfirmDelete
          type={type}
          rows={selected}
          onClose={() => setConfirm(false)}
          onDone={async () => {
            setConfirm(false)
            sel.clear()
            await refresh()
          }}
        />
      )}
      {destroy && (
        <Dialog open onOpenChange={(v) => !v && setDestroy(null)}>
          <DialogContent className="sm:max-w-[440px]">
            <DialogHeader>
              <DialogTitle>Видалити {destroy.number} назавжди?</DialogTitle>
              <DialogDescription>Обʼєкт зникне без можливості відновлення. Запис у журналі видалень лишиться.</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="ghost" onClick={() => setDestroy(null)}>
                Скасувати
              </Button>
              <Button
                variant="destructive"
                onClick={async () => {
                  await api.post('/admin/purge/destroy', { ids: [destroy.id] })
                  toast.success(`${destroy.number} видалено назавжди`)
                  setDestroy(null)
                  await refresh()
                }}
              >
                Видалити назавжди
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </>
  )
}

/** Admin-Purge-Confirm: what goes along, reason, confirmation by typing the number (several — «ВИДАЛИТИ»). */
function ConfirmDelete({ type, rows, onClose, onDone }: { type: PurgeType; rows: PurgeRow[]; onClose: () => void; onDone: () => Promise<void> }) {
  const [reason, setReason] = useState('')
  const [other, setOther] = useState('')
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const word = rows.length === 1 ? rows[0].number : 'ВИДАЛИТИ'
  const ok = reason && (reason !== 'Інше' || other.trim()) && typed.trim() === word
  const kind = TYPES.find((t) => t.value === type)!.label.toLowerCase()
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-[520px]">
        <DialogHeader>
          <DialogTitle>{rows.length === 1 ? `Видалити ${type === 'orders' ? 'замовлення' : ''} ${rows[0].number}?` : `Видалити ${rows.length} обʼєкти (${kind})?`}</DialogTitle>
          <DialogDescription>Обʼєкти буде переміщено в кошик на 30 днів, потім видалено назавжди. Разом із ними видаляються:</DialogDescription>
        </DialogHeader>
        <ul className="m-0 flex list-disc flex-col gap-1 pl-5 text-[13px]">
          {[...new Set(rows.flatMap((r) => r.removes))].map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
        <div className="flex gap-2 rounded-md bg-info-soft px-3 py-2.5 text-[13px] text-info">
          <Check className="mt-0.5 size-4 flex-none" />
          Грошових, фіскальних документів і ТТН немає — видалення дозволене.
        </div>
        <Field label="Причина">
          <Select value={reason} onValueChange={setReason}>
            <SelectTrigger className="w-full" aria-label="Причина видалення">
              <SelectValue placeholder="Виберіть причину" />
            </SelectTrigger>
            <SelectContent>
              {REASONS.map((r) => (
                <SelectItem key={r} value={r}>
                  {r}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        {reason === 'Інше' && (
          <Field label="Опишіть причину">
            <Input value={other} onChange={(e) => setOther(e.target.value)} aria-label="Опис причини" />
          </Field>
        )}
        <Field label={`Введіть ${word}, щоб підтвердити`}>
          <Input className="mono" value={typed} onChange={(e) => setTyped(e.target.value)} aria-label="Підтвердження" />
        </Field>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Скасувати
          </Button>
          <Button
            variant="destructive"
            disabled={!ok || busy}
            onClick={async () => {
              setBusy(true)
              try {
                await api.post('/admin/purge/delete', { type, ids: rows.map((r) => r.id), reason: reason === 'Інше' ? other.trim() : reason })
                toast.success(rows.length === 1 ? `${rows[0].number} переміщено в кошик` : `${rows.length} обʼєкти переміщено в кошик`, { description: '30 днів можна відновити' })
                await onDone()
              } catch (e) {
                toast.error('Не вдалося видалити', { description: e instanceof ApiError ? e.detail : undefined })
              } finally {
                setBusy(false)
              }
            }}
          >
            {busy ? <LoaderCircle className="animate-spin" /> : <Trash2 />}
            Перемістити в кошик
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
