import { ArrowLeft, Ban, Check, CircleAlert, Download, FileText, Pencil, Printer, RotateCcw, Send, Trash2, Undo2, Upload } from 'lucide-react'
import { useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { toast } from 'sonner'

import { DateInput } from '@/components/shared/DateInput'
import { DocActions } from '@/components/shared/DocActions'
import { HistorySheet } from '@/components/shared/HistorySheet'
import { LeaveGuard } from '@/components/shared/LeaveGuard'
import { StateBlock } from '@/components/shared/StateBlock'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { attempt } from '@/features/money/form'
import { Card } from '@/features/money/parts'
import { Pick } from '@/features/settings/Pick'
import { useDraft } from '@/features/settings/useDraft'
import { ApiError } from '@/lib/api'
import { formatDate, formatMoney } from '@/lib/format'
import { usePageTitle } from '@/lib/usePageTitle'
import { cn } from '@/lib/utils'

import { downloadFile, uploadFile, useContract, useContractHistory, useContractWrites } from './api'
import { AmendDialog, DeleteDraftDialog, EndDialog, SendDialog, SignDialog } from './dialogs'
import { CHANNEL_LABEL, docName, END_REASON, PAY_LABEL, paySub, termsError } from './model'
import { BuyerSelect, ContractBadge, FilePicker, Paper, SellerPick, Steps, SwitchRow, TermsFields, Warning } from './parts'
import type { ContractFile, ContractPatch, ContractView, Problem } from './types'
import { usePaperPrint } from './usePaperPrint'

/** «Договір № …» (/clients/contracts/:id; Contr-Draft, Contr-Signed) */
export function ContractPage() {
  const { id = '' } = useParams()
  const q = useContract(id)
  usePageTitle(q.data ? `Договір № ${q.data.number}` : 'Договір')
  if (q.isError)
    return (
      <section className="mt-2 rounded-lg border bg-card">
        <StateBlock className="min-h-[420px]" tone="error" icon={<CircleAlert />} title={q.error instanceof ApiError && q.error.status === 404 ? 'Договір не знайдено' : 'Не вдалося завантажити договір'}>
          <Button variant="outline" asChild>
            <Link to="/clients/contracts">
              <ArrowLeft />
              До договорів
            </Link>
          </Button>
        </StateBlock>
      </section>
    )
  if (!q.data)
    return (
      <div className="flex flex-1 flex-col gap-4" aria-busy>
        <Skeleton className="h-9 w-full" />
        <Skeleton className="w-full flex-1" />
      </div>
    )
  return <ContractDocument key={q.data.id} c={q.data} />
}

const formOf = (c: ContractView) => ({ buyerId: c.buyerId, buyerName: c.buyerName, signer: c.signer, sellerId: c.sellerId, number: c.number, date: c.date, terms: c.ownTerms, prolong: c.prolong })
type Form = ReturnType<typeof formOf>
type DialogKind = 'send' | 'sign' | 'amend' | 'end' | 'delete'

function ContractDocument({ c }: { c: ContractView }) {
  const go = useNavigate()
  const writes = useContractWrites()
  const [dialog, setDialog] = useState<DialogKind | null>(null)
  const [history, setHistory] = useState(false)
  const [busy, setBusy] = useState(false)
  // an addendum is sent and signed the same way: the page shows one document of the contract at a time
  const [addendumId, setAddendumId] = useState<string | null>(null)
  const a = c.addenda.find((x) => x.id === addendumId)
  const doc = a ?? c
  const events = useContractHistory(history ? c.id : null)
  const form = useDraft<Form>(formOf(c))
  const passing = useRef(false)
  const { box, print } = usePaperPrint(docName(c, a))
  const close = () => setDialog(null)
  const act = async <T,>(failed: string, p: Promise<T>, done: (r: T) => void) => {
    setBusy(true)
    await attempt(failed)(p, done)
    setBusy(false)
  }
  const draft = c.state === 'draft'
  const value = form.value!
  const wrong = termsError(value.terms, value.date) ?? (/^\d+\/\d{4}$/.test(value.number) ? null : 'Номер договору: 22/2026')
  const save = (stop: boolean) => {
    const { buyerName: _, ...patch } = value
    return act('Не збережено', writes.patch(c.id, patch satisfies ContractPatch), () => {
      form.reset()
      toast.success('Збережено')
      if (!stop) return
      passing.current = true
      void go('/clients/contracts')
    })
  }
  const fill = (p: Problem) =>
    void go({ seller: `/system/companies/${c.sellerId}`, buyer: `/clients/${c.buyerKind}/${c.buyerId}`, office: '/system/settings/contracts', places: `/clients/contracts/${c.id}/text`, words: `/clients/contracts/${c.id}/text` }[p.kind])
  const attach = (f: File) =>
    act('Файл не додано', uploadFile(f).then((x) => writes.addFile(c.id, x)), () => toast.success('Файл додано', { description: f.name }))
  const icon = (label: string, node: React.ReactNode, run: () => void, disabled = false) => (
    <Button variant="ghost" size="icon" aria-label={label} title={label} disabled={disabled} onClick={run}>
      {node}
    </Button>
  )
  const running = c.state === 'signed' || c.state === 'soon'

  return (
    <>
      <div className="flex min-h-9 flex-none items-center gap-4">
        <div className="flex flex-none items-center gap-2">
          {!a && draft && <DocActions dirty={form.dirty} canSave={!wrong} busy={busy} onSave={(stop) => void save(stop)} onClose={() => void go('/clients/contracts')} />}
          {doc.state === 'draft' && (
            <Button variant={!a && draft ? 'outline' : 'default'} size={!a && draft ? 'default' : 'main'} disabled={form.dirty || doc.problems.length > 0} title={form.dirty ? 'Спершу збережіть зміни' : doc.problems[0]?.text} onClick={() => setDialog('send')}>
              <Send />
              Надіслати на підпис
            </Button>
          )}
          {doc.state === 'sent' && (
            <>
              <Button size="main" onClick={() => setDialog('sign')}>
                <Check />
                Підписано
              </Button>
              <Button variant="outline" disabled={busy} onClick={() => void act('Не повернуто', writes.recall(c.id, a?.id), () => toast.success(`${docName(c, a)}: чернетка`))}>
                <Undo2 />
                Повернути в чернетку
              </Button>
            </>
          )}
          {!a && running && (
            <Button disabled={c.addenda.some((x) => x.state !== 'signed')} title={c.addenda.some((x) => x.state !== 'signed') ? 'Є непідписана додаткова угода' : undefined} onClick={() => setDialog('amend')}>
              <Pencil />
              Змінити умови
            </Button>
          )}
          {!a && c.state === 'ended' && <ContractBadge state="ended" />}
          {a && (
            <Button variant="ghost" onClick={() => setAddendumId(null)}>
              <ArrowLeft />
              До договору
            </Button>
          )}
        </div>
        <Steps state={doc.state} />
        <div className="flex flex-none items-center gap-1" role="group" aria-label="Дії з договором">
          {icon('Друкувати', <Printer />, () => print(), form.dirty)}
          {icon('Зберегти як PDF', <Download />, () => print(1, true), form.dirty)}
          {icon('Хронологія змін', <RotateCcw />, () => setHistory(true))}
          {doc.state === 'draft' && icon('Видалити чернетку', <Trash2 />, () => setDialog('delete'))}
          {!a && running && icon('Завершити договір', <Ban />, () => setDialog('end'), Boolean(c.end))}
        </div>
      </div>

      {doc.problems.length > 0 && (
        <div className="flex flex-none flex-col gap-2">
          {doc.problems.map((p) => (
            <Warning
              key={p.text}
              action={
                // the text of an addendum comes from its template
                a && (p.kind === 'places' || p.kind === 'words') ? null : (
                  <Button variant="outline" size="sm" onClick={() => fill(p)}>
                    Заповнити
                  </Button>
                )
              }
            >
              {p.text}
            </Warning>
          ))}
        </div>
      )}

      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_372px] phone:grid-cols-1 phone:flex-none gap-4">
        <section className="flex min-h-0 flex-col overflow-hidden rounded-lg border bg-card">
          <div className="flex h-10 flex-none items-center justify-between border-b bg-muted px-4">
            <h2 className="m-0 text-sm font-semibold">{a ? docName(c, a) : 'Текст договору'}</h2>
            {!a && draft && (
              <span className="-mr-2 flex">
                {c.ownText && (
                  <Button variant="ghost" size="icon-sm" aria-label="Повернути текст шаблону" title="Повернути текст шаблону" disabled={busy} onClick={() => void act('Не змінено', writes.patch(c.id, { sections: null }), () => toast.success('Повернуто текст шаблону'))}>
                    <Undo2 />
                  </Button>
                )}
                <Button variant="ghost" size="icon-sm" aria-label="Змінити текст" title="Змінити текст" onClick={() => void go(`/clients/contracts/${c.id}/text`)}>
                  <Pencil />
                </Button>
              </span>
            )}
          </div>
          <Paper sheet={doc.sheet} box={box} />
        </section>

        <div className="-mr-1 flex min-h-0 flex-col gap-4 overflow-auto pr-1">
          {draft ? <DraftForm c={c} value={value} up={form.up} error={wrong} /> : <Info c={c} />}
          {!draft && <Settlements c={c} />}
          {(!draft || c.files.length > 0) && (
            <Card
              title="Документи"
              actions={
                <FilePicker onPick={(f) => void attach(f)}>
                                      <Button variant="ghost" size="icon-sm" className="-mr-2" aria-label="Додати файл" title="Додати файл" disabled={busy}>
                      <Upload />
                    </Button>
                </FilePicker>
              }
            >
              <DocRow on={!a} title={`Договір № ${c.number}`} sub={signedText(c)} file={c.scan} onOpen={() => setAddendumId(null)} />
              {c.addenda.map((x) => (
                <DocRow key={x.id} on={x.id === a?.id} title={`Додаткова угода № ${x.number}`} sub={`${signedText(x)} · діє з ${formatDate(x.from)}`} file={x.scan} onOpen={() => setAddendumId(x.id)} />
              ))}
              {c.files.map((f) => (
                <DocRow key={f.id} title={f.name} file={f} />
              ))}
            </Card>
          )}
        </div>
      </div>

      <HistorySheet open={history} context={`Договір № ${c.number} · ${c.buyerName}`} events={events.data} failed={events.isError} onClose={() => setHistory(false)} />
      <LeaveGuard dirty={form.dirty} passing={passing} name={`Договір № ${c.number}`} />
      {dialog === 'send' && <SendDialog c={c} a={a} onPrint={() => print(2)} onClose={close} />}
      {dialog === 'sign' && <SignDialog c={c} a={a} onClose={close} />}
      {dialog === 'amend' && <AmendDialog c={c} onCreated={(v) => setAddendumId(v.addenda.at(-1)!.id)} onClose={close} />}
      {dialog === 'end' && <EndDialog c={c} onClose={close} />}
      {dialog === 'delete' && (
        <DeleteDraftDialog
          name={docName(c, a)}
          onClose={close}
          onDelete={async () => {
            if (a) return attempt('Не видалено')(writes.removeAddendum(c.id, a.id), () => (setAddendumId(null), close()))
            // leave first: the document is gone once the request is done
            passing.current = true
            void go('/clients/contracts')
            await attempt('Не видалено')(writes.remove(c.id), () => toast.success(`Договір № ${c.number} видалено`))
          }}
        />
      )}
    </>
  )
}

