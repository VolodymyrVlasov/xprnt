import { ArrowLeft, Banknote, Building, Clock4, Copy, Map as MapIcon, MapPin, MessageSquareText, PencilLine, Phone, Printer, Sparkles, Store, Trash2, Truck, UserRound } from 'lucide-react'
import { useState } from 'react'

import { Segmented } from '@/components/shared/Segmented'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useModuleOn } from '@/features/modules/api'
import { useShipmentDialog } from '@/features/shipments/api'
import { formatMoney } from '@/lib/format'
import { notImplemented } from '@/lib/notImplemented'
import { formatPhone } from '@/lib/phone'
import { cn } from '@/lib/utils'
import type { DeliveryType } from '@/types'

import { useBranches, useNpCities, useNpWarehouses } from './api'
import { MegaGrid3, MegaTop } from './MegaMenu'
import { NpNumber, NpTtnNew, NpTtnView } from './DeliveryNp'
import { Avatar, IcoTile, Line, SecHead, Stages } from './parts'
import type { ReqDelivery } from './types'

/** «Доставка» mega-menu: Самовивіз · Нова Пошта · Таксі (Order-Detail-Delivery*, editable for a new order). */
export function DeliveryMega({
  value,
  onChange,
  total,
  orderNumber,
  editable,
  branchId,
  productionBranchId,
  doc,
}: {
  value: ReqDelivery
  onChange: (d: ReqDelivery) => void
  total: number
  orderNumber: string | null
  editable: boolean
  /** the branch that hands the order over, and the one that makes it: they are chosen in «Філія» */
  branchId: string | null
  productionBranchId: string | null
  /** order document: ТТН, stage on the tracking strip; staff — the user works with ТТН */
  doc?: { ttn: string | null; manualTtn: boolean; stage: number; staff: boolean }
}) {
  const [manual, setManual] = useState(false)
  const npOn = useModuleOn()('np')
  const place = [value.city, value.warehouse].filter(Boolean).join(', ')
  // only the number: the module is off, or the ТТН was not made here
  const numberOnly = Boolean(doc && !npOn && (!doc.ttn || doc.manualTtn))
  const openShipment = useShipmentDialog((s) => s.open)
  const set = (p: Partial<ReqDelivery>) => onChange({ ...value, ...p })
  const payerText = value.type === 'taxi' ? (value.payer === 'sender' ? 'друкарня' : 'клієнт') : value.payer === 'sender' ? 'відправник' : 'отримувач'
  const cities = useNpCities()
  const warehouses = useNpWarehouses(value.city)
  const branches = useBranches()
  const branch = branches.data?.find((b) => b.id === branchId)
  const travels = Boolean(branchId && productionBranchId && branchId !== productionBranchId)

  const recipientView = (
    <div className="flex flex-col gap-1.5 text-[13px]">
      <SecHead icon={<UserRound />}>Отримувач</SecHead>
      <span className="flex items-center gap-2">
        <Avatar name={value.recipient || '?'} />
        {value.recipient || '—'}
      </span>
      {value.phone && (
        <Line icon={<Phone />} copy={value.phone}>
          <span className="num">{formatPhone(value.phone)}</span>
        </Line>
      )}
      {value.type === 'taxi' && <Line icon={<MessageSquareText />}>Коментар водію: {value.comment || '3 поверх, домофон 14'}</Line>}
      {value.type === 'pickup' && <Line icon={<Copy />}>Видача за кодом або за номером телефону</Line>}
    </div>
  )
  const recipient = !editable && doc ? recipientView : (
    <div className="flex flex-col gap-2 text-[13px]">
      <SecHead icon={<UserRound />}>Отримувач</SecHead>
      <Field label="Отримувач">
        <Input aria-label="Отримувач" value={value.recipient} disabled={!editable} onChange={(e) => set({ recipient: e.target.value })} placeholder="ПІБ отримувача" />
      </Field>
      <Field label="Телефон отримувача">
        <Input aria-label="Телефон отримувача" value={value.phone} disabled={!editable} onChange={(e) => set({ phone: e.target.value })} placeholder="+380 …" className="num" />
      </Field>
      {value.type !== 'pickup' && (
        <Field label={value.type === 'taxi' ? 'Оплата таксі' : 'Оплата доставки'}>
          <Select value={value.payer} disabled={!editable} onValueChange={(v) => set({ payer: v as ReqDelivery['payer'] })}>
            <SelectTrigger className="w-full" aria-label="Хто платить за доставку">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="recipient">{value.type === 'taxi' ? 'Клієнт' : 'Отримувач'}</SelectItem>
              <SelectItem value="sender">{value.type === 'taxi' ? 'Друкарня' : 'Відправник'}</SelectItem>
            </SelectContent>
          </Select>
        </Field>
      )}
      {value.type === 'np' && <Line icon={<Banknote />}>Оголошена вартість {formatMoney(total, 0)}</Line>}
      {value.type === 'taxi' && (
        <Field label="Коментар водію">
          <Input aria-label="Коментар водію" value={value.comment} disabled={!editable} onChange={(e) => set({ comment: e.target.value })} />
        </Field>
      )}
      {value.type === 'pickup' && <Line icon={<Copy />}>Видача за кодом або за номером телефону</Line>}
    </div>
  )

  return (
    <>
      <MegaTop
        left={
          <>
            <IcoTile tone="primary">
              <Truck />
            </IcoTile>
            <span className="text-base leading-6 font-semibold">Доставка</span>
            <Segmented<DeliveryType>
              ariaLabel="Спосіб доставки"
              value={value.type}
              onChange={(t) => editable && !doc?.ttn && onChange({ ...value, type: t })}
              options={[
                { value: 'pickup', label: (<><Store />Самовивіз</>) },
                { value: 'np', label: (<><Truck />Нова Пошта</>) },
                { value: 'taxi', label: (<><MapIcon />Таксі</>) },
              ]}
            />
          </>
        }
        right={
          doc && value.type === 'np' && doc.ttn ? (
            <>
              {doc.staff && doc.stage <= 1 && (npOn || doc.manualTtn) && (
                <Button variant="ghost" size="icon-sm" aria-label="Видалити ТТН" title="Видалити ТТН" onClick={() => openShipment({ type: 'delete', order: orderNumber! })}>
                  <Trash2 />
                </Button>
              )}
              {doc.staff && npOn && !doc.manualTtn && (
                <Button variant="ghost" size="sm" onClick={() => openShipment({ type: 'form', order: orderNumber! })}>
                  <PencilLine />
                  Редагувати ТТН
                </Button>
              )}
              {npOn && !doc.manualTtn && (
                <Button variant="outline" size="sm" disabled={!doc.staff} onClick={() => openShipment({ type: 'labels', orders: [orderNumber!] })}>
                  <Printer />
                  Друкувати маркування
                </Button>
              )}
            </>
          ) : doc && value.type === 'taxi' ? (
            <>
              <Button variant="ghost" size="sm" onClick={() => notImplemented('Редагувати виклик таксі')}>
                <PencilLine />
                Редагувати
              </Button>
              <Button variant="outline" size="sm" onClick={() => notImplemented('Виклик таксі')}>
                <Phone />
                Викликати таксі
              </Button>
            </>
          ) : value.type === 'pickup' ? (
            <Button variant="outline" size="sm" disabled={!orderNumber} onClick={() => notImplemented('Друк етикетки видачі')}>
              <Printer />
              Друкувати етикетку видачі
            </Button>
          ) : value.type === 'taxi' ? (
            <Button variant="outline" size="sm" onClick={() => notImplemented('Виклик таксі')}>
              <Phone />
              Викликати таксі
            </Button>
          ) : null
        }
      />
      <MegaGrid3 cols="grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)_minmax(0,1fr)] phone:grid-cols-1">
        {value.type === 'np' && numberOnly && !manual && <NpNumber key={doc!.ttn} order={orderNumber!} ttn={doc!.ttn} staff={doc!.staff} place={place} onRequisites={editable && !doc!.ttn ? () => setManual(true) : undefined} />}
        {value.type === 'np' && doc && doc.ttn && !numberOnly && (
          <NpTtnView order={orderNumber!} ttn={doc.ttn} stage={doc.stage} staff={doc.staff && !doc.manualTtn} place={place} />
        )}
        {value.type === 'np' && doc && !doc.ttn && !manual && !numberOnly && (
          <NpTtnNew order={orderNumber!} staff={doc.staff} onRequisites={editable ? () => setManual(true) : undefined} />
        )}
        {value.type === 'np' && (!doc || (!doc.ttn && manual)) && (
          <>
            <div className="flex flex-col gap-2">
              <span className="text-xs leading-4 text-muted-foreground">ТТН Нової Пошти</span>
              <span className="text-[19px] leading-7 font-semibold text-muted-foreground">ТТН ще не створено</span>
              <Stages steps={[{ label: 'Створено' }, { label: 'Відправлено' }, { label: 'У дорозі' }, { label: 'Прибуло' }, { label: 'Отримано' }]} />
              {doc ? (
                <Button variant="outline" size="sm" className="mt-2 self-start" disabled={!value.city || !value.warehouse} onClick={() => setManual(false)}>
                  <ArrowLeft />
                  До ТТН
                </Button>
              ) : (
              <div className="mt-2 flex flex-col gap-2 rounded-md border border-dashed p-3">
                <span className="flex items-center gap-2 text-[13px]">
                  <IcoTile tone="primary">
                    <Sparkles />
                  </IcoTile>
                  Текст для ТТН — вставте з чату, листа чи нотатки
                </span>
                <Button variant="secondary" size="sm" className="self-start" onClick={() => notImplemented('ШІ-розпізнавання даних для ТТН (після оформлення)')}>
                  <Sparkles />
                  Розпізнати
                </Button>
              </div>
              )}
            </div>
            <div className="flex flex-col gap-2 text-[13px]">
              <SecHead icon={<MapPin />}>Адреса</SecHead>
              <Field label="Місто">
                <Select value={value.city ?? undefined} disabled={!editable} onValueChange={(v) => set({ city: v, warehouse: null })}>
                  <SelectTrigger className={cn('w-full', !value.city && 'border-destructive')} aria-label="Місто">
                    <SelectValue placeholder="Виберіть місто" />
                  </SelectTrigger>
                  <SelectContent>
                    {(cities.data ?? []).map((c) => (
                      <SelectItem key={c.id} value={c.name}>
                        {c.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Відділення / поштомат">
                <Select value={value.warehouse ?? undefined} disabled={!editable || !value.city} onValueChange={(v) => set({ warehouse: v })}>
                  <SelectTrigger className={cn('w-full', value.city && !value.warehouse && 'border-destructive')} aria-label="Відділення">
                    <SelectValue placeholder={value.city ? 'Виберіть відділення' : 'Спершу місто'} />
                  </SelectTrigger>
                  <SelectContent>
                    {(warehouses.data ?? []).map((w) => (
                      <SelectItem key={w.id} value={w.name}>
                        {w.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Line icon={<Clock4 />}>Пн–Нд 8:00–21:00</Line>
            </div>
            {recipient}
          </>
        )}

        {value.type === 'pickup' && (
          <>
            <div className="flex flex-col gap-2">
              <span className="text-xs leading-4 text-muted-foreground">Самовивіз · код видачі</span>
              <span className={cn('mono text-[22px] leading-8', !orderNumber && 'text-muted-foreground')}>{orderNumber ? `${orderNumber} · 4417` : 'після оформлення'}</span>
              <Stages done={doc?.stage ?? 0} steps={[{ label: 'Готується' }, ...(travels ? [{ label: 'Їде у філію' }] : []), { label: 'Готово до видачі' }, { label: 'Видано' }]} />
            </div>
            <div className="flex flex-col gap-2 text-[13px]">
              <SecHead icon={<Building />}>Філія видачі</SecHead>
              {branch && <span className="font-medium">{branch.name}</span>}
              {branch && (
                <>
                  <Line icon={<MapPin />}>{branch.address}</Line>
                  <Line icon={<Clock4 />}>{branch.hours}</Line>
                  {branch.phone && (
                    <Line icon={<Phone />}>
                      <span className="num">{formatPhone(branch.phone)}</span>
                    </Line>
                  )}
                  {branch.shelf && <Line icon={<Store />}>{branch.shelf}</Line>}
                </>
              )}
            </div>
            {recipient}
          </>
        )}

        {value.type === 'taxi' && (
          <>
            <div className="flex flex-col gap-2">
              <span className="text-xs leading-4 text-muted-foreground">Таксі · Uklon / Bolt</span>
              <span className="flex items-baseline gap-2">
                <span className="num text-[28px] leading-[34px] font-bold">≈ 180 ₴</span>
                <span className="text-xs text-muted-foreground">орієнтовно · 25 хв</span>
              </span>
              <Stages done={doc?.stage ?? 0} steps={[{ label: 'Замовлено' }, { label: 'Забрано' }, { label: 'Доставлено' }]} />
            </div>
            <div className="flex flex-col gap-2 text-[13px]">
              <SecHead icon={<MapIcon />}>Маршрут</SecHead>
              <Line icon={<Store />}>Звідки: {branch?.address}</Line>
              {!editable && doc ? (
                <>
                  <Line icon={<MapIcon />}>Куди: {value.address ?? '—'}</Line>
                  <Line icon={<Clock4 />}>Бажаний час: {value.time ?? 'сьогодні до 18:00'}</Line>
                  <Line icon={<Banknote />}>Оплата таксі — {payerText}</Line>
                </>
              ) : (
              <>
              <Field label="Куди">
                <Input
                  value={value.address ?? ''}
                  disabled={!editable}
                  onChange={(e) => set({ address: e.target.value || null })}
                  placeholder="вул. Велика Васильківська, 72, оф. 14"
                  className={cn(!value.address && 'border-destructive')}
                />
              </Field>
              <Field label="Бажаний час">
                <Input value={value.time ?? ''} disabled={!editable} onChange={(e) => set({ time: e.target.value || null })} placeholder="сьогодні до 18:00" />
              </Field>
              </>
              )}
            </div>
            {recipient}
          </>
        )}
      </MegaGrid3>
    </>
  )
}
