import { CircleAlert, Landmark } from 'lucide-react'
import { Navigate } from 'react-router'

import { useRole } from '@/features/auth/authStore'
import { formatCurrency } from '@/features/companies/model'
import { useAccounts } from '@/features/money/api'
import { useOne } from '@/features/money/form'
import { BANK_LABEL } from '@/features/money/model'
import { type Column, JournalTable } from '@/features/money/parts'
import type { BankAccount } from '@/features/money/types'
import { formatMoney } from '@/lib/format'

import { BankTabs } from './BankPage'

type Col = 'company' | 'bank' | 'account' | 'in' | 'out' | 'balance'
const sum = (v: number | undefined) => (v === undefined ? '—' : formatMoney(v))
/** the hryvnia balance, beside it the money in currencies */
const Balance = ({ a }: { a: BankAccount }) => (
  <b className="font-semibold">{[sum(a.sums?.balance), ...(a.sums?.foreign ?? []).map((f) => formatCurrency(f.balance, f.currency))].join(' · ')}</b>
)
const COLS: Column<BankAccount, Col>[] = [
  { id: 'company', label: 'Компанія', m: 'm-l1', cell: (a) => <span className="block truncate">{a.company}</span> },
  { id: 'bank', label: 'Банк', m: 'm-l2', width: 160, cell: (a) => BANK_LABEL[a.bank] },
  { id: 'account', label: 'Рахунок', m: 'm-r2', width: 160, cell: (a) => a.account },
  { id: 'in', label: 'Надійшло сьогодні', m: 'm-w3 m-lab', width: 168, right: true, cell: (a) => sum(a.sums?.in) },
  { id: 'out', label: 'Списано сьогодні', m: 'm-w4 m-lab', width: 168, right: true, cell: (a) => sum(a.sums?.out) },
  { id: 'balance', label: 'Залишок', m: 'm-r1', width: 168, right: true, cell: (a) => <Balance a={a} /> },
]

/** «Банк» → «Рахунки» (/bank/accounts, Bank-Accounts): the balances are for the admin only */
export function AccountsPage() {
  const isAdmin = useRole() === 'admin'
  const q = useAccounts()
  const rows = q.data ?? []
  const { row, select } = useOne(rows, 'accounts')
  if (!isAdmin) return <Navigate to="/bank" replace />
  const total = rows.reduce((n, a) => n + (a.sums?.balance ?? 0), 0)
  return (
    <>
      <div className="flex min-h-9 flex-none items-center gap-2">
        <BankTabs value="accounts" />
      </div>
      <JournalTable
        cols={COLS}
        rows={rows}
        selected={row?.id ?? null}
        onSelect={select}
        phoneH={116}
        onOpen={() => undefined}
        loading={q.isPending}
        more={{ can: false, run: () => undefined }}
        empty={{ icon: q.isError ? <CircleAlert /> : <Landmark />, title: q.isError ? 'Не вдалося завантажити рахунки' : 'Рахунків ще не підключено' }}
      >
        <footer className="num flex h-12 flex-none items-center justify-between border-t px-4 text-sm">
          <span className="text-muted-foreground">Разом</span>
          <span className="text-base font-semibold">{formatMoney(total)}</span>
        </footer>
      </JournalTable>
    </>
  )
}
