import { zodResolver } from '@hookform/resolvers/zod'
import { Building2, LoaderCircle, Mail, MessageCircle, Phone, Send, UserRound } from 'lucide-react'
import { useState } from 'react'
import { Controller, useForm, useWatch } from 'react-hook-form'
import { z } from 'zod'

import { Segmented } from '@/components/shared/Segmented'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { ApiError } from '@/lib/api'
import { cn } from '@/lib/utils'
import type { ClientCompany } from '@/types'

import { createCompany } from './api'
import { edrpouValid } from './helpers'

const phoneRe = /^\+380\d{9}$/
const digits = (s: string) => '+' + s.replace(/\D/g, '')

const schema = z
  .object({
    kind: z.enum(['company', 'person']),
    name: z.string(),
    edrpou: z.string(),
    contactName: z.string().trim().min(2, 'Вкажіть імʼя'),
    phone: z.string().refine((v) => phoneRe.test(digits(v)), 'Формат +380 XX XXX XX XX'),
    email: z.union([z.literal(''), z.string().email('Невірний email')]),
    channel: z.enum(['Viber', 'Telegram', 'E-mail', 'Телефон']),
    contract: z.boolean(),
    contractNo: z.string(),
    terms: z.enum(['month', 'sum']),
    limit: z.string(),
  })
  .superRefine((v, ctx) => {
    if (v.kind === 'company') {
      if (v.name.trim().length < 2) ctx.addIssue({ code: 'custom', path: ['name'], message: 'Вкажіть назву компанії' })
      if (!edrpouValid(v.edrpou)) ctx.addIssue({ code: 'custom', path: ['edrpou'], message: '8 цифр, контрольна сума не сходиться' })
    }
    if (v.contract && !v.contractNo.trim()) ctx.addIssue({ code: 'custom', path: ['contractNo'], message: 'Номер і дата договору' })
  })

type Values = z.infer<typeof schema>

const Err = ({ msg }: { msg?: string }) => (msg ? <span className="text-[13px] leading-[18px] text-destructive">{msg}</span> : null)

