import { Copy, KeyRound } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'

import { FormDialog } from '@/components/shared/FormDialog'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { useAuthStore } from '@/features/auth/authStore'
import { attempt } from '@/features/money/form'
import { NomCard } from '@/features/nomenclature/parts'
import type { Employee } from '@/features/production/types'
import { ApiError } from '@/lib/api'
import { now } from '@/lib/clock'
import { copyLater } from '@/lib/copy'
import { formatDate, formatDateTime } from '@/lib/format'
import { ROLE_LABEL, ROLES } from '@/lib/permissions'
import type { Role } from '@/types'

import { useAccessLink } from './api'
import { fullName } from './view'

/** «Вхід у систему» (Emp-Access): rights, the link for the first password, the reset, the switch. */
export function AccessCard({ employee, role, enabled, onRole, onEnabled }: { employee: Employee | null; role: Role; enabled: boolean; onRole: (r: Role) => void; onEnabled: (on: boolean) => void }) {
  const me = useAuthStore((s) => s.user?.id) === employee?.id
  const link = useAccessLink()
  const [ask, setAsk] = useState(false)
  const [shown, setShown] = useState<string | null>(null)
  const saved = employee?.access

  const copy = async () => {
    const url = link.mutateAsync({ id: employee!.id, what: 'link' }).then((r) => `${window.location.origin}/set-password#${r.token}`)
    try {
      if (await copyLater(url)) toast.success('Посилання скопійовано', { description: `Надішліть його: ${fullName(employee!)}` })
      else setShown(await url)
    } catch (e) {
      toast.error('Не вдалося створити посилання', { description: e instanceof ApiError ? e.detail : undefined })
    }
  }
  const row = (title: string, sub?: string, action?: React.ReactNode) => (
    <div className="flex min-h-9 items-center gap-3">
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-sm leading-5 font-medium">{title}</span>
        {sub && <span className="num text-[13px] leading-[18px] text-muted-foreground">{sub}</span>}
      </span>
      {action}
    </div>
  )
  const state = () => {
    if (!enabled) return row('Вхід вимкнено', saved && !saved.enabled && saved.changedAt ? [formatDate(saved.changedAt), saved.changedBy].filter(Boolean).join(', ') : undefined)
    if (saved?.enabled && saved.state === 'active')
      return row(
        'Входить у систему',
        saved.lastLoginAt ? `востаннє ${formatDateTime(saved.lastLoginAt).replace(' ', ' о ')}` : undefined,
        !me && (
          <Button variant="outline" onClick={() => setAsk(true)}>
            Скинути пароль
          </Button>
        ),
      )
    const until = saved?.linkUntil
    return row(
      saved?.state === 'reset' ? 'Пароль скинуто' : saved?.state === 'active' ? 'Входить у систему' : 'Входу ще не було',
      until ? `посилання ${new Date(until) > now() ? '' : 'діяло '}до ${formatDate(until)}` : undefined,
      saved?.state !== 'active' && (
        <Button variant="outline" disabled={!saved?.enabled || link.isPending} title={saved?.enabled ? 'Скопіювати посилання' : 'Спершу збережіть картку'} onClick={() => void copy()}>
          <Copy />
          Посилання
        </Button>
      ),
    )
  }
  return (
    <NomCard title="Вхід у систему" actions={<Switch aria-label="Вхід у систему" checked={enabled} disabled={me} onCheckedChange={onEnabled} />}>
      {enabled && (
        <Field label="Права">
          <Select value={role} disabled={me} onValueChange={(r) => onRole(r as Role)}>
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ROLES.map((r) => (
                <SelectItem key={r} value={r}>
                  {ROLE_LABEL[r]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      )}
      {state()}
      {ask && (
        <FormDialog
          title="Скинути пароль?"
          description={`${fullName(employee!)}: програма закриється на всіх пристроях. Щоб увійти знову, потрібне нове посилання.`}
          width={440}
          onClose={() => setAsk(false)}
          action={{
            label: 'Скинути пароль',
            icon: <KeyRound />,
            destructive: true,
            run: () => attempt('Пароль не скинуто')(link.mutateAsync({ id: employee!.id, what: 'reset' }), () => { setAsk(false); toast.success('Пароль скинуто', { description: 'Скопіюйте й надішліть нове посилання' }) }),
          }}
        />
      )}
      {shown && (
        <FormDialog title="Посилання для входу" width={440} onClose={() => setShown(null)} action={{ label: 'Готово', icon: null, run: async () => setShown(null) }}>
          <Field label="Посилання">
            <Input readOnly autoFocus value={shown} onFocus={(e) => e.target.select()} />
          </Field>
        </FormDialog>
      )}
    </NomCard>
  )
}
