import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Lock, RotateCcw, TriangleAlert } from 'lucide-react'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'

import { ForbiddenPage } from '@/components/shared/ForbiddenPage'
import { Segmented } from '@/components/shared/Segmented'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { useCurrentUser } from '@/features/auth/authStore'
import { seesAllByDefault, useBranchScope } from '@/features/branches/scope'
import { WIDGETS, WIDGET_ORDER } from '@/features/dashboard/widgetRegistry'
import { api, ApiError } from '@/lib/api'
import { DEFAULT_ACCESS, DEFAULT_CAPABILITIES, NAV_ITEMS, type NavKey } from '@/lib/permissions'
import { cn } from '@/lib/utils'
import type { Role, WidgetId } from '@/types'

import { SettingsTabs } from './SettingsTabs'

const ROLES: Array<{ id: Exclude<Role, 'admin'>; label: string }> = [
  { id: 'manager', label: 'Менеджер' },
  { id: 'prepress', label: 'Допечатка' },
  { id: 'postpress', label: 'Післядрук' },
]

const GEN: Record<string, string> = { manager: 'менеджера', prepress: 'допечатки', postpress: 'післядруку' }

/** Section descriptions and role notes as on the Permissions board. */
const SUB: Partial<Record<NavKey, string>> = {
  orders: 'перегляд і зміна статусів у межах ролі',
  chats: 'розмови з клієнтами й колегами; хто бачить клієнтів — у «Чати»',
  cash: 'оплата біля стійки, фіскальні чеки, зміни',
  bank: 'виписки, безготівкові оплати; залишки рахунків бачить лише адміністратор',
  products: 'готові вироби: калькулятори, склад з номенклатури, ціни',
  constructor: 'лише admin (SPEC «Конструктор виробів»)',
  nomenclature: 'матеріали, покриття, операції',
  clients: 'контакти й компанії',
  preflight: 'перевірка DPI, розміру, колірної моделі',
  imposition: 'спуск полос, розкладка на аркуш',
  schedule: 'хто що робить і коли, черга замовлень',
  equipment: 'машини, опції, ціни, поломки',
  stock: 'залишки, надходження, списання, переоблік',
  profile: 'доступний усім',
  companies: 'від кого продаємо: реквізити, податки, рахунки',
  branches: 'адреса, контакти, години, видача',
  employees: 'люди, зміни, графіки роботи, норми операцій',
  purge: 'остаточне видалення, кошик, журнал',
}
const NOTE: Record<string, string> = {
  'dashboard:manager': 'свої замовлення',
  'dashboard:prepress': 'черга цеху',
  'dashboard:postpress': 'черга цеху',
  'orders:prepress': 'paid → printed',
  'orders:postpress': 'printed → done',
  'bank:manager': 'без залишків',
  'products:manager': 'лише перегляд',
  'stock:manager': 'без вартості',
  'stock:prepress': 'без вартості',
  'stock:postpress': 'без вартості',
}
/** rows that cannot be granted to other roles by SPEC */
const ADMIN_ONLY = new Set(['constructor', 'purge', 'fin:finance'])

interface Row {
  /** a choice of two in place of the switch: [off, on] */
  options?: [string, string]
  key: string
  label: string
  sub?: string
  def: (r: Role) => boolean
}

/**
 * Система → Налаштування → «Права доступу» (Permissions; PNG only): sections, dashboard widgets and
 * financial data per role. Defaults = the app's access config, compiled from the SPECs of the sections.
 */
export function PermissionsPage() {
  const role = useCurrentUser().role.role
  if (role !== 'admin') return <ForbiddenPage />
  return <Permissions />
}