/** Order-New-Client: quick client creation from the order form → POST /companies → selected. */
export function NewClientDialog({
  open,
  onOpenChange,
  onCreated,
  onPickExisting,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  onCreated: (c: ClientCompany) => void
  onPickExisting: (id: string) => void
}) {
  const [duplicate, setDuplicate] = useState<string | null>(null)
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { kind: 'company', name: '', edrpou: '', contactName: '', phone: '+380', email: '', channel: 'Telegram', contract: false, contractNo: '', terms: 'month', limit: '50000' },
  })
  const { register, control, handleSubmit, formState } = form
  const kind = useWatch({ control, name: 'kind' })
  const contract = useWatch({ control, name: 'contract' })
  const busy = formState.isSubmitting

  const submit = handleSubmit(async (v) => {
    setDuplicate(null)
    try {
      const c = await createCompany({
        kind: v.kind,
        name: v.name.trim(),
        edrpou: v.kind === 'company' ? v.edrpou : undefined,
        contact: { name: v.contactName.trim(), phone: digits(v.phone), email: v.email || undefined, channel: v.channel },
        contract: v.contract ? { number: v.contractNo, terms: v.terms === 'month' ? 'оплата за місяць' : `за набіганням суми ${v.limit} ₴`, limit: Number(v.limit) || 0 } : null,
      })
      form.reset()
      onCreated(c)
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) setDuplicate((e.data as { existing_id: string }).existing_id)
      else form.setError('root', { message: e instanceof ApiError ? e.detail : 'Не вдалося створити клієнта' })
    }
  })

  return (
    <Dialog open={open} onOpenChange={(v) => !busy && onOpenChange(v)}>
      <DialogContent className="w-[560px] gap-4 sm:max-w-[560px]" aria-busy={busy}>
        <DialogTitle className="text-xl leading-7 tracking-[-0.01em]">Новий клієнт</DialogTitle>
        <DialogDescription className="sr-only">Швидке створення клієнта з форми замовлення</DialogDescription>
        <form id="new-client" onSubmit={submit} className="flex flex-col gap-4">
          <Controller
            control={control}
            name="kind"
            render={({ field }) => (
              <Segmented
                ariaLabel="Тип клієнта"
                value={field.value}
                onChange={field.onChange}
                className="self-start"
                options={[
                  { value: 'company', label: (<><Building2 />Компанія</>) },
                  { value: 'person', label: (<><UserRound />Приватна особа</>) },
                ]}
              />
            )}
          />
          {kind === 'company' && (
            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1.5">
                <span className="text-[13px] font-medium">Назва компанії</span>
                <Input {...register('name')} aria-invalid={Boolean(formState.errors.name) || undefined} placeholder="ТОВ «Друкарня Ідей»" />
                <Err msg={formState.errors.name?.message} />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="text-[13px] font-medium">ЄДРПОУ</span>
                <Input {...register('edrpou')} inputMode="numeric" maxLength={8} className="font-mono" aria-invalid={Boolean(formState.errors.edrpou) || undefined} placeholder="8 цифр" />
                {formState.errors.edrpou ? <Err msg={formState.errors.edrpou.message} /> : <span className="text-[13px] text-muted-foreground">Перевіряємо контрольну суму й дублі</span>}
              </label>
            </div>
          )}
          <span className="anno">Контактна особа</span>
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1.5">
              <span className="text-[13px] font-medium">Імʼя</span>
              <Input {...register('contactName')} aria-invalid={Boolean(formState.errors.contactName) || undefined} />
              <Err msg={formState.errors.contactName?.message} />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-[13px] font-medium">Телефон</span>
              <Input {...register('phone')} inputMode="tel" className="num" aria-invalid={Boolean(formState.errors.phone) || undefined} />
              <Err msg={formState.errors.phone?.message} />
            </label>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1.5">
              <span className="text-[13px] font-medium">Email</span>
              <Input {...register('email')} type="email" aria-invalid={Boolean(formState.errors.email) || undefined} />
              <Err msg={formState.errors.email?.message} />
            </label>
            <div className="flex flex-col gap-1.5">
              <span className="text-[13px] font-medium">Канал звʼязку</span>
              <Controller
                control={control}
                name="channel"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger className="w-full" aria-label="Канал звʼязку">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Viber"><MessageCircle />Viber</SelectItem>
                      <SelectItem value="Telegram"><Send />Telegram</SelectItem>
                      <SelectItem value="E-mail"><Mail />E-mail</SelectItem>
                      <SelectItem value="Телефон"><Phone />Телефон</SelectItem>
                    </SelectContent>
                  </Select>
                )}
              />
            </div>
          </div>
          <div className="flex items-center justify-between gap-4">
            <div className="flex flex-col">
              <span>Працює за договором</span>
              <span className="text-[13px] leading-[18px] text-muted-foreground">Оплата за період або за набіганням суми — запуск у роботу без оплати</span>
            </div>
            <Controller control={control} name="contract" render={({ field }) => <Switch checked={field.value} onCheckedChange={field.onChange} aria-label="Працює за договором" />} />
          </div>
          {contract && (
            <div className="grid grid-cols-3 gap-3">
              <label className="flex flex-col gap-1.5">
                <span className="text-[13px] font-medium">Договір</span>
                <Input {...register('contractNo')} placeholder="№ 21/2026 від 25.11.2026" aria-invalid={Boolean(formState.errors.contractNo) || undefined} />
                <Err msg={formState.errors.contractNo?.message} />
              </label>
              <div className="flex flex-col gap-1.5">
                <span className="text-[13px] font-medium">Умови оплати</span>
                <Controller
                  control={control}
                  name="terms"
                  render={({ field }) => (
                    <Select value={field.value} onValueChange={field.onChange}>
                      <SelectTrigger className="w-full" aria-label="Умови оплати">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="month">За місяць</SelectItem>
                        <SelectItem value="sum">За набіганням суми</SelectItem>
                      </SelectContent>
                    </Select>
                  )}
                />
              </div>
              <label className="flex flex-col gap-1.5">
                <span className="text-[13px] font-medium">Ліміт боргу, ₴</span>
                <Input {...register('limit')} inputMode="numeric" className="num" />
              </label>
            </div>
          )}
          {duplicate && (
            <div className="flex items-center justify-between gap-3 rounded-lg bg-warning-soft px-4 py-3 text-warning">
              <span>Такий клієнт уже є (ЄДРПОУ збігається).</span>
              <Button type="button" size="sm" variant="outline" onClick={() => onPickExisting(duplicate)}>
                Вибрати
              </Button>
            </div>
          )}
          <Err msg={formState.errors.root?.message} />
        </form>
        <DialogFooter>
          <Button variant="ghost" disabled={busy} onClick={() => onOpenChange(false)}>
            Скасувати
          </Button>
          <Button type="submit" form="new-client" disabled={busy} className={cn(busy && 'cursor-wait')}>
            {busy && <LoaderCircle className="animate-spin" />}
            {busy ? 'Створюємо…' : 'Створити клієнта'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
