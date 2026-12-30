import { addYears, endOfYear } from 'date-fns'
import { Check, ExternalLink, FilePlus2, Send } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'

import { DateInput } from '@/components/shared/DateInput'
import { FormDialog } from '@/components/shared/FormDialog'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { useModuleOn } from '@/features/modules/api'
import { attempt } from '@/features/money/form'
import { Pick } from '@/features/settings/Pick'
import { now } from '@/lib/clock'
import { REAL_ORDERS } from '@/lib/env'
import { formatDate, formatMoney } from '@/lib/format'

import { uploadFile, useContractBuyers, useContractSettings, useContractTemplates, useContractWrites } from './api'
import { CHANNEL_LABEL, dayOf, DEFAULT_PAY, docName, END_REASON, termsError } from './model'
import { BuyerSelect, DropScan, SellerPick, SwitchRow, TermsFields, Warning } from './parts'
import type { AddendumView, ContractBuyer, ContractSettings, ContractView, EndReason, SendChannel, Terms } from './types'

/** «Новий договір» (Contr-New); `buyerId` — from the card of a client */
export function NewContractDialog({ buyerId, onClose }: { buyerId?: string; onClose: () => void }) {
  const settings = useContractSettings().data
  const preset = useContractBuyers({ id: buyerId }, Boolean(buyerId)).data
  if (!settings || (buyerId && !preset)) return null
  return <NewContract settings={settings} preset={buyerId ? (preset?.[0] ?? null) : null} onClose={onClose} />
}
function NewContract({ settings, preset, onClose }: { settings: ContractSettings; preset: ContractBuyer | null; onClose: () => void }) {
  const go = useNavigate()
  const writes = useContractWrites()
  const templates = (useContractTemplates().data ?? []).filter((t) => t.kind === 'contract')
  const [buyer, setBuyer] = useState(preset)
  const [seller, setSeller] = useState<string | null>(null)
  const [template, setTemplate] = useState<string | null>(null)
  const [terms, setTerms] = useState<Terms>({ pay: { ...DEFAULT_PAY, ...settings.defaults.pay }, limit: settings.defaults.limit, until: dayOf(endOfYear(addYears(now(), 1))) })
  const [prolong, setProlong] = useState(settings.defaults.prolong)
  const sellerId = seller ?? buyer?.sellerId ?? ''
  const templateId = template ?? templates[0]?.id ?? ''
  const error = termsError(terms, dayOf(now()))
  const old = buyer?.contract
  return (
    <FormDialog
      title="Новий договір"
      width={520}
      onClose={onClose}
      action={{
        label: 'Створити',
        icon: <FilePlus2 />,
        disabled: !buyer || Boolean(old) || !sellerId || !templateId || Boolean(error),
        run: () =>
          attempt('Договір не створено')(writes.create({ buyerId: buyer!.id, sellerId, templateId, terms, prolong }), (c) => {
            onClose()
            void go(`/clients/contracts/${c.id}`)
          }),
      }}
    >
      <BuyerSelect text={buyer?.name ?? ''} onPick={setBuyer} />
      {old && (
        <Warning
          action={
            <Button variant="outline" size="sm" onClick={() => (onClose(), void go(`/clients/contracts/${old.id}`))}>
              <ExternalLink />
              Відкрити
            </Button>
          }
        >
          У покупця вже є договір № {old.number}
        </Warning>
      )}
      <SellerPick value={sellerId} onChange={setSeller} />
      <Pick label="Шаблон" value={templateId} options={templates.map((t) => ({ value: t.id, label: t.name }))} onPick={setTemplate} />
      <TermsFields value={terms} onChange={setTerms} />
      <SwitchRow label="Продовжується щороку" checked={prolong} onChange={setProlong} />
      {error && <ErrorLine text={error} />}
    </FormDialog>
  )
}
const ErrorLine = ({ text }: { text: string }) => (
  <p role="alert" className="m-0 text-[13px] text-destructive">
    {text}
  </p>
)

/** «Надіслати на підпис» (Contr-Send); on paper it opens the print window */
export function SendDialog({ c, a, onPrint, onClose }: { c: ContractView; a?: AddendumView; onPrint: () => void; onClose: () => void }) {
  const writes = useContractWrites()
  // order-service does not send documents to Вчасно.ЕДО yet
  const edo = useModuleOn()('edo') && !REAL_ORDERS
  const [channel, setChannel] = useState<SendChannel>(c.buyerEmail ? 'email' : 'paper')
  const [email, setEmail] = useState(c.buyerEmail ?? '')
  return (
    <FormDialog
      title="Надіслати на підпис"
      width={520}
      onClose={onClose}
      action={{
        label: channel === 'paper' ? 'Друкувати' : 'Надіслати',
        icon: <Send />,
        disabled: channel === 'email' && !/^\S+@\S+\.\S+$/.test(email.trim()),
        run: () =>
          attempt('Не надіслано')(writes.send(c.id, { addendumId: a?.id, channel, email: email.trim() }), () => {
            if (channel === 'paper') onPrint()
            toast.success(`${docName(c, a)}: ${channel === 'paper' ? 'друкуємо 2 примірники' : 'надіслано'}`)
            onClose()
          }),
      }}
    >
      <RadioGroup aria-label="Спосіб" value={channel} onValueChange={(v) => setChannel(v as SendChannel)} className="gap-0 rounded-md border [&>*]:border-b [&>*:last-child]:border-b-0">
        {(['edo', 'email', 'paper'] as const).filter((v) => v !== 'edo' || edo).map((v) => (
          <label key={v} className="flex min-h-11 cursor-pointer items-center gap-2.5 px-3 text-sm">
            <RadioGroupItem value={v} />
            <span className="flex-1">{CHANNEL_LABEL[v]}</span>
            <span className="text-[13px] text-muted-foreground">{v === 'paper' && '2 примірники'}</span>
          </label>
        ))}
      </RadioGroup>
      {channel === 'email' && (
        <Field label="E-mail покупця">
          <Input type="email" aria-label="E-mail покупця" value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
      )}
    </FormDialog>
  )
}