const signedText = (d: Pick<ContractView, 'signedAt' | 'sent'>) => (d.signedAt ? `підписано ${formatDate(d.signedAt)}` : d.sent ? `надіслано ${formatDate(d.sent.at)} · ${d.sent.channel === 'email' ? d.sent.email : CHANNEL_LABEL[d.sent.channel]}` : 'чернетка')

function DocRow({ on, title, sub, file, onOpen }: { on?: boolean; title: string; sub?: string; file: ContractFile | null; onOpen?: () => void }) {
  const text = (
    <>
      <FileText className="size-4 flex-none text-muted-foreground" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className={cn('num truncate', on && 'font-semibold')}>{title}</span>
        {sub && <span className="num truncate text-xs text-muted-foreground">{sub}</span>}
      </span>
    </>
  )
  return (
    <div className="flex min-h-12 items-center gap-2 border-b px-4 py-1.5 text-[13px] last:border-b-0">
      {onOpen ? (
        <button type="button" aria-current={on || undefined} onClick={onOpen} className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left hover:text-primary">
          {text}
        </button>
      ) : (
        <span className="flex min-w-0 flex-1 items-center gap-2.5">{text}</span>
      )}
      {file && (
        <Button variant="ghost" size="icon-sm" className="-mr-2" aria-label={`Завантажити ${file.name}`} title={`Завантажити ${file.name}`} onClick={() => void attempt('Файл не завантажено')(downloadFile(file), () => undefined)}>
          <Download />
        </Button>
      )}
    </div>
  )
}

