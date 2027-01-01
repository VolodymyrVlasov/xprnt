import { ArrowLeft, ArrowRight, CircleAlert, ClipboardCopy, Copy, Plus, Send } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { toast } from 'sonner'

import { DateInput } from '@/components/shared/DateInput'
import { FormDialog } from '@/components/shared/FormDialog'
import { LeaveGuard } from '@/components/shared/LeaveGuard'
import { Segmented } from '@/components/shared/Segmented'
import { StateBlock } from '@/components/shared/StateBlock'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { attempt } from '@/features/money/form'
import { Card, Note } from '@/features/money/parts'
import { ApiError } from '@/lib/api'
import { now } from '@/lib/clock'
import { formatDate, formatPercent } from '@/lib/format'
import { usePageTitle } from '@/lib/usePageTitle'
import { cn } from '@/lib/utils'

import { useDistribution, useDraftSource, useFinanceChats, useFinanceWrites, useObligations, useSetup } from './api'
import { calculate } from './calc'
import { accountNames, CATEGORY_LABEL, chatText, dueAfter, isSalary, loanText, makeDraft, partnerNames, rowOf, sourcesText, standing, sumInput, sumText, waysOut, ymd } from './model'
import { AdminOnly, PATH, payingAccounts, PickOrNone, SumInput } from './parts'
import { PaymentDialog } from './PaymentDialog'
import type { Distribution, DistributionInput, FinanceSetup, Obligation, Partner, Payment, Payout, Remainder } from './types'

export const DistributionPage = () => (
  <AdminOnly>
    <Loader />
  </AdminOnly>
)

/** /analytics/finance/distribution/:id — a saved one, or «new» (?from= copies another one) */
function Loader() {
  const { id = 'new' } = useParams()
  const from = useSearchParams()[0].get('from')
  const isNew = id === 'new'
  const source = useDraftSource(from, isNew)
  const saved = useDistribution(isNew ? null : id)
  const setup = useSetup()
  const obligations = useObligations()
  const title = isNew ? 'Новий розрахунок' : saved.data ? `Розрахунок за ${formatDate(`${saved.data.input.date}T00:00:00`)}` : 'Розрахунок'
  usePageTitle(title)
  const failed = isNew ? source : [saved, setup, obligations].find((q) => q.isError)
  if (failed?.isError)
    return (
      <section className="flex flex-1 rounded-lg border bg-card">
        <StateBlock className="flex-1" tone="error" icon={<CircleAlert />} title={failed.error instanceof ApiError && failed.error.status === 404 ? 'Розрахунок не знайдено' : 'Не вдалося завантажити розрахунок'}>
          <Button variant="outline" asChild>
            <Link to={PATH.distribution}>
              <ArrowLeft />
              До розрахунків
            </Link>
          </Button>
        </StateBlock>
      </section>
    )
  if (isNew && source.data) return <NewOne key={from} {...source.data} />
  if (!isNew && saved.data && setup.data && obligations.data) return <Editor key={`${id}:${saved.data.version}`} saved={saved.data} start={saved.data.input} setup={setup.data} obligations={obligations.data} notes={[]} />
  return (
    <div className="flex flex-1 flex-col gap-4" aria-busy>
      <Skeleton className="h-9 w-full" />
      <Skeleton className="w-full flex-1" />
    </div>
  )
}

function NewOne({ setup, obligations, prev }: { setup: FinanceSetup; obligations: Obligation[]; prev: Distribution | null }) {
  const [draft] = useState(() => makeDraft({ setup, prev, obligations, date: ymd(now()) }))
  return <Editor saved={null} start={draft.input} setup={setup} obligations={obligations} notes={draft.notes} />
}

const BLANK: Omit<Payment, 'id'> = { title: '', amount: 0, category: 'other', payeeId: null, payerId: null, accountId: null, targetAccountId: null, paid: false, loan: null, note: '', obligationId: null, due: null }

