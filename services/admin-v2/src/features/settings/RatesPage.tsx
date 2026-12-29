import { Check } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'

import { FormDialog } from '@/components/shared/FormDialog'
import { Button } from '@/components/ui/button'
import { Field, InputWithUnit } from '@/components/ui/field'
import { attempt } from '@/features/money/form'
import { Card } from '@/features/money/parts'
import { formatDateTime, formatDayMonth, formatMoney } from '@/lib/format'
import { usePageTitle } from '@/lib/usePageTitle'

import { previewRates, useExchangeRates, useSaveRates } from './api'
import { nextRates, withReserve } from './model'
import { Pick } from './Pick'
import { SaveBar, SettingsPage } from './SettingsShell'
import { HEAD, ROW } from './table'
import type { ExchangeRates, RateCurrency, Rates, RatesPreview } from './types'
import { useDraft } from './useDraft'

const CURRENCIES: Array<{ id: RateCurrency; name: string }> = [
  { id: 'EUR', name: 'євро' },
  { id: 'USD', name: 'долар США' },
]
const two = (n: number) => n.toFixed(2).replace('.', ',')
const change = (own: number, nbu: number) => {
  const p = Math.round((own / nbu - 1) * 1000) / 10
  return `${p > 0 ? '+' : p < 0 ? '−' : ''}${String(Math.abs(p)).replace('.', ',')} %`
}

