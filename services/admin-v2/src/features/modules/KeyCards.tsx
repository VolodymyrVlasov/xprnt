import { Check, Copy, RefreshCw, Unplug } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'

import { FormDialog } from '@/components/shared/FormDialog'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { useCompanies } from '@/features/companies/api'
import { shortName } from '@/features/companies/model'
import { attempt } from '@/features/money/form'
import { Card, Chip } from '@/features/money/parts'

import { useDropKey, useModuleKeys, useSaveKey } from './api'
import { cellButton, headRow } from './table'

const MASK = '••••••••••••'

/** «SMS» and «Google» (Mod-Sms): one key for the whole program and one more field */
export function KeyCard({ id }: { id: 'sms' | 'google' }) {
  const keys = useModuleKeys().data
  if (!keys) return <Skeleton className="h-52 rounded-lg" />
  const saved = id === 'sms' ? { name: keys.sms.sender, keyEnd: keys.sms.keyEnd } : { name: keys.google.clientId, keyEnd: keys.google.keyEnd }
  return <KeyForm key={saved.keyEnd + saved.name} id={id} {...saved} />
}
function KeyForm({ id, name: savedName, keyEnd }: { id: 'sms' | 'google'; name: string; keyEnd: string }) {
  const [name, setName] = useState(savedName)
  const [key, setKey] = useState('')
  const save = useSaveKey()
  const drop = useDropKey()
  const busy = save.isPending || drop.isPending
  const sms = id === 'sms'
  const label = sms ? 'SMS' : 'Google'
  const nameLabel = sms ? 'Підпис відправника' : 'Client ID'
  const keyLabel = sms ? 'Ключ API' : 'Client secret'
  const back = `${window.location.origin}/auth/google/callback`
  return (
    <Card title="Підключення">
      <form
        className="flex flex-col gap-4 p-4"
        onSubmit={(e) => {
          e.preventDefault()
          void attempt(keyEnd ? 'Не збережено' : 'Не підключено')(save.mutateAsync({ id, key, name }), () => toast.success(keyEnd ? 'Збережено' : `${label} підключено`))
        }}
      >
        <div className="grid grid-cols-2 gap-4 phone:grid-cols-1">
          {sms && (
            <Field label="Сервіс">
              <Input aria-label="Сервіс" value="TurboSMS" readOnly className="text-muted-foreground" />
            </Field>
          )}
          <Field label={nameLabel}>
            <Input aria-label={nameLabel} value={name} maxLength={sms ? 11 : undefined} onChange={(e) => setName(e.target.value)} />
          </Field>
          {/* the saved key never comes back: only its end is shown */}
          <Field label={keyLabel} className={sms ? 'col-span-full' : undefined}>
            <Input type="password" autoComplete="off" aria-label={keyLabel} placeholder={keyEnd ? MASK + keyEnd : undefined} value={key} onChange={(e) => setKey(e.target.value)} />
          </Field>
          {!sms && (
            <div className="col-span-full flex items-center gap-2">
              <Field label="Адреса повернення" className="min-w-0 flex-1">
                <Input aria-label="Адреса повернення" readOnly value={back} className="text-muted-foreground" />
              </Field>
              <Button variant="ghost" size="icon" aria-label="Копіювати адресу" title="Копіювати" onClick={() => (void navigator.clipboard?.writeText(back), toast('Скопійовано'))}>
                <Copy />
              </Button>
            </div>
          )}
        </div>
        <div className="flex gap-2">
          <Button type="submit" disabled={busy || !name.trim() || (!key.trim() && (!keyEnd || name === savedName))}>
            <Check />
            {keyEnd ? 'Зберегти ключ' : 'Підключити'}
          </Button>
          {keyEnd && (
            <Button variant="ghost" disabled={busy} onClick={() => void attempt('Не відключено')(drop.mutateAsync({ id }), () => toast.success(`${label} відключено`))}>
              <Unplug />
              Відключити
            </Button>
          )}
        </div>
      </form>
    </Card>
  )
}

/** «Вчасно.ЕДО»: a token per company */
export function EdoCard() {
  const orgs = useCompanies().data?.companies.map((c) => ({ id: c.id, name: shortName(c) }))
  const tokens = useModuleKeys().data?.edo
  const [edit, setEdit] = useState<{ id: string; name: string } | null>(null)
  const drop = useDropKey()
  if (!orgs || !tokens) return <Skeleton className="h-52 rounded-lg" />
  return (
    <Card title="Підключення" className="overflow-hidden">
      <table className="tbl num w-full table-fixed border-collapse text-sm">
        <thead>
          <tr className={headRow}>
            <th>Компанія</th>
            <th>Стан</th>
            <th className="w-[130px]">Токен</th>
          </tr>
        </thead>
        <tbody>
          {!orgs.length && (
            <tr>
              <td colSpan={3} className="h-13 px-4 text-muted-foreground">
                Компаній немає
              </td>
            </tr>
          )}
          {orgs.map((o) => (
            <tr key={o.id} className="[&:last-child>td]:border-b-0 [&>td]:h-13 [&>td]:border-b [&>td]:px-3">
              <td className="truncate pl-4! font-medium">{o.name}</td>
              <td className="p-1!">
                <button type="button" aria-label={`Вчасно.ЕДО · ${o.name}: ${tokens[o.id] ? 'Підключено' : 'Не підключено'}`} onClick={() => setEdit(o)} className={cellButton}>
                  {tokens[o.id] ? <Chip className="bg-success-soft text-success">Підключено</Chip> : <span className="text-[13px] text-muted-foreground">Не підключено</span>}
                </button>
              </td>
              <td className="text-muted-foreground">
                {tokens[o.id] ? (
                  <span className="flex items-center justify-between">
                    …{tokens[o.id]}
                    <Button variant="ghost" size="icon-sm" aria-label={`Відключити ${o.name}`} title="Відключити" disabled={drop.isPending} onClick={() => void attempt('Не відключено')(drop.mutateAsync({ id: 'edo', companyId: o.id }), () => toast.success('Вчасно.ЕДО відключено'))}>
                      <Unplug />
                    </Button>
                  </span>
                ) : (
                  '—'
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {edit && <TokenDialog {...edit} end={tokens[edit.id]} onClose={() => setEdit(null)} />}
    </Card>
  )
}
function TokenDialog({ id, name, end, onClose }: { id: string; name: string; end?: string; onClose: () => void }) {
  const [key, setKey] = useState('')
  const save = useSaveKey()
  return (
    <FormDialog
      title={`Вчасно.ЕДО · ${name}`}
      width={480}
      onClose={onClose}
      action={{
        label: end ? 'Замінити' : 'Підключити',
        icon: end ? <RefreshCw /> : <Check />,
        disabled: !key.trim(),
        run: () => attempt('Не підключено')(save.mutateAsync({ id: 'edo', key, companyId: id }), () => (toast.success('Вчасно.ЕДО підключено'), onClose())),
      }}
    >
      <Field label="Токен">
        <Input autoFocus type="password" autoComplete="off" aria-label="Токен" placeholder={end ? MASK + end : undefined} value={key} onChange={(e) => setKey(e.target.value)} />
      </Field>
    </FormDialog>
  )
}
