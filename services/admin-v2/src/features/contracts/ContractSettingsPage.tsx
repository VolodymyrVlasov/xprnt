import { Copy, ExternalLink, FileText, Pencil, Plus } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router'

import { useOrganizations } from '@/components/order/requisites/api'
import { FormDialog } from '@/components/shared/FormDialog'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { attempt } from '@/features/money/form'
import { Card, Chip } from '@/features/money/parts'
import { SaveBar, SettingsPage } from '@/features/settings/SettingsShell'
import { HEAD, ROW } from '@/features/settings/table'
import { useDraft } from '@/features/settings/useDraft'
import { ORDER_STATUS_CLASS } from '@/lib/status'
import { formatDate, formatInt, plural } from '@/lib/format'
import { usePageTitle } from '@/lib/usePageTitle'
import { cn } from '@/lib/utils'

import { useContractSettings, useContractTemplates, useContractWrites, useOfferRows } from './api'
import { OFFER_STATE } from './model'
import { OfferVersionDialog } from './OfferDialog'
import { MUTED, NumberInput, OK, PayFields, SwitchRow } from './parts'
import type { ContractSettings, OfferRow, OfferState } from './types'

const OFFER_CLASS: Record<OfferState, string> = { draft: MUTED, planned: ORDER_STATUS_CLASS.execution, valid: OK, old: MUTED }
const range = (r: OfferRow) => (r.from ? (r.to ? `${formatDate(r.from)}–${formatDate(r.to)}` : `з ${formatDate(r.from)}`) : '—')
const OFFER_TEXT = '/system/settings/contracts/offer'

