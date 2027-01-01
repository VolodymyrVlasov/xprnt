import { CircleAlert, Plus, RefreshCw } from 'lucide-react'
import { useNavigate } from 'react-router'

import { StateBlock } from '@/components/shared/StateBlock'
import { Button } from '@/components/ui/button'
import { DefaultMark } from '@/components/ui/field'
import { Skeleton } from '@/components/ui/skeleton'
import { now } from '@/lib/clock'
import { plural } from '@/lib/format'
import { rowPress } from '@/lib/rowPress'
import { usePhone } from '@/lib/usePhone'

import { useCompanies } from './api'
import { IncomeBar } from './IncomeBar'
import { codeLabel, FORM_LABEL, incomeLimit, isTestCompany, missing, TAX_LABEL } from './model'
import type { OwnCompany } from './types'

const th = 'sticky top-0 z-[1] h-10 border-b bg-muted px-3 text-left text-[13px] leading-[18px] font-medium whitespace-nowrap text-muted-foreground'

/** Система → Компанії (Comp-List). */
export function CompaniesPage() {
  const navigate = useNavigate()
  const phone = usePhone()
  const q = useCompanies()
  const year = now().getFullYear()
  if (q.isError)
    return (
      <section className="flex flex-1 rounded-lg border bg-card">
        <StateBlock className="flex-1" tone="error" icon={<CircleAlert />} title="Не вдалося завантажити компанії">
          <Button onClick={() => void q.refetch()}>
            <RefreshCw />
            Спробувати ще раз
          </Button>
        </StateBlock>
      </section>
    )
  if (!q.data) return <Skeleton className="h-[360px] rounded-lg" />
  const { companies, income } = q.data
  const open = (c: OwnCompany) => navigate(`/system/companies/${c.id}`)
  return (
    <>
      <div className="flex min-h-9 items-center gap-2">
        <Button size="main" onClick={() => navigate('/system/companies/new')}>
          <Plus />
          Додати компанію
        </Button>
      </div>
      <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border bg-card">
        <div className="min-h-0 flex-1 overflow-auto">
          <table className="tbl mob-list w-full table-fixed border-collapse text-[13px]">
            <colgroup>
              <col />
              <col style={{ width: 200 }} />
              <col style={{ width: 84 }} />
              <col style={{ width: 210 }} />
              <col style={{ width: 290 }} />
            </colgroup>
            <thead>
              <tr>
                {['Компанія', 'Оподаткування', 'ПДВ', `Отримано за ${year}`, 'Реквізити для рахунка'].map((h) => (
                  <th key={h} className={th}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {companies.map((c) => {
                const lacks = missing(c)
                return (
                  <tr key={c.id} onDoubleClick={() => open(c)} {...rowPress(phone, () => undefined, () => open(c))} className="h-[69px] [&>td]:border-b [&>td]:px-3 [&>td]:align-middle hover:[&>td]:bg-accent/60">
                    <td className="m-w1">
                      <span className="flex min-w-0 flex-col">
                        <span className="flex min-w-0 items-center gap-1.5">
                          <button type="button" onClick={() => open(c)} className="cursor-pointer truncate border-none bg-transparent p-0 text-left text-sm leading-5 font-medium hover:underline">
                            {c.form === 'fop' ? `${FORM_LABEL.fop} ${c.name}` : `${FORM_LABEL.tov} «${c.name}»`}
                          </button>
                          {c.isDefault && <DefaultMark />}
                        </span>
                        {c.code && (
                          <span className="num truncate text-xs leading-4 text-muted-foreground">
                            {codeLabel(c.form)} {c.code}
                          </span>
                        )}
                      </span>
                    </td>
                    <td className="m-l2">{TAX_LABEL[c.tax]}</td>
                    <td className="m-r2">{c.vat ? 'Платник' : <span className="text-muted-foreground">Без ПДВ</span>}</td>
                    <td className="m-w3">
                      <IncomeBar income={income[c.id] ?? 0} limit={incomeLimit(c.tax, year)} />
                    </td>
                    <td className="m-w4 truncate" title={lacks.join(', ')}>
                      {lacks.length ? <span className="text-warning">Бракує: {lacks.join(', ')}</span> : isTestCompany(c) ? <span className="text-warning">Тестові</span> : 'Заповнено'}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <footer className="num flex h-12 flex-none items-center border-t px-4 text-[13px] text-muted-foreground">
          {companies.length} {plural(companies.length, ['компанія', 'компанії', 'компаній'])}
        </footer>
      </section>
    </>
  )
}
