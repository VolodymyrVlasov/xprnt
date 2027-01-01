import { Check, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { useBranchList } from '@/features/branches/api'
import { useChannelAct, useChatSettings } from '@/features/chats/api'
import { CHANNEL_FACTS } from '@/features/chats/rules'
import type { Channel, ChannelSettings } from '@/features/chats/types'
import { CHANNEL_LABEL } from '@/features/chats/view'
import { Card } from '@/features/money/parts'
import { formatPhone } from '@/lib/phone'

import { useRefreshModules } from './api'

const ACCOUNT: Record<Channel, string> = { telegram: 'Номер', whatsapp: 'Номер', viber: 'Назва бота', instagram: 'Обліковий запис', email: 'Адреса' }
const KEY: Partial<Record<Channel, string>> = { telegram: 'Токен бота', email: 'Пароль для програм' }
const facts = (c: Channel): [string, string][] => {
  const f = CHANNEL_FACTS[c]
  return [
    ['Хто пише першим', f.first],
    ['Відповідь', f.reply],
    ...(c === 'email' ? [] : ([['Після 24 год', f.after]] as [string, string][])),
    ['Вартість', f.cost],
    ['Потрібно', f.needs],
  ]
}

const OTHER = 'other'
/** the number of a messenger is picked from the phones of the branches; another one may be typed */
function PhoneAccount({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const phones = new Map<string, string[]>()
  for (const b of useBranchList().data ?? []) for (const p of [b.messengerPhone, b.phone]) if (p) phones.set(p, [...new Set([...(phones.get(p) ?? []), b.name])])
  const same = (a: string, b: string) => a.replace(/\D/g, '') === b.replace(/\D/g, '')
  const known = [...phones.keys()].find((p) => same(p, value))
  const [typing, setTyping] = useState(false)
  const own = typing || !phones.size || Boolean(value && !known)
  return (
    <div className="flex flex-col gap-4">
      {phones.size > 0 && (
        <Field label="Номер">
          <Select value={own ? OTHER : (known ?? '')} onValueChange={(v) => (setTyping(v === OTHER), onChange(v === OTHER ? '' : v))}>
            <SelectTrigger className="w-full" aria-label="Номер">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {[...phones].map(([p, names]) => (
                <SelectItem key={p} value={p}>
                  {formatPhone(p)} · {names.join(', ')}
                </SelectItem>
              ))}
              <SelectItem value={OTHER}>Інший номер</SelectItem>
            </SelectContent>
          </Select>
        </Field>
      )}
      {own && (
        <Field label={phones.size ? 'Інший номер' : 'Номер'}>
          <Input className="num" aria-label={phones.size ? 'Інший номер' : 'Номер'} value={value} onChange={(e) => onChange(e.target.value)} />
        </Field>
      )}
    </div>
  )
}

/** a messenger or the mail: account, key and the rules of the channel */
export function ChannelCard({ channel }: { channel: Channel }) {
  const c = useChatSettings().data?.channels.find((x) => x.channel === channel)
  return c ? <Connection key={`${c.connected}`} c={c} /> : <Skeleton className="h-52 rounded-lg" />
}

function Connection({ c }: { c: ChannelSettings }) {
  const [account, setAccount] = useState(c.account)
  const [key, setKey] = useState('')
  const [imap, setImap] = useState(c.imap ?? '')
  const [smtp, setSmtp] = useState(c.smtp ?? '')
  const act = useChannelAct()
  const refresh = useRefreshModules()
  const label = CHANNEL_LABEL[c.channel]
  const run = (b: Parameters<typeof act.mutate>[0], done: string, description?: string) =>
    act.mutate(b, { onSuccess: () => (void refresh(), setKey(''), toast.success(done, { description })), onError: (e) => toast.error((e as Error).message) })
  const real = c.supported !== undefined
  const keyLabel = KEY[c.channel] || 'Ключ доступу'
  // the server asks Telegram for the name of the bot
  const named = Boolean(account.trim()) || (real && c.channel === 'telegram')
  return (
    <>
      <Card title="Підключення">
        {c.supported === false ? <p className="m-0 p-4 text-[13px] text-muted-foreground">Ще не підтримується</p> : <form
          className="flex flex-col gap-4 p-4"
          onSubmit={(e) => {
            e.preventDefault()
            run({ channel: c.channel, act: 'connect', body: { account, key, ...(real && c.channel === 'email' && { imap, smtp }) } }, c.connected ? 'Збережено' : `${label} підключено`)
          }}
        >
          <div className="grid grid-cols-2 gap-4 phone:grid-cols-1">
            {ACCOUNT[c.channel] === 'Номер' ? (
              <PhoneAccount value={account} onChange={setAccount} />
            ) : (
              <Field label={ACCOUNT[c.channel]}>
                <Input aria-label={ACCOUNT[c.channel]} value={account} onChange={(e) => setAccount(e.target.value)} />
              </Field>
            )}
            <Field label={keyLabel}>
              <Input type="password" autoComplete="off" aria-label={keyLabel} placeholder={c.connected ? '••••••••••••' : undefined} value={key} onChange={(e) => setKey(e.target.value)} />
            </Field>
            {real && c.channel === 'email' && (
              <>
                <Field label="Сервер IMAP">
                  <Input aria-label="Сервер IMAP" placeholder="автоматично" value={imap} onChange={(e) => setImap(e.target.value)} />
                </Field>
                <Field label="Сервер SMTP">
                  <Input aria-label="Сервер SMTP" placeholder="автоматично" value={smtp} onChange={(e) => setSmtp(e.target.value)} />
                </Field>
              </>
            )}
          </div>
          <div className="flex gap-2">
            <Button type="submit" disabled={!named || !key.trim() || act.isPending}>
              <Check />
              {c.connected ? 'Замінити ключ' : 'Підключити'}
            </Button>
            {c.connected && (
              <Button variant="ghost" disabled={act.isPending} onClick={() => run({ channel: c.channel, act: 'disconnect' }, `${label} відключено`, 'Листування лишилося в чатах')}>
                <Trash2 />
                Відключити
              </Button>
            )}
          </div>
        </form>}
      </Card>
      <Card title="Правила каналу">
        <dl className="m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 p-4 text-[13px]">
          {facts(c.channel).map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-muted-foreground">{k}</dt>
              <dd className="num m-0 text-right">{v}</dd>
            </div>
          ))}
        </dl>
      </Card>
    </>
  )
}