/** «Налаштування» → «Договори» (/system/settings/contracts, Contr-Set) */
export function ContractSettingsPage() {
  usePageTitle('Налаштування: договори')
  const go = useNavigate()
  const writes = useContractWrites()
  const { value: s, dirty, up, reset } = useDraft(useContractSettings().data)
  const offers = useOfferRows().data ?? []
  const templates = useContractTemplates().data ?? []
  const orgs = useOrganizations().data ?? []
  const [version, setVersion] = useState<number | null>(null)
  const [copying, setCopying] = useState(false)
  const set = (p: Partial<ContractSettings>) => up((v) => ({ ...v, ...p }))
  const setDefaults = (p: Partial<ContractSettings['defaults']>) => up((v) => ({ ...v, defaults: { ...v.defaults, ...p } }))
  const badEmail = Boolean(s?.email) && !/^\S+@\S+\.\S+$/.test(s!.email)
  const { kind, days, amount, advance } = s?.defaults.pay ?? {}
  const empty = !s?.remindDays || !s.offerSellers.length || (kind !== 'prepay' && !s.defaults.limit) || (kind === 'parts' ? !advance : kind !== 'prepay' && !days) || (kind === 'sum' && !amount)
  return (
    <SettingsPage tab="contracts" ready={Boolean(s)} bar={<SaveBar name="Договори" dirty={dirty} error={badEmail || empty} save={() => writes.saveSettings(s!)} reset={reset} />}>
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto">
        <Card
          title="Публічна оферта"
          actions={
            <Button variant="outline" size="sm" className="-mr-2" onClick={() => void go(OFFER_TEXT)}>
              <Pencil />
              Змінити текст
            </Button>
          }
        >
          <table className="num w-full table-fixed border-collapse text-sm">
            <thead>
              <tr className={HEAD}>
                <th className="w-[140px]">Версія</th>
                <th className="w-[210px]">Діяла</th>
                <th className="w-[150px]">Стан</th>
                <th>Опублікував</th>
                <th>Перевірив</th>
                <th className="w-[110px] text-right!">Замовлень</th>
                <th className="w-14" aria-label="Відкрити" />
              </tr>
            </thead>
            <tbody>
              {offers.map((r) => (
                <tr key={r.version} className={cn(ROW, 'h-11')}>
                  <td className="font-medium">Версія {r.version}</td>
                  <td>{range(r)}</td>
                  <td>
                    <Chip className={OFFER_CLASS[r.state]}>{OFFER_STATE[r.state]}</Chip>
                  </td>
                  <td className="truncate">{r.publishedBy ?? '—'}</td>
                  <td className="truncate">{r.reviewedBy || '—'}</td>
                  <td className="text-right">{r.orders === null ? '—' : formatInt(r.orders)}</td>
                  <td>
                    <Button variant="ghost" size="icon-sm" aria-label={`Відкрити версію ${r.version}`} title={`Відкрити версію ${r.version}`} onClick={() => (r.state === 'draft' ? void go(OFFER_TEXT) : setVersion(r.version))}>
                      <ExternalLink />
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
        <div className="grid flex-none grid-cols-2 phone:grid-cols-1 items-start gap-4">
          <div className="flex flex-col gap-4">
            <Card
              title="Шаблони договорів"
              actions={
                <Button variant="ghost" size="icon-sm" className="-mr-2" aria-label="Новий шаблон" title="Новий шаблон" onClick={() => setCopying(true)}>
                  <Plus />
                </Button>
              }
            >
              {templates.map((t) => (
                <div key={t.id} className="flex min-h-12 items-center gap-2.5 border-b px-4 py-1.5 text-[13px] last:border-b-0">
                  <FileText className="size-4 flex-none text-muted-foreground" />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate font-medium">{t.name}</span>
                    <span className="num truncate text-xs text-muted-foreground">
                      змінено {formatDate(t.updatedAt)} · {formatInt(t.used)} {plural(t.used, t.kind === 'contract' ? ['договір', 'договори', 'договорів'] : ['угода', 'угоди', 'угод'])}
                    </span>
                  </span>
                  <Button variant="ghost" size="icon-sm" className="-mr-2" aria-label={`Змінити «${t.name}»`} title="Змінити текст" onClick={() => void go(`/system/settings/contracts/templates/${t.id}`)}>
                    <Pencil />
                  </Button>
                </div>
              ))}
            </Card>
            {s && (
              <Card title="Оферта на сайті">
                <div className="flex flex-col gap-4 p-4">
                  <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
                    <legend className="mb-2 p-0 text-xs text-muted-foreground">Продавці оферти</legend>
                    {orgs.map((o) => (
                      <label key={o.id} className="flex min-h-6 cursor-pointer items-center gap-2.5 text-[13px]">
                        <Checkbox checked={s.offerSellers.includes(o.id)} onCheckedChange={(on) => set({ offerSellers: orgs.map((x) => x.id).filter((id) => (id === o.id ? on === true : s.offerSellers.includes(id))) })} />
                        {o.name}
                      </label>
                    ))}
                  </fieldset>
                  <Field label="Адреса сайту">
                    <Input aria-label="Адреса сайту" value={s.site} onChange={(e) => set({ site: e.target.value.trim() })} />
                  </Field>
                  <Field label="E-mail для звернень">
                    <Input type="email" aria-label="E-mail для звернень" aria-invalid={badEmail || undefined} value={s.email} onChange={(e) => set({ email: e.target.value.trim() })} />
                  </Field>
                  <SwitchRow label="Позначка згоди перед оплатою на сайті" checked={s.consent} onChange={(consent) => set({ consent })} />
                </div>
              </Card>
            )}
          </div>
          {s && (
            <Card title="Нові договори">
              <div className="flex flex-col gap-4 p-4">
                <PayFields pay={s.defaults.pay} onChange={(p) => setDefaults({ pay: { ...s.defaults.pay, ...p } })} limit={<NumberInput label="Ліміт боргу" unit="₴" value={s.defaults.limit} onChange={(limit) => setDefaults({ limit })} />} />
                <NumberInput label="Нагадати про кінець за" unit="днів" max={365} value={s.remindDays} onChange={(remindDays) => set({ remindDays })} />
                <SwitchRow label="Продовжується щороку" checked={s.defaults.prolong} onChange={(prolong) => setDefaults({ prolong })} />
              </div>
            </Card>
          )}
        </div>
      </div>
      {version !== null && <OfferVersionDialog version={version} onClose={() => setVersion(null)} />}
      {copying && <NewTemplateDialog onClose={() => setCopying(false)} />}
    </SettingsPage>
  )
}

/** a new template starts as a copy of the standard contract */
function NewTemplateDialog({ onClose }: { onClose: () => void }) {
  const go = useNavigate()
  const writes = useContractWrites()
  const [name, setName] = useState('')
  return (
    <FormDialog title="Новий шаблон" width={440} onClose={onClose} action={{ label: 'Створити', icon: <Copy />, disabled: !name.trim(), run: () => attempt('Шаблон не створено')(writes.copyTemplate(name.trim()), (t) => void go(`/system/settings/contracts/templates/${t.id}`)) }}>
      <Field label="Назва">
        <Input autoFocus aria-label="Назва" value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
    </FormDialog>
  )
}