function Permissions() {
  const qc = useQueryClient()
  const { multi } = useBranchScope()
  const saved = useQuery({ queryKey: ['permissions'], queryFn: () => api.get<Record<string, boolean>>('/system/permissions') })
  const [draft, setDraft] = useState<Record<string, boolean>>({})
  const groups = useMemo<Array<{ title: string; rows: Row[] }>>(
    () => [
      // main branch and those where the person also works, or every branch of the system
      ...(multi ? [{ title: '', rows: [{ key: 'branches_all', label: 'Філії, які видно', options: ['Свої', 'Усі'] as [string, string], def: seesAllByDefault }] }] : []),
      // everyone sees the help, there is nothing to switch
      { title: 'Розділи', rows: NAV_ITEMS.filter((i) => i.key !== 'help').map((i) => ({ key: i.key, label: i.label, sub: SUB[i.key], def: (r: Role) => DEFAULT_ACCESS[r].includes(i.key) })) },
      {
        title: 'Віджети дашборду',
        rows: WIDGET_ORDER.filter((id) => id !== 'schedule_week').map((id) => ({ key: `w:${id}`, label: WIDGETS[id].panelTitle.replace(' · день', ''), sub: WIDGETS[id].category === 'analytics' ? 'аналітичний — лише з «Фінансові дані»' : 'допоміжний', def: (r: Role) => WIDGETS[id].allowed(r) })),
      },
      {
        title: 'Фінансові дані',
        rows: [
          { key: 'fin:finance', label: 'Фінансові дані', sub: 'собівартість, виручка, множники, аналітика', def: (r: Role) => DEFAULT_CAPABILITIES[r].canSeeFinance },
          { key: 'fin:prices', label: 'Вартість у замовленнях', sub: 'ціни, суми й підсумки в замовленні', def: (r: Role) => DEFAULT_CAPABILITIES[r].canSeePrices },
        ],
      },
    ],
    [multi],
  )
  const value = (row: Row, r: Role) => draft[`${row.key}:${r}`] ?? saved.data?.[`${row.key}:${r}`] ?? row.def(r)
  const changes = Object.entries(draft).filter(([k, v]) => v !== (saved.data?.[k] ?? groups.flatMap((g) => g.rows).find((x) => k.startsWith(`${x.key}:`))?.def(k.split(':').at(-1) as Role)))
  const label = (k: string) => {
    const [key, r] = [k.slice(0, k.lastIndexOf(':')), k.slice(k.lastIndexOf(':') + 1)]
    return `«${groups.flatMap((g) => g.rows).find((x) => x.key === key)?.label}» для ${GEN[r] ?? r}`
  }
  const save = async () => {
    try {
      await api.put('/system/permissions', { ...(saved.data ?? {}), ...draft })
    } catch (e) {
      toast.error('Не вдалося зберегти', { description: e instanceof ApiError ? e.detail : undefined })
      return
    }
    await qc.invalidateQueries({ queryKey: ['permissions'] })
    setDraft({})
    toast.success('Права доступу збережено', { description: 'Зміни застосуються при наступному вході користувачів' })
  }

  return (
    <div className="flex flex-col gap-5 pb-6">
      <div className="flex items-center gap-3">
        <span className="text-[13px] text-muted-foreground">Що бачить кожна роль: розділи меню, віджети дашборду й фінансові дані</span>
        <div className="ml-auto flex gap-2">
          <Button
            variant="outline"
            onClick={async () => {
              await api.put('/system/permissions', {})
              await qc.invalidateQueries({ queryKey: ['permissions'] })
              setDraft({})
              toast.success('Права скинуто до стандартних')
            }}
          >
            <RotateCcw />
            Скинути до стандартних
          </Button>
          <Button disabled={!changes.length} onClick={() => void save()}>
            Зберегти зміни
          </Button>
        </div>
      </div>
      <SettingsTabs value="access" />
      {changes.length > 0 && (
        <div className="flex items-center gap-3 rounded-lg bg-warning-soft px-4 py-3 text-[13px] text-warning">
          <TriangleAlert className="size-4 flex-none" />
          <span className="flex-1">
            <b>
              {changes.length} {changes.length === 1 ? 'незбережена зміна' : 'незбережені зміни'}:
            </b>{' '}
            {changes.map(([k]) => label(k)).join(', ')}.
          </span>
          <Button variant="ghost" size="sm" onClick={() => setDraft({})}>
            Скасувати зміни
          </Button>
          <Button size="sm" onClick={() => void save()}>
            Зберегти зміни
          </Button>
        </div>
      )}
      <section className="overflow-hidden rounded-lg border bg-card">
        <p className="m-0 border-b px-4 py-3 text-[13px] text-muted-foreground">Перемикач — доступ до розділу. Змінені клітинки підсвічено до збереження.</p>
        <table className="tbl w-full border-collapse text-sm">
          <thead>
            <tr className="[&>th]:h-12 [&>th]:border-b [&>th]:bg-muted [&>th]:px-4 [&>th]:text-[13px] [&>th]:font-medium [&>th]:text-muted-foreground">
              <th className="text-left">Розділ / віджет</th>
              <th className="w-[170px] text-center">
                <span className="inline-flex items-center gap-1">
                  <Lock className="size-3.5" />
                  Адміністратор
                </span>
                <span className="block text-xs font-normal">завжди все</span>
              </th>
              {ROLES.map((r) => (
                <th key={r.id} className="w-[170px] text-center">
                  {r.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => (
              <Group key={g.title} title={g.title}>
                {g.rows.map((row) => (
                  <tr key={row.key} className="[&>td]:border-b [&>td]:px-4 [&>td]:py-2.5">
                    <td>
                      <span className="block font-medium">{row.label}</span>
                      {row.sub && <span className="text-xs text-muted-foreground">{row.sub}</span>}
                    </td>
                    <td className="text-center">
                      {row.options ? <span className="text-muted-foreground">{row.options[1]}</span> : <Switch checked disabled aria-label={`${row.label}: адміністратор`} />}
                    </td>
                    {ROLES.map((r) => {
                      const k = `${row.key}:${r.id}`
                      const changed = k in draft && draft[k] !== (saved.data?.[k] ?? row.def(r.id))
                      const locked = ADMIN_ONLY.has(row.key) || (row.key.startsWith('w:') && WIDGETS[row.key.slice(2) as WidgetId].category === 'analytics')
                      return (
                        <td key={r.id} className={cn('text-center', changed && 'bg-warning-soft')}>
                          {row.options ? (
                            <Segmented
                              ariaLabel={`${row.label}: ${r.label}`}
                              value={value(row, r.id) ? 'on' : 'off'}
                              onChange={(v) => setDraft((d) => ({ ...d, [k]: v === 'on' }))}
                              options={[
                                { value: 'off', label: row.options[0] },
                                { value: 'on', label: row.options[1] },
                              ]}
                            />
                          ) : (
                          <Switch
                            checked={value(row, r.id)}
                            disabled={locked}
                            title={locked ? 'Лише адміністратор (за SPEC)' : undefined}
                            aria-label={`${row.label}: ${r.label}`}
                            onCheckedChange={(v) => setDraft((d) => ({ ...d, [k]: v }))}
                          />
                          )}
                          {NOTE[k] && value(row, r.id) && <span className="block text-xs text-muted-foreground">{NOTE[k]}</span>}
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </Group>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  )
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <>
      {title && (
        <tr>
          <td colSpan={5} className="border-b bg-muted/60 px-4 py-2 text-xs font-semibold tracking-[0.04em] text-muted-foreground uppercase">
            {title}
          </td>
        </tr>
      )}
      {children}
    </>
  )
}