function DraftForm({ c, value, up, error }: { c: ContractView; value: Form; up: (f: (v: Form) => Form) => void; error: string | null }) {
  const set = (p: Partial<Form>) => up((v) => ({ ...v, ...p }))
  const signers = [...new Set([value.signer, ...(value.buyerId === c.buyerId ? c.signers : [])].filter(Boolean))]
  return (
    <>
      <Card title="Сторони">
        <div className="flex flex-col gap-4 p-4">
          <BuyerSelect text={value.buyerName} onPick={(b) => set({ buyerId: b.id, buyerName: b.name, signer: b.id === c.buyerId ? c.signer : '' })} />
          {signers.length > 0 && <Pick label="Підписує покупець" value={value.signer} options={signers.map((s) => ({ value: s, label: s }))} onPick={(signer) => set({ signer })} />}
          <SellerPick value={value.sellerId} onChange={(sellerId) => set({ sellerId })} />
        </div>
      </Card>
      <Card title="Умови">
        <div className="flex flex-col gap-4 p-4">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Номер">
              <Input aria-label="Номер" value={value.number} onChange={(e) => set({ number: e.target.value.trim() })} />
            </Field>
            <Field label="Дата">
              <DateInput className="h-10" ariaLabel="Дата" value={value.date || null} onChange={(d) => d && set({ date: d })} />
            </Field>
          </div>
          <TermsFields value={value.terms} onChange={(terms) => set({ terms })} />
          <SwitchRow label="Продовжується щороку" checked={value.prolong} onChange={(prolong) => set({ prolong })} />
          {error && (
            <p role="alert" className="m-0 text-[13px] text-destructive">
              {error}
            </p>
          )}
        </div>
      </Card>
    </>
  )
}