/** «Підписано» (Contr-Sign) */
export function SignDialog({ c, a, onClose }: { c: ContractView; a?: AddendumView; onClose: () => void }) {
  const writes = useContractWrites()
  const today = dayOf(now())
  const [date, setDate] = useState<string | null>(today)
  const [file, setFile] = useState<File | null>(null)
  const from = (a ?? c).date
  const wrong = !date || date > today || date < from
  return (
    <FormDialog
      title={`${docName(c, a)} підписано`}
      width={440}
      onClose={onClose}
      action={{
        label: 'Готово',
        icon: <Check />,
        disabled: wrong,
        run: () => attempt('Не збережено')((async () => writes.sign(c.id, { addendumId: a?.id, date: date!, file: file && (await uploadFile(file)) }))(), () => (toast.success(`${docName(c, a)}: підписано`), onClose())),
      }}
    >
      <Field label="Дата підписання" error={date && wrong ? (date > today ? 'Дата ще не настала' : `Не раніше ${formatDate(from)}`) : undefined}>
        <DateInput className="h-10" ariaLabel="Дата підписання" value={date} onChange={setDate} invalid={wrong} />
      </Field>
      <DropScan file={file} onFile={setFile} />
    </FormDialog>
  )
}

/** «Змінити умови»: a draft of an addendum (Contr-Amend) */
export function AmendDialog({ c, onCreated, onClose }: { c: ContractView; onCreated: (c: ContractView) => void; onClose: () => void }) {
  const writes = useContractWrites()
  const [terms, setTerms] = useState<Terms>(c.terms)
  const [from, setFrom] = useState<string | null>(dayOf(now()))
  const early = !from || from < dayOf(now())
  const error = termsError(terms, from ?? '')
  const same = JSON.stringify(terms) === JSON.stringify(c.terms)
  const number = Math.max(0, ...c.addenda.map((a) => a.number)) + 1
  return (
    <FormDialog
      title={`Додаткова угода № ${number}`}
      width={520}
      onClose={onClose}
      action={{ label: 'Створити угоду', icon: <FilePlus2 />, disabled: early || same || Boolean(error), run: () => attempt('Угоду не створено')(writes.addAddendum(c.id, { from: from!, terms }), (v) => (onCreated(v), onClose())) }}
    >
      <TermsFields value={terms} onChange={setTerms} untilLabel="Договір діє до" />
      <Field label="Умови діють з" error={from && early ? 'Від сьогодні або пізніше' : undefined}>
        <DateInput className="h-10" ariaLabel="Умови діють з" value={from} onChange={setFrom} invalid={early} />
      </Field>
      {error && <ErrorLine text={error} />}
    </FormDialog>
  )
}

/** «Завершити договір» (Contr-End) */
export function EndDialog({ c, onClose }: { c: ContractView; onClose: () => void }) {
  const writes = useContractWrites()
  const [date, setDate] = useState<string | null>(dayOf(now()))
  const [reason, setReason] = useState<EndReason>('agreed')
  const wrong = !date || date < (c.signedAt ?? c.date)
  return (
    <FormDialog
      title={`Завершити договір № ${c.number}?`}
      width={520}
      onClose={onClose}
      action={{ label: 'Завершити', icon: <Check />, destructive: true, disabled: wrong, run: () => attempt('Договір не завершено')(writes.end(c.id, { date: date!, reason }), () => (toast.success(`Договір № ${c.number} завершується ${formatDate(date!)}`), onClose())) }}
    >
      <div className="grid grid-cols-2 gap-3">
        <Field label="Дата завершення" error={date && wrong ? 'Раніше за підписання' : undefined}>
          <DateInput className="h-10" ariaLabel="Дата завершення" value={date} onChange={setDate} invalid={wrong} />
        </Field>
        <Pick label="Причина" value={reason} options={(Object.keys(END_REASON) as EndReason[]).map((value) => ({ value, label: END_REASON[value] }))} onPick={setReason} />
      </div>
      <dl className="m-0 grid grid-cols-[132px_minmax(0,1fr)] gap-x-3 gap-y-2 text-[13px] leading-5 [&>dd]:m-0 [&>dd]:font-medium [&>dt]:text-muted-foreground">
        <dt>Борг</dt>
        <dd className="num">{c.debt > 0 ? `${formatMoney(c.debt)}, лишається до оплати` : 'немає'}</dd>
        <dt>Нові замовлення</dt>
        <dd>передоплата 100 %, публічна оферта</dd>
      </dl>
    </FormDialog>
  )
}

export function DeleteDraftDialog({ name, onDelete, onClose }: { name: string; onDelete: () => Promise<unknown>; onClose: () => void }) {
  return <FormDialog title={`Видалити чернетку: ${name}?`} width={440} onClose={onClose} action={{ label: 'Видалити', icon: <Check />, destructive: true, run: onDelete }} />
}