/** «Налаштування» → «Курси валют» (/system/settings/rates, Set-Rates, Set-Rates-Apply) */
export function RatesPage() {
  usePageTitle('Налаштування: курси валют')
  const saved = useExchangeRates().data
  const save = useSaveRates()
  const { value: s, dirty, up, reset } = useDraft(saved)
  const [ask, setAsk] = useState<{ next: Rates; preview: RatesPreview } | null>(null)
  const next = s && nextRates(s, s.rates, s.nbu?.rates)
  const bad = !next || (s.mode === 'daily' && !s.nbu) || !(next.EUR > 0 && next.USD > 0)
  const setRate = (c: RateCurrency, n: number) => up((v) => ({ ...v, rates: { ...v.rates, [c]: n } }))
  const body = () => ({ mode: s!.mode, reservePct: s!.reservePct, rates: next! })
  return (
    <SettingsPage
      tab="rates"
      ready={Boolean(s)}
      bar={
        <SaveBar
          name="Курси валют"
          dirty={dirty}
          error={bad}
          reset={reset}
          save={async () => {
            if (next!.EUR === saved!.rates.EUR && next!.USD === saved!.rates.USD) return save(body())
            setAsk({ next: next!, preview: await previewRates(next!) })
            return false
          }}
        />
      }
    >
      {s && next && (
        <>
          <Card title="Курс у розрахунках">
            <table className="tbl num [--tbl-min:860px] w-full table-fixed border-collapse text-sm">
              <thead>
                <tr className={HEAD}>
                  <th>Валюта</th>
                  <th className="w-56">Курс</th>
                  <th className="w-36 text-right!">{s.nbu ? `НБУ, ${formatDayMonth(s.nbu.date)}` : 'НБУ'}</th>
                  <th className="w-32 text-right!">Різниця</th>
                  <th className="w-48" aria-label="Дії" />
                </tr>
              </thead>
              <tbody>
                {CURRENCIES.map((c) => (
                  <tr key={c.id} className={`${ROW} [&>td]:h-16`}>
                    <td>
                      <span className="block font-medium">{c.id}</span>
                      <span className="block text-xs leading-4 text-muted-foreground">{c.name}</span>
                    </td>
                    <td>
                      <RateInput label={`Курс ${c.id}`} value={next[c.id]} disabled={s.mode === 'daily'} onChange={(n) => setRate(c.id, n)} />
                    </td>
                    <td className="text-right">{s.nbu ? formatMoney(s.nbu.rates[c.id]) : '—'}</td>
                    <td className="text-right">{next[c.id] && s.nbu ? change(next[c.id], s.nbu.rates[c.id]) : '—'}</td>
                    <td className="text-right">
                      <Button size="sm" variant="outline" disabled={s.mode === 'daily' || !s.nbu} onClick={() => s.nbu && setRate(c.id, withReserve(s.nbu.rates[c.id], s.reservePct))}>
                        Взяти курс НБУ
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
          <div className="grid flex-none grid-cols-[minmax(0,1fr)_minmax(0,2fr)] phone:grid-cols-1 items-start gap-4">
            <Card title="Оновлення">
              <div className="flex flex-col gap-4 p-4">
                <Pick
                  label="Як"
                  value={s.mode}
                  options={[
                    { value: 'manual', label: 'Вручну' },
                    { value: 'daily', label: 'Щодня за НБУ' },
                  ]}
                  onPick={(mode) => up((v) => ({ ...v, mode }))}
                />
                <Field label="Запас до курсу НБУ">
                  <InputWithUnit
                    unit="%"
                    inputMode="numeric"
                    aria-label="Запас до курсу НБУ"
                    value={s.reservePct}
                    onChange={(e) => {
                      const n = Number(e.target.value.replace(/\D/g, ''))
                      if (n <= 50) up((v) => ({ ...v, reservePct: n }))
                    }}
                  />
                </Field>
              </div>
            </Card>
            <History rows={s.history} />
          </div>
        </>
      )}
      {ask && saved && (
        <FormDialog
          title="Змінити курс?"
          width={460}
          onClose={() => setAsk(null)}
          action={{
            label: 'Змінити курс',
            icon: <Check />,
            run: () =>
              attempt('Курс не змінено')(save(body()), () => {
                setAsk(null)
                reset()
                toast.success('Курс змінено')
              }),
          }}
        >
          <dl className="num m-0 divide-y rounded-md border text-sm">
            {CURRENCIES.filter((c) => ask.next[c.id] !== saved.rates[c.id]).map((c) => (
              <Line key={c.id} label={c.id} value={`${two(saved.rates[c.id])} → ${two(ask.next[c.id])} ₴`} />
            ))}
            <Line label="Змінюються ціни матеріалів" value={`${ask.preview.items} із ${ask.preview.itemsTotal}`} />
            <Line label="Змінюються ціни опцій обладнання" value={`${ask.preview.options} із ${ask.preview.optionsTotal}`} />
          </dl>
        </FormDialog>
      )}
    </SettingsPage>
  )
}

const Line = ({ label, value }: { label: string; value: string }) => (
  <div className="flex min-h-10 items-center justify-between gap-3 px-3.5">
    <dt>{label}</dt>
    <dd className="m-0 font-medium">{value}</dd>
  </div>
)

/** keeps what is typed («57,» on the way to «57,48») */
function RateInput({ label, value, disabled, onChange }: { label: string; value: number; disabled: boolean; onChange: (n: number) => void }) {
  const [text, setText] = useState<string | null>(null)
  return (
    <InputWithUnit
      unit="₴"
      wrapClassName="w-[180px]"
      aria-label={label}
      aria-invalid={!value || undefined}
      disabled={disabled}
      value={text ?? (value ? two(value) : '')}
      onChange={(e) => {
        const t = e.target.value.replace(/\s/g, '').replace('.', ',')
        if (!/^\d{0,3}(,\d{0,2})?$/.test(t)) return
        setText(t)
        onChange(Number(t.replace(',', '.')) || 0)
      }}
      onBlur={() => setText(null)}
    />
  )
}

const History = ({ rows }: { rows: ExchangeRates['history'] }) => (
  <Card title="Історія">
    <div className="max-h-[352px] overflow-auto">
      <table className="tbl num w-full table-fixed border-collapse text-sm">
        <thead>
          <tr className={HEAD}>
            <th className="w-44">Дата</th>
            <th className="text-right!">EUR</th>
            <th className="text-right!">USD</th>
            <th className="w-48">Хто</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((h) => (
            <tr key={h.at} className={`${ROW} [&>td]:h-11`}>
              <td>{formatDateTime(h.at)}</td>
              <td className="text-right">{two(h.rates.EUR)}</td>
              <td className="text-right">{two(h.rates.USD)}</td>
              <td className="truncate">{h.author}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  </Card>
)
