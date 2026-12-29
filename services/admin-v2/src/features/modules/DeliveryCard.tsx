import { Check, RefreshCw, Unplug } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'

import { useNpCities, useNpWarehouses, useOrganizations } from '@/components/order/requisites/api'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { attempt } from '@/features/money/form'
import { Card, Chip, Note } from '@/features/money/parts'
import { useDraft } from '@/features/settings/useDraft'
import { useDeliverySettings, useDeliverySettingsWrites } from '@/features/shipments/api'
import { NumberField, SearchPick } from '@/features/shipments/fields'
import { fromPoint, KIND_LABEL, PAYER_LABEL, pointText } from '@/features/shipments/model'
import type { NpConnection, Payer, ShipmentDefaults } from '@/features/shipments/types'
import { formatPhone } from '@/lib/phone'

import { ModuleBar } from './ModuleBar'
import { cellButton, headRow } from './table'

/** «Нова Пошта» (Mod-Np): a key and a sender per company, defaults of a new ТТН */
export function DeliveryCard() {
  const orgs = useOrganizations().data
  const settings = useDeliverySettings().data
  const writes = useDeliverySettingsWrites()
  const [edit, setEdit] = useState<{ id: string; name: string } | null>(null)
  const draft = useDraft<ShipmentDefaults>(settings?.defaults)
  const d = draft.value
  const ok = d && d.description.trim() && d.length > 0 && d.width > 0 && d.height > 0 && d.weight > 0
  const up = (p: Partial<ShipmentDefaults>) => draft.up((x) => ({ ...x, ...p }))
  return (
    <>
      <ModuleBar name="Нова Пошта" dirty={draft.dirty} error={!ok} save={() => writes.save(d!)} reset={draft.reset} />
      {!settings || !orgs || !d ? (
        <Skeleton className="h-64 rounded-lg" />
      ) : (
        <>
          <Card title="Підключення" className="overflow-hidden">
            <table className="tbl num w-full table-fixed border-collapse text-sm">
              <thead>
                <tr className={headRow}>
                  <th>Компанія</th>
                  <th>Стан</th>
                  <th className="phone:hidden">Контактна особа</th>
                  <th>Звідки</th>
                </tr>
              </thead>
              <tbody>
                {orgs.map((o) => {
                  const c = settings.connections[o.id]
                  return (
                    <tr key={o.id} className="[&:last-child>td]:border-b-0 [&>td]:border-b [&>td]:px-3">
                      <td className="truncate pl-4! font-medium">{o.name}</td>
                      <td className="p-1!">
                        <button
                          type="button"
                          aria-label={`Нова Пошта, ${o.name}: ${c ? 'Підключено' : 'Не підключено'}`}
                          onClick={() => setEdit({ id: o.id, name: o.name })}
                          className={cellButton}
                        >
                          {c ? (
                            <>
                              <Chip className="bg-success-soft text-success">Підключено</Chip>
                              <span className="text-xs leading-4 text-muted-foreground">ключ …{c.keyEnd}</span>
                            </>
                          ) : (
                            <span className="text-[13px] text-muted-foreground">Не підключено</span>
                          )}
                        </button>
                      </td>
                      <td className="truncate phone:hidden">{c?.contact ?? '—'}</td>
                      <td className="truncate">
                        {c ? `${c.city}, ${fromPoint(c.point)}` : '—'}
                        {c?.locker && <span className="block text-xs leading-4 text-muted-foreground">{fromPoint(c.locker)}</span>}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </Card>
          <div className="grid flex-none grid-cols-2 phone:grid-cols-1 items-start gap-4">
            <Card title="Нові ТТН">
              <div className="flex flex-col gap-4 p-4">
                <Field label="Відправник">
                  <Select value={d.senderId} onValueChange={(senderId) => up({ senderId })}>
                    <SelectTrigger className="w-full" aria-label="Відправник">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {orgs.map((o) => (
                        <SelectItem key={o.id} value={o.id}>
                          {o.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field label="Доставку платить">
                  <Select value={d.payer} onValueChange={(v) => up({ payer: v as Payer })}>
                    <SelectTrigger className="w-full" aria-label="Доставку платить">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {(['recipient', 'sender'] as const).map((p) => (
                        <SelectItem key={p} value={p}>
                          {PAYER_LABEL[p]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field label="Опис вантажу">
                  <Input aria-label="Опис вантажу" aria-invalid={!d.description.trim() || undefined} value={d.description} onChange={(e) => up({ description: e.target.value })} />
                </Field>
              </div>
            </Card>
            <Card title="Типова упаковка">
              <div className="flex flex-col gap-4 p-4">
                <div className="grid grid-cols-2 gap-3">
                  <NumberField label="Довжина" unit="см" value={d.length} invalid={!d.length} onChange={(length) => up({ length })} />
                  <NumberField label="Ширина" unit="см" value={d.width} invalid={!d.width} onChange={(width) => up({ width })} />
                  <NumberField label="Висота" unit="см" value={d.height} invalid={!d.height} onChange={(height) => up({ height })} />
                  <NumberField label="Вага" unit="кг" value={d.weight} invalid={!d.weight} onChange={(weight) => up({ weight })} />
                </div>
              </div>
            </Card>
          </div>
        </>
      )}
      {edit && settings && <ConnectionDialog {...edit} saved={settings.connections[edit.id]} onClose={() => setEdit(null)} />}
    </>
  )
}

function ConnectionDialog({ id, name, saved, onClose }: { id: string; name: string; saved?: NpConnection; onClose: () => void }) {
  const writes = useDeliverySettingsWrites()
  const [key, setKey] = useState('')
  const [f, setF] = useState({ contact: saved?.contact ?? '', phone: formatPhone(saved?.phone ?? ''), city: saved?.city ?? '', point: saved?.point ?? '', locker: saved?.locker ?? '' })
  const [busy, setBusy] = useState(false)
  const [checked, setChecked] = useState<{ ok: boolean; text: string } | null>(null)
  const cities = useNpCities().data ?? []
  const points = useNpWarehouses(f.city || null)
  const names = (points.data ?? []).map((p) => p.name)
  const set = (p: Partial<typeof f>) => {
    setF((x) => ({ ...x, ...p }))
    setChecked(null)
  }
  const body = { ...f, key }
  const ready = (saved || key.trim()) && f.contact.trim() && f.phone.trim() && f.city && f.point
  const act = async <T,>(title: string, p: Promise<T>, done: (r: T) => void) => {
    setBusy(true)
    await attempt(title)(p, done)
    setBusy(false)
  }
  return (
    <Dialog open onOpenChange={(v) => !v && !busy && onClose()}>
      <DialogContent style={{ maxWidth: 520 }} aria-describedby="">
        <DialogHeader>
          <DialogTitle>Нова Пошта · {name}</DialogTitle>
        </DialogHeader>
        {/* the saved key never comes back: only its end is shown */}
        <Field label="Ключ API">
          <Input type="password" autoComplete="off" aria-label="Ключ API" placeholder={saved ? `••••••••••••${saved.keyEnd}` : undefined} value={key} onChange={(e) => (setKey(e.target.value), setChecked(null))} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Контактна особа">
            <Input aria-label="Контактна особа" value={f.contact} onChange={(e) => set({ contact: e.target.value })} />
          </Field>
          <Field label="Телефон">
            <Input className="num" aria-label="Телефон" value={f.phone} onChange={(e) => set({ phone: e.target.value })} />
          </Field>
        </div>
        <SearchPick label="Місто" value={f.city} options={cities.map((c) => c.name)} onPick={(city) => city !== f.city && set({ city, point: '', locker: '' })} />
        <div className="grid grid-cols-2 gap-3">
          <SearchPick label={KIND_LABEL.branch} value={f.point} text={pointText} options={names.filter((p) => p.startsWith(KIND_LABEL.branch))} loading={points.isFetching} disabled={!f.city} onPick={(point) => set({ point })} />
          <SearchPick label={KIND_LABEL.locker} value={f.locker} text={pointText} options={names.filter((p) => p.startsWith(KIND_LABEL.locker))} loading={points.isFetching} disabled={!f.city} onPick={(locker) => set({ locker })} />
        </div>
        {checked && <Note tone={checked.ok ? 'ok' : 'bad'}>{checked.text}</Note>}
        <DialogFooter>
          {saved ? (
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() =>
                void act('Не відключено', writes.disconnect(id), () => {
                  toast.success('Нову Пошту відключено')
                  onClose()
                })
              }
            >
              <Unplug />
              Відключити
            </Button>
          ) : (
            <Button variant="ghost" disabled={busy} onClick={onClose}>
              Скасувати
            </Button>
          )}
          <Button variant="outline" disabled={busy || !ready} onClick={() => void act('Не перевірено', writes.check(id, body), setChecked)}>
            <RefreshCw />
            Перевірити
          </Button>
          <Button
            disabled={busy || !ready}
            onClick={() =>
              void act('Не підключено', writes.connect(id, body), () => {
                toast.success(saved ? 'Збережено' : 'Нову Пошту підключено')
                onClose()
              })
            }
          >
            <Check />
            {saved ? 'Зберегти' : 'Підключити'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
