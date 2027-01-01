import { CircleAlert, Plus, RefreshCw } from 'lucide-react'
import { useNavigate } from 'react-router'

import { StateBlock } from '@/components/shared/StateBlock'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { plural } from '@/lib/format'
import { formatPhone } from '@/lib/phone'
import { rowPress } from '@/lib/rowPress'
import { usePhone } from '@/lib/usePhone'

import { useBranchList } from './api'
import { fullAddress, hoursText, lunchText } from './model'
import { chooseBranch } from './scope'

const th = 'sticky top-0 z-[1] h-10 border-b bg-muted px-3 text-left text-[13px] leading-[18px] font-medium whitespace-nowrap text-muted-foreground'

/** Система → Філії (Branch-List). */
export function BranchesPage() {
  const navigate = useNavigate()
  const phone = usePhone()
  const q = useBranchList()
  if (q.isError)
    return (
      <section className="flex flex-1 rounded-lg border bg-card">
        <StateBlock className="flex-1" tone="error" icon={<CircleAlert />} title="Не вдалося завантажити філії">
          <Button onClick={() => void q.refetch()}>
            <RefreshCw />
            Спробувати ще раз
          </Button>
        </StateBlock>
      </section>
    )
  if (!q.data) return <Skeleton className="h-[360px] rounded-lg" />
  const multi = q.data.length > 1
  // the count opens the section of this branch
  const count = (id: string, n: number, path: string, label: string) => (
    <button
      type="button"
      aria-label={label}
      onClick={() => {
        chooseBranch(id)
        navigate(path)
      }}
      className="num cursor-pointer border-none bg-transparent p-0 text-[13px] font-medium text-primary hover:underline"
    >
      {n}
    </button>
  )
  return (
    <>
      <div className="flex min-h-9 items-center gap-2">
        <Button size="main" onClick={() => navigate('/system/branches/new')}>
          <Plus />
          Додати філію
        </Button>
      </div>
      <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border bg-card">
        <div className="min-h-0 flex-1 overflow-auto">
          <table className="tbl mob-list w-full table-fixed border-collapse text-[13px]">
            <colgroup>
              <col />
              <col style={{ width: 190 }} />
              <col style={{ width: 160 }} />
              <col style={{ width: 170 }} />
              <col style={{ width: 200 }} />
              {multi && <col style={{ width: 110 }} />}
              {multi && <col style={{ width: 110 }} />}
            </colgroup>
            <thead>
              <tr>
                {['Філія', 'Робочі години', 'Телефон', 'Месенджери', 'Призначення', ...(multi ? ['Працівники', 'Обладнання'] : [])].map((h) => (
                  <th key={h} className={th}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {q.data.map((b) => {
                const open = () => navigate(`/system/branches/${b.id}`)
                const lunch = lunchText(b.hours)
                return (
                  <tr key={b.id} onDoubleClick={open} {...rowPress(phone, () => undefined, open)} className="h-[53px] [&>td]:border-b [&>td]:px-3 [&>td]:align-middle hover:[&>td]:bg-accent/60">
                    <td className="m-w1">
                      <span className="flex min-w-0 flex-col">
                        <button type="button" onClick={open} className="cursor-pointer truncate self-start border-none bg-transparent p-0 text-left text-sm leading-5 font-medium hover:underline">
                          {b.name}
                        </button>
                        <span className="truncate text-xs leading-4 text-muted-foreground">{fullAddress(b)}</span>
                      </span>
                    </td>
                    <td className="num m-l2 m-one">
                      {hoursText(b.hours)}{' '}
                      {lunch && <div className="text-xs leading-4 text-muted-foreground">обід {lunch}</div>}
                    </td>
                    <td className="num m-r2">{formatPhone(b.phone) || '—'}</td>
                    <td className="num">{formatPhone(b.messengerPhone) || '—'}</td>
                    <td className="m-w3">{[b.workshop && 'Цех', b.pickup && 'Видача замовлень'].filter(Boolean).join(' · ') || '—'}</td>
                    {multi && <td>{count(b.id, b.employees, '/system/employees', `Працівники: ${b.name}`)}</td>}
                    {multi && <td>{count(b.id, b.equipment, '/workshop/equipment', `Обладнання: ${b.name}`)}</td>}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <footer className="num flex h-12 flex-none items-center border-t px-4 text-[13px] text-muted-foreground">
          {q.data.length} {plural(q.data.length, ['філія', 'філії', 'філій'])}
        </footer>
      </section>
    </>
  )
}