function Editor({ saved, start, setup, obligations, notes }: { saved: Distribution | null; start: DistributionInput; setup: FinanceSetup; obligations: Obligation[]; notes: string[] }) {
  const go = useNavigate()
  const writes = useFinanceWrites()
  const [id] = useState(() => saved?.id ?? crypto.randomUUID())
  const [d, setD] = useState(start)
  const [busy, setBusy] = useState(false)
  const [editing, setEditing] = useState<{ p: Payment; isNew: boolean } | null>(null)
  const [sending, setSending] = useState(false)
  const passing = useRef(false)
  const r = useMemo(() => calculate(d), [d])
  const up = (p: Partial<DistributionInput>) => setD((v) => ({ ...v, ...p }))
  const changed = JSON.stringify(d) !== JSON.stringify(start)
  const dirty = !saved || changed
  const partner = partnerNames(d)
  const account = accountNames(d)
  // the partners and the accounts of that day, for the forms
  const partners: Partner[] = d.partners.map((p) => ({ ...p, accounts: d.accounts.filter((a) => a.partnerId === p.id) }))
  const today = ymd(now())
  // before the first balance is typed there is nothing to warn about
  const counted = d.accounts.some((a) => a.inTotal && a.balance !== null)
  const warnings = [...(!saved && d.date !== today ? ['Дата відрізняється від сьогоднішньої'] : []), ...notes, ...(counted ? r.warnings : [])]
  const errors = counted ? r.errors : ['Введіть баланси рахунків']
  const ways = counted ? waysOut(d, r, obligations) : []

  const save = async (close: boolean) => {
    setBusy(true)
    await attempt('Не збережено')(writes.save(id, saved?.version ?? 0, d), () => {
      toast.success('Розрахунок збережено')
      passing.current = true
      if (close) void go(PATH.distribution)
      else if (!saved) void go(`${PATH.distribution}/${id}`, { replace: true })
    })
    setBusy(false)
  }
  const copy = () => navigator.clipboard.writeText(chatText(d, r)).then(() => toast.success('Текст скопійовано'), () => toast.error('Не вдалося скопіювати'))
  const send = () => {
    if (!saved || dirty) return void toast.info('Спершу збережіть розрахунок')
    if (!setup.chatId) return void toast.info('Чат ще не вибрано', { action: { label: 'Вибрати', onClick: () => void go(PATH.partners) } })
    setSending(true)
  }
  const put = (p: Payment) => up({ payments: d.payments.some((x) => x.id === p.id) ? d.payments.map((x) => (x.id === p.id ? p : x)) : [...d.payments, p] })
  const change = (p: Payment, x: Partial<Payment>) => put({ ...p, ...x })
  const free = obligations.flatMap((o) => {
    const now = o.active && !d.payments.some((p) => p.obligationId === o.id) ? standing(o) : null
    return now ? [{ o, loan: now.loan }] : []
  })

  return (
    <>
      <div className="flex min-h-9 flex-none flex-wrap items-center gap-2">
        <Button className="w-[176px]" disabled={busy || errors.length > 0 || (!dirty && Boolean(saved))} title={errors[0]} onClick={() => void save(true)}>
          Зберегти і закрити
        </Button>
        <Button variant="outline" disabled={busy || errors.length > 0 || !dirty} title={errors[0]} onClick={() => void save(false)}>
          Зберегти
        </Button>
        <Button variant="outline" onClick={() => void go(PATH.distribution)}>
          Скасувати
        </Button>
        <div className="w-[150px]">
          <DateInput ariaLabel="Дата розрахунку" value={d.date} onChange={(date) => date && up({ date })} />
        </div>
        {saved && (
          <Button variant="ghost" size="icon" aria-label="Дублювати" title="Дублювати" disabled={!saved} onClick={() => void go(`${PATH.distribution}/new?from=${id}`)}>
            <Copy />
          </Button>
        )}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={() => void copy()}>
            <ClipboardCopy />
            Скопіювати текст
          </Button>
          <Button variant="outline" onClick={send}>
            <Send />
            Відправити в чат
          </Button>
        </div>
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_372px] gap-4 phone:flex-none phone:grid-cols-1">
        <div className="flex min-h-0 flex-col gap-4 overflow-auto phone:overflow-visible">
          <Card title="Рахунки">
            <div className="grid grid-cols-2 phone:grid-cols-1">
              {partners.map((p) => (
                <div key={p.id} className="flex min-w-0 flex-col gap-2 p-4 odd:border-r phone:border-b phone:odd:border-r-0 phone:last:border-b-0">
                  <div className="num grid grid-cols-[minmax(0,1fr)_112px_84px] items-baseline gap-2 text-xs text-muted-foreground">
                    <b className="truncate text-sm font-semibold text-foreground">{p.name}</b>
                    <span className="text-right">Баланс</span>
                    <span className="text-right">Після оплат</span>
                  </div>
                  {d.accounts
                    .filter((a) => a.partnerId === p.id)
                    .map((a) => {
                      const minus = counted && r.minus.includes(a.id)
                      return (
                        <div key={a.id} className={cn('num grid grid-cols-[minmax(0,1fr)_112px_84px] items-center gap-2 rounded-md text-[13px]', minus && 'bg-destructive-soft text-destructive')}>
                          <span className="min-w-0">
                            <span className="block truncate" title={a.name}>
                              {a.name}
                            </span>
                            {(a.isReserve || !a.inTotal) && <span className="block truncate text-xs leading-4 text-muted-foreground">{a.isReserve ? (a.inTotal ? 'резерв, узято в розрахунок' : 'резерв') : 'не в сумі'}</span>}
                          </span>
                          <SumInput className="pr-7 pl-2" label={`Баланс ${p.name} ${a.name}`} invalid={minus} value={a.balance} onChange={(balance) => up({ accounts: d.accounts.map((x) => (x.id === a.id ? { ...x, balance } : x)) })} />
                          <span className={cn('text-right whitespace-nowrap', !minus && 'text-muted-foreground')}>{sumText(r.after[a.id])}</span>
                        </div>
                      )
                    })}
                </div>
              ))}
            </div>
          </Card>

          <Card
            title="Платежі"
            actions={
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="sm" className="-mr-2">
                    <Plus />
                    Додати
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="max-h-[320px] overflow-y-auto">
                  <DropdownMenuItem onSelect={() => setEditing({ p: { ...BLANK, id: crypto.randomUUID() }, isNew: true })}>Новий платіж</DropdownMenuItem>
                  {free.length > 0 && <DropdownMenuSeparator />}
                  {free.map(({ o, loan }) => (
                    <DropdownMenuItem key={o.id} onSelect={() => put(rowOf(o, loan, dueAfter(o, o.last?.due ?? null) ?? d.date))}>
                      {o.title}
                      <span className="num ml-auto pl-4 text-muted-foreground">{sumText(o.amount)}</span>
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            }
          >
            <div className="num text-[13px]">
              <div className={cn(ROW, 'h-9 border-b text-xs font-medium text-muted-foreground phone:hidden')}>
                <span>Платіж</span>
                <span className="text-right">Сума</span>
                <span>Хто платить</span>
                <span>Рахунок</span>
                <span title="Уже оплачено">Оплачено</span>
              </div>
              {d.payments.length === 0 && <p className="m-0 px-4 py-6 text-center text-muted-foreground">Платежів ще немає</p>}
              {[true, false].map((salary) => {
                const rows = d.payments.filter((p) => isSalary(p) === salary)
                if (!rows.length) return null
                const of = (p: Payment) => r.payments[d.payments.indexOf(p)]
                return (
                  <section key={String(salary)} aria-label={salary ? 'Зарплати' : 'Інші платежі'}>
                    <div className="flex h-9 items-center justify-between border-b bg-muted/50 px-4 text-xs font-medium text-muted-foreground">
                      <span>{salary ? 'Зарплати' : 'Інші платежі'}</span>
                      <span>{sumText(rows.reduce((n, p) => n + Math.round(of(p).amount * 100), 0) / 100)}</span>
                    </div>
                    {rows.map((p) => (
                      <PaymentRow key={p.id} p={p} d={d} r={counted ? of(p) : { ...of(p), missing: 0 }} partners={partners} onOpen={() => setEditing({ p, isNew: false })} onChange={(x) => change(p, x)} />
                    ))}
                  </section>
                )
              })}
            </div>
          </Card>

          <Card title="Виплати партнерам">
            {d.payouts.map((p, i) => (
              <PayoutRow key={p.partnerId} p={p} name={partner(p.partnerId)} share={d.partners.find((x) => x.id === p.partnerId)?.share ?? 0} amount={r.payouts[i].amount} from={sourcesText(d, r.payouts[i].sources, sumInput)} onChange={(x) => up({ payouts: d.payouts.map((y) => (y === p ? { ...y, ...x } : y)) })} />
            ))}
            <RestRow value={d.remainder} payments={d.payments.filter((p) => !p.paid && p.loan)} onChange={(remainder) => up({ remainder })} />
          </Card>
        </div>

        <div className="flex min-h-0 flex-col gap-4 overflow-auto phone:overflow-visible">
          {(errors.length > 0 || warnings.length > 0) && (
            <div className="flex flex-none flex-col gap-2">
              {errors.map((t) => (
                <Note key={t} tone={counted ? 'bad' : 'warn'}>
                  {t}
                </Note>
              ))}
              {counted && r.reserve && (
                <Note tone={r.reserve.covers ? 'ok' : 'warn'}>
                  Резерв {sumText(r.reserve.amount)} {r.reserve.covers ? 'покриває дефіцит' : 'не покриває дефіцит'}
                </Note>
              )}
              {ways.map((w) => (
                <Button key={w.id} variant="outline" className="num h-auto min-h-9 justify-start py-1.5 text-left whitespace-normal" onClick={() => setD(w.apply)}>
                  {w.text}
                </Button>
              ))}
              {warnings.map((t) => (
                <Note key={t} tone="warn">
                  {t}
                </Note>
              ))}
            </div>
          )}
          <Card title="Підсумок">
            <dl className="num m-0 grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-2 p-4 text-[13px] [&>dd]:m-0 [&>dd]:text-right [&>dd]:font-medium [&>dt]:text-muted-foreground">
              <dt>Загалом на рахунках</dt>
              <dd>{sumText(r.total)}</dd>
              <dt>Платежі</dt>
              <dd>{sumText(r.fixed)}</dd>
              <dt>Вільні кошти</dt>
              <dd className={counted && r.free < 0 ? 'text-destructive' : undefined}>{sumText(r.free)}</dd>
              <dt>Виплати партнерам</dt>
              <dd>{sumText(r.payouts.reduce((n, p) => n + Math.round(p.amount * 100), 0) / 100)}</dd>
              <dt className="text-sm font-semibold text-foreground!">Залишок</dt>
              <dd className="text-sm font-semibold!">{sumText(r.rest)}</dd>
              {r.rest > 0 && <dd className="col-span-2 text-left! text-xs font-normal! text-muted-foreground">{[r.left.map((x) => account(x.accountId)).join(', '), d.remainder.kind === 'reserve' && d.remainder.label && `відкладено на ${d.remainder.label}`].filter(Boolean).join(' · ')}</dd>}
            </dl>
          </Card>
          <Card title="Перекази">
            <div className="num flex flex-col">
              {!r.transfers.length && !r.internal.length && <p className="m-0 p-4 text-[13px] text-muted-foreground">Переказувати нічого не треба</p>}
              {r.transfers.map((t) => (
                <div key={`${t.from}${t.to}`} className="flex flex-col gap-1 border-b p-4 last:border-b-0">
                  <span className="flex items-center gap-2 text-sm font-medium">
                    {partner(t.from)}
                    <ArrowRight className="size-4 text-muted-foreground" />
                    {partner(t.to)}
                  </span>
                  <span className="text-[26px] leading-8 font-semibold whitespace-nowrap">{sumText(t.amount)}</span>
                  {t.lines.map((l) => (
                    <span key={`${l.accountId}${l.toAccountId}`} className="flex justify-between gap-3 text-[13px] text-muted-foreground">
                      <span className="truncate">
                        з «{d.accounts.find((a) => a.id === l.accountId)?.name}»{l.toAccountId && ` на «${d.accounts.find((a) => a.id === l.toAccountId)?.name}»`}
                      </span>
                      {sumText(l.amount)}
                    </span>
                  ))}
                </div>
              ))}
              {r.internal.map((t) => (
                <div key={`${t.from}${t.to}`} className="flex flex-col gap-1 border-b p-4 last:border-b-0">
                  <span className="flex flex-wrap items-center gap-x-2 text-[13px] text-muted-foreground">
                    {partner(t.partnerId)}, між своїми: {d.accounts.find((a) => a.id === t.from)?.name}
                    <ArrowRight className="size-4" />
                    {d.accounts.find((a) => a.id === t.to)?.name}
                  </span>
                  <span className="text-[20px] leading-7 font-semibold whitespace-nowrap">{sumText(t.amount)}</span>
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>

      <LeaveGuard dirty={changed} passing={passing} name={saved ? 'Розрахунок' : 'Новий розрахунок'} />
      {editing && (
        <PaymentDialog
          payment={editing.p}
          isNew={editing.isNew}
          setup={setup}
          partners={partners}
          onClose={() => setEditing(null)}
          onDone={(p) => (put(p), setEditing(null))}
          onRemove={() => (up({ payments: d.payments.filter((x) => x.id !== editing.p.id) }), setEditing(null))}
        />
      )}
      {sending && saved && <SendDialog saved={saved} text={chatText(d, r)} chatId={setup.chatId} onClose={() => setSending(false)} />}
    </>
  )
}

const ROW = 'grid grid-cols-[minmax(0,1fr)_128px_148px_140px_64px] items-center gap-3 px-4'

function PaymentRow({ p, d, r, partners, onOpen, onChange }: { p: Payment; d: DistributionInput; r: ReturnType<typeof calculate>['payments'][number]; partners: Partner[]; onOpen: () => void; onChange: (x: Partial<Payment>) => void }) {
  const about = [!isSalary(p) && p.category !== 'other' && CATEGORY_LABEL[p.category], p.loan && `${loanText(p.loan)}${r.last ? ', останній' : ''}`, r.remaining !== null && `лишиться ${sumText(r.remaining)}`].filter(Boolean).join(' · ')
  const from = r.sources.length ? sourcesText(d, r.sources, sumInput) : ''
  const more = r.amount !== p.amount && `разом із залишком ${sumText(r.amount)}`
  return (
    <div className={cn(ROW, 'min-h-14 border-b py-2 last:border-b-0 phone:grid-cols-[minmax(0,1fr)_128px_24px]', r.missing > 0 && 'bg-destructive-soft')}>
      <button type="button" onClick={onOpen} className="min-w-0 cursor-pointer border-none bg-transparent p-0 text-left">
        <span className="block truncate text-sm font-medium hover:underline">{p.title}</span>
        {about && <span className="block text-xs leading-4 text-muted-foreground">{about}</span>}
        {from && (
          <span className="block text-xs leading-4 text-muted-foreground">{from}</span>
        )}
        {more && <span className="block text-xs leading-4 text-primary">{more}</span>}
        {r.missing > 0 && <span className="block truncate text-xs leading-4 text-destructive">бракує {sumText(r.missing)}</span>}
      </button>
      <SumInput label={`Сума: ${p.title}`} value={p.amount} onChange={(n) => onChange({ amount: n ?? 0 })} />
      <div className="phone:hidden">
        <PickOrNone bare label={`Хто платить: ${p.title}`} value={p.payerId} options={partners.map((x) => ({ value: x.id, label: x.name }))} onPick={(payerId) => onChange({ payerId, accountId: null })} />
      </div>
      <div className="phone:hidden">
        <PickOrNone bare label={`Рахунок: ${p.title}`} none="Будь-який" disabled={!p.payerId} value={p.accountId} options={payingAccounts(partners, p.payerId)} onPick={(accountId) => onChange({ accountId })} />
      </div>
      <Checkbox className="justify-self-center" aria-label={`Уже оплачено: ${p.title}`} title="Уже оплачено" checked={p.paid} onCheckedChange={(v) => onChange({ paid: v === true })} />
    </div>
  )
}

function PayoutRow({ p, name, share, amount, from, onChange }: { p: Payout; name: string; share: number; amount: number; from: string; onChange: (x: Partial<Payout>) => void }) {
  return (
    <div className="num grid min-h-14 grid-cols-[minmax(0,1fr)_auto_128px] items-center gap-3 border-b px-4 py-2 text-[13px] phone:grid-cols-[minmax(0,1fr)_128px]">
      <span className="min-w-0">
        <span className="block truncate text-sm font-medium">{name}</span>
        <span className="block text-xs leading-4 text-muted-foreground">{[formatPercent(share, Number.isInteger(share) ? 0 : 2), from].filter(Boolean).join(' · ')}</span>
      </span>
      <Segmented ariaLabel={`Виплата ${name}`} className="phone:order-3 phone:col-span-2 phone:justify-self-start" value={p.mode} onChange={(mode) => onChange({ mode, ...(mode === 'fixed' && { amount }) })} options={[{ value: 'auto', label: 'За часткою' }, { value: 'fixed', label: 'Сума вручну' }]} />
      {p.mode === 'fixed' ? <SumInput label={`Виплата ${name}, сума`} value={p.amount} onChange={(n) => onChange({ amount: n ?? 0 })} /> : <b className="pr-3 text-right text-sm font-semibold">{sumText(amount)}</b>}
    </div>
  )
}

function RestRow({ value, payments, onChange }: { value: Remainder; payments: Payment[]; onChange: (r: Remainder) => void }) {
  return (
    <div className="flex min-h-14 flex-wrap items-center gap-3 px-4 py-2 text-[13px]">
      <span className="flex-1 text-sm font-medium">Залишок</span>
      <Segmented
        ariaLabel="Що робити із залишком"
        value={value.kind}
        onChange={(kind) => onChange({ kind, paymentId: kind === 'loan' ? ((payments.find((p) => p.category === 'loan') ?? payments[0])?.id ?? null) : null, label: kind === 'reserve' ? value.label : '' })}
        options={[{ value: 'keep', label: 'Лишити' }, { value: 'loan', label: 'На кредит' }, { value: 'reserve', label: 'Відкласти' }]}
      />
      {value.kind === 'loan' && (
        <div className="w-[220px] phone:w-full">
          <PickOrNone bare label="Кредит" none="Виберіть кредит" value={value.paymentId} options={payments.map((p) => ({ value: p.id, label: p.title }))} onPick={(paymentId) => onChange({ ...value, paymentId })} />
        </div>
      )}
      {value.kind === 'reserve' && (
        <Field label="На що" className="w-[220px] phone:w-full">
          <Input aria-label="На що відкласти" maxLength={120} value={value.label} onChange={(e) => onChange({ ...value, label: e.target.value })} />
        </Field>
      )}
    </div>
  )
}

function SendDialog({ saved, text, chatId, onClose }: { saved: Distribution; text: string; chatId: string; onClose: () => void }) {
  const writes = useFinanceWrites()
  const chats = useFinanceChats().data
  const name = chats?.groups.find((g) => g.id === chatId)?.name
  return (
    <FormDialog
      title={`Відправити в чат${name ? ` «${name}»` : ''}`}
      description={saved.sentAt ? `Уже надіслано ${formatDate(saved.sentAt)}` : undefined}
      onClose={onClose}
      action={{ label: 'Відправити', icon: <Send />, disabled: !chats?.connected, run: () => attempt('Не надіслано')(writes.send(saved.id, text), () => (onClose(), toast.success('Надіслано в чат'))) }}
    >
      {chats && !chats.connected && <Note tone="bad">Telegram не підключено в «Модулях»</Note>}
      <pre className="m-0 max-h-[50dvh] overflow-auto rounded-md border bg-muted/50 p-3 font-sans text-[13px] leading-5 whitespace-pre-wrap">{text}</pre>
    </FormDialog>
  )
}
