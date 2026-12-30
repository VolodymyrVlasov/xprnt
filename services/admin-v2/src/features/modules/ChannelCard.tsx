import { Check, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { useChannelAct, useChatSettings } from '@/features/chats/api'
import { CHANNEL_FACTS } from '@/features/chats/rules'
import type { Channel, ChannelSettings } from '@/features/chats/types'
import { CHANNEL_LABEL } from '@/features/chats/view'
import { Card } from '@/features/money/parts'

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
  const keyLabel = (real && KEY[c.channel]) || 'Ключ доступу'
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
            <Field label={ACCOUNT[c.channel]}>
              <Input aria-label={ACCOUNT[c.channel]} value={account} onChange={(e) => setAccount(e.target.value)} />
            </Field>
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