function Info({ c }: { c: ContractView }) {
  const sub = paySub(c.terms.pay)
  return (
    <Card title="Умови">
      <dl className="m-0 grid grid-cols-[92px_minmax(0,1fr)] gap-x-3 gap-y-2.5 p-4 text-[13px] leading-5 [&>dd]:num [&>dd]:m-0 [&>dd]:font-medium [&>dt]:text-muted-foreground">
        <dt>Покупець</dt>
        <dd>
          <Link to={`/clients/${c.buyerKind}/${c.buyerId}`} className="text-primary no-underline hover:underline">
            {c.buyerName}
          </Link>
        </dd>
        <dt>Продавець</dt>
        <dd>{c.sellerName}</dd>
        <dt>Оплата</dt>
        <dd>
          {PAY_LABEL[c.terms.pay.kind]}
          {sub && <span className="block font-normal text-muted-foreground">{sub}</span>}
        </dd>
        <dt>Діє до</dt>
        <dd>
          {formatDate(c.end?.date ?? c.terms.until)}
          {c.end ? <span className="block font-normal text-muted-foreground">{END_REASON[c.end.reason]}</span> : c.prolong && ', продовжується щороку'}
        </dd>
      </dl>
    </Card>
  )
}

function Settlements({ c }: { c: ContractView }) {
  const { limit } = c.terms
  const limited = c.terms.pay.kind !== 'prepay' && limit > 0
  return (
    <Card title="Розрахунки">
      <div className="flex flex-col gap-2.5 border-b p-4 text-[13px] last:border-b-0">
        <div className="num flex justify-between gap-3">
          <span>Борг</span>
          <span className={cn('font-semibold', c.over && 'text-destructive')}>
            {formatMoney(c.debt)}
            {limited && ` з ${formatMoney(limit, 0)}`}
          </span>
        </div>
        {limited && (
          <span role="progressbar" aria-label="Борг від ліміту" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.round((c.debt / limit) * 100))} className="block h-1.5 overflow-hidden rounded-full bg-muted">
            <span className={cn('block h-full rounded-full', c.over ? 'bg-destructive' : 'bg-primary')} style={{ width: `${Math.min(100, (c.debt / limit) * 100)}%` }} />
          </span>
        )}
      </div>
      {c.settlements.map((s) => (
        <Link key={s.number} to={`/${s.merged ? 'super-orders' : 'orders'}/${encodeURIComponent(s.number)}`} className="flex min-h-12 items-center gap-2.5 border-b px-4 py-1.5 text-[13px] text-foreground no-underline last:border-b-0 hover:bg-accent/60">
          <FileText className="size-4 flex-none text-muted-foreground" />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="mono">{s.number}</span>
            <span className="num truncate text-xs text-muted-foreground">{s.text}</span>
          </span>
          <span className="num">{formatMoney(s.due)}</span>
        </Link>
      ))}
    </Card>
  )
}
