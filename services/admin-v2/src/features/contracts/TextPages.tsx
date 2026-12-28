import { ArrowLeft, CircleAlert, Download, GitCompare, GripVertical, Plus, Printer, Save, Trash2, Upload } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { toast } from 'sonner'

import { DateInput } from '@/components/shared/DateInput'
import { FormDialog } from '@/components/shared/FormDialog'
import { LeaveGuard } from '@/components/shared/LeaveGuard'
import { StateBlock } from '@/components/shared/StateBlock'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { textareaClass } from '@/features/chats/view'
import { attempt } from '@/features/money/form'
import { ApiError } from '@/lib/api'
import { now } from '@/lib/clock'
import { usePageTitle } from '@/lib/usePageTitle'
import { moveItem, useSortableList } from '@/lib/useSortableList'
import { cn } from '@/lib/utils'

import { useContractTemplates, useContractWrites, useOfferRows, useText, useTextPreview } from './api'
import { dayOf, diffSections, fromClauses, places, toClauses, VAR_LABEL, VARS_OF } from './model'
import { Paper, Warning } from './parts'
import type { TextSection, TextView } from './types'
import { usePaperPrint } from './usePaperPrint'

type Kind = keyof typeof VARS_OF
interface Props {
  url: string
  kind: Kind
  title: string
  back: string
  backLabel: string
  /** the draft of the offer, which can be published */
  offerVersion?: number
}

export function OfferTextPage() {
  const version = useOfferRows().data?.find((r) => r.state === 'draft')?.version
  return <TextPage url="/offer/draft" kind="offer" title={version ? `Публічна оферта: версія ${version}` : 'Публічна оферта'} back="/system/settings/contracts" backLabel="До налаштувань" offerVersion={version} />
}
export function TemplateTextPage() {
  const { id = '' } = useParams()
  const t = useContractTemplates().data?.find((x) => x.id === id)
  return <TextPage url={`/contract-templates/${encodeURIComponent(id)}`} kind={t?.kind ?? 'contract'} title={`Шаблон: ${t?.name ?? '…'}`} back="/system/settings/contracts" backLabel="До налаштувань" />
}
export function ContractTextPage() {
  const { id = '' } = useParams()
  const url = `/contracts/${encodeURIComponent(id)}/text`
  const title = useText(url).data?.title
  return <TextPage url={url} kind="contract" title={title ? `${title}: текст` : 'Текст договору'} back={`/clients/contracts/${id}`} backLabel="До договору" />
}

function TextPage(p: Props) {
  const go = useNavigate()
  const q = useText(p.url)
  usePageTitle(p.title)
  if (q.isError)
    return (
      <section className="mt-2 rounded-lg border bg-card">
        <StateBlock className="min-h-[420px]" tone="error" icon={<CircleAlert />} title={q.error instanceof ApiError ? q.error.detail : 'Не вдалося завантажити текст'}>
          <Button variant="outline" onClick={() => void go(p.back)}>
            <ArrowLeft />
            {p.backLabel}
          </Button>
        </StateBlock>
      </section>
    )
  if (!q.data) return <Skeleton className="w-full flex-1" />
  return <Editor key={p.url} saved={q.data} {...p} />
}

/** a section while it is edited: the clauses are one text, an empty line starts a new clause */
interface Edited {
  id: string
  title: string
  text: string
}
const toEdited = (s: TextSection[]): Edited[] => s.map((x) => ({ id: x.id, title: x.title, text: fromClauses(x.clauses) }))
const toSections = (s: Edited[]): TextSection[] => s.map((x) => ({ id: x.id, title: x.title.trim(), clauses: toClauses(x.text) }))

function useLater<T>(value: T, ms: number): T {
  const [late, setLate] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setLate(value), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return late
}

/** sections · clauses · how it looks (Offer-Edit) */
function Editor({ saved, url, kind, title, back, backLabel, offerVersion }: Props & { saved: TextView }) {
  const go = useNavigate()
  const writes = useContractWrites()
  const [list, setList] = useState(() => toEdited(saved.sections))
  const [id, setId] = useState(list[0]?.id ?? '')
  const [busy, setBusy] = useState(false)
  const [dialog, setDialog] = useState<'publish' | 'compare' | null>(null)
  const passing = useRef(false)
  const area = useRef<HTMLTextAreaElement>(null)
  const place = useRef(-1)
  const sections = useMemo(() => toSections(list), [list])
  const dirty = useMemo(() => JSON.stringify(sections) !== JSON.stringify(saved.sections), [sections, saved])
  const preview = useTextPreview(url, useLater(dirty ? sections : null, 300)).data
  const view = dirty && preview ? preview : saved
  const { box, print } = usePaperPrint(title)
  const index = list.findIndex((s) => s.id === id)
  const current = list[index]
  const edit = (p: Partial<Edited>) => setList((l) => l.map((s) => (s.id === id ? { ...s, ...p } : s)))
  const nameless = list.some((s) => !s.title.trim() || !s.text.trim())
  const open = useMemo(() => places(sections), [sections])
  const sortable = useSortableList<string>({ ids: list.map((s) => s.id), onMove: (x, to) => setList((l) => moveItem(l, (s) => s.id === x, to)), label: (x) => list.find((s) => s.id === x)?.title ?? '' })

  const focusText = (from: number, to: number) =>
    requestAnimationFrame(() => {
      area.current?.focus()
      area.current?.setSelectionRange(from, to)
    })
  const insert = (v: string) => {
    const el = area.current
    if (!el || !current) return
    const at = el.selectionStart
    edit({ text: current.text.slice(0, at) + v + current.text.slice(el.selectionEnd) })
    focusText(at + v.length, at + v.length)
  }
  const nextPlace = () => {
    place.current = (place.current + 1) % open.length
    const p = open[place.current]
    const s = list[p.section]
    // the same words may stand twice in one section
    const nth = open.slice(0, place.current).filter((x) => x.section === p.section && x.text === p.text).length
    let at = -1
    for (let i = 0; i <= nth; i++) at = s.text.indexOf(p.text, at + 1)
    setId(s.id)
    if (at >= 0) focusText(at, at + p.text.length)
  }
  const add = () => {
    const s = { id: crypto.randomUUID(), title: '', text: '' }
    setList((l) => [...l, s])
    setId(s.id)
  }
  const remove = () => {
    setList((l) => l.filter((s) => s.id !== id))
    setId((list[index + 1] ?? list[index - 1]).id)
  }
  const save = async () => {
    setBusy(true)
    await attempt('Не збережено')(writes.saveText(url, sections), () => toast.success('Збережено'))
    setBusy(false)
  }

  return (
    <>
      <div className="flex min-h-9 flex-none items-center gap-2">
        {offerVersion !== undefined && (
          <Button disabled={dirty || saved.problems.length > 0} title={dirty ? 'Спершу збережіть зміни' : saved.problems[0]?.text} onClick={() => setDialog('publish')}>
            <Upload />
            Опублікувати
          </Button>
        )}
        <Button variant={offerVersion === undefined ? 'default' : 'outline'} disabled={!dirty || nameless || busy} title={nameless ? 'Є розділ без назви або тексту' : undefined} aria-busy={busy || undefined} onClick={() => void save()}>
          <Save />
          Зберегти
        </Button>
        <Button variant="ghost" onClick={() => void go(back)}>
          <ArrowLeft />
          {backLabel}
        </Button>
        <div className="ml-auto flex items-center gap-1">
          <Button variant="ghost" size="icon" aria-label="Друкувати" title="Друкувати" onClick={() => print()}>
            <Printer />
          </Button>
          <Button variant="ghost" size="icon" aria-label="Зберегти як PDF" title="Зберегти як PDF" onClick={() => print(1, true)}>
            <Download />
          </Button>
          {view.before && (
            <Button variant="ghost" size="icon" aria-label={`Порівняти з версією ${view.before.version}`} title={`Порівняти з версією ${view.before.version}`} onClick={() => setDialog('compare')}>
              <GitCompare />
            </Button>
          )}
        </div>
      </div>

      {view.problems.length > 0 && (
        <Warning
          action={
            open.length > 0 && (
              <Button variant="outline" size="sm" onClick={nextPlace}>
                Наступне місце
              </Button>
            )
          }
        >
          {view.problems.map((p) => p.text).join('. ')}
        </Warning>
      )}

      <div className="grid min-h-0 flex-1 grid-cols-[272px_minmax(0,1fr)_minmax(0,1fr)] phone:grid-cols-1 phone:flex-none gap-4">
        <Panel
          title="Розділи"
          action={
            <Button variant="ghost" size="icon-sm" className="-mr-2" aria-label="Додати розділ" title="Додати розділ" onClick={add}>
              <Plus />
            </Button>
          }
        >
          <ol className="m-0 min-h-0 flex-1 list-none overflow-auto p-0">
            {list.map((s, i) => (
              <li
                key={s.id}
                {...sortable.itemProps(s.id)}
                className={cn('flex min-h-10 items-center border-b text-[13px]', s.id === id && 'bg-accent font-semibold shadow-[inset_3px_0_0_var(--primary)]', sortable.isDragging(s.id) && 'opacity-50', sortable.isOver(s.id) && 'shadow-[inset_0_2px_0_var(--primary)]', sortable.isGrabbed(s.id) && 'bg-primary/10')}
              >
                <button type="button" {...sortable.handleProps(s.id)} className="cursor-grab p-2 pl-3 text-muted-foreground">
                  <GripVertical className="size-4" />
                </button>
                <button type="button" aria-current={s.id === id || undefined} onClick={() => setId(s.id)} className="flex min-h-10 min-w-0 flex-1 cursor-pointer items-center gap-2 py-1.5 pr-2 text-left">
                  <span className="num w-5 flex-none text-muted-foreground">{i + 1}</span>
                  <span className={cn('min-w-0 flex-1', !s.title && 'text-muted-foreground')}>{s.title || 'Без назви'}</span>
                  {open.some((p) => p.section === i) && (
                    <span title="Є незаповнене місце" className="flex-none rounded-sm bg-warning-soft px-1 text-xs text-warning">
                      […]
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ol>
          <span className="sr-only" role="status">
            {sortable.announce}
          </span>
        </Panel>

        <Panel
          title={current ? `Розділ ${index + 1}` : 'Розділ'}
          action={
            <Button variant="ghost" size="icon-sm" className="-mr-2" aria-label="Видалити розділ" title="Видалити розділ" disabled={list.length < 2} onClick={remove}>
              <Trash2 />
            </Button>
          }
        >
          {current && (
            <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto p-4">
              <Field label="Назва розділу">
                <Input aria-label="Назва розділу" value={current.title} onChange={(e) => edit({ title: e.target.value })} />
              </Field>
              <Field label="Пункти" className="flex min-h-[220px] flex-1 flex-col">
                <textarea ref={area} aria-label="Пункти" value={current.text} onChange={(e) => edit({ text: e.target.value })} className={cn(textareaClass, 'flex-1 resize-none leading-[22px]')} />
              </Field>
              <div role="group" aria-label="Вставити поле" className="flex flex-none flex-wrap gap-2">
                {VARS_OF[kind].map((v) => (
                  <Button key={v} variant="outline" size="sm" title={`{${v}}`} onClick={() => insert(`{${v}}`)}>
                    {VAR_LABEL[v]}
                  </Button>
                ))}
              </div>
            </div>
          )}
        </Panel>

        <Panel title="Вигляд">
          <Paper sheet={view.sheet} box={box} zoom={0.52} />
        </Panel>
      </div>

      <LeaveGuard dirty={dirty} passing={passing} name={title} />
      {dialog === 'publish' && <PublishDialog version={offerVersion!} onClose={() => setDialog(null)} />}
      {dialog === 'compare' && view.before && <CompareDialog version={view.before.version} before={view.before.sections} after={sections} onClose={() => setDialog(null)} />}
    </>
  )
}

function Panel({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-lg border bg-card">
      <div className="flex h-10 flex-none items-center justify-between border-b bg-muted px-4">
        <h2 className="m-0 text-sm font-semibold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  )
}

/** «Опублікувати версію …?» (Offer-Publish): only a text that a lawyer has checked */
function PublishDialog({ version, onClose }: { version: number; onClose: () => void }) {
  const go = useNavigate()
  const writes = useContractWrites()
  const today = dayOf(now())
  const [from, setFrom] = useState<string | null>(today)
  const [reviewedBy, setReviewedBy] = useState('')
  const [reviewed, setReviewed] = useState(false)
  const early = !from || from < today
  return (
    <FormDialog
      title={`Опублікувати версію ${version}?`}
      width={440}
      onClose={onClose}
      action={{
        label: 'Опублікувати',
        icon: <Upload />,
        disabled: early || !reviewed || !reviewedBy.trim(),
        run: () => attempt('Не опубліковано')(writes.publish({ from: from!, reviewedBy: reviewedBy.trim(), reviewed }), () => (toast.success(`Версію ${version} опубліковано`), void go('/system/settings/contracts'))),
      }}
    >
      <Field label="Діє з" error={from && early ? 'Від сьогодні або пізніше' : undefined}>
        <DateInput className="h-10" ariaLabel="Діє з" value={from} onChange={setFrom} invalid={early} />
      </Field>
      <Field label="Хто перевірив">
        <Input aria-label="Хто перевірив" value={reviewedBy} onChange={(e) => setReviewedBy(e.target.value)} />
      </Field>
      <label className="flex cursor-pointer items-center gap-2.5 text-sm">
        <Checkbox checked={reviewed} onCheckedChange={(v) => setReviewed(v === true)} />
        Текст перевірено юристом
      </label>
    </FormDialog>
  )
}

function CompareDialog({ version, before, after, onClose }: { version: number; before: TextSection[]; after: TextSection[]; onClose: () => void }) {
  const diff = diffSections(before, after)
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="flex max-h-[calc(100dvh-48px)] flex-col sm:max-w-[820px]" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>Зміни проти версії {version}</DialogTitle>
        </DialogHeader>
        <div className="flex min-h-0 flex-col gap-4 overflow-auto text-[13px] leading-5">
          {!diff.length && <p className="m-0 text-muted-foreground">Змін немає</p>}
          {diff.map((s, i) => (
            <section key={i} className="flex flex-col gap-1.5">
              <h3 className="m-0 text-sm font-semibold">{s.title}</h3>
              {s.lines.map((l, j) =>
                l.kind === 'removed' ? (
                  <del key={j} className="rounded-sm bg-destructive-soft px-2 py-1">
                    {l.text}
                  </del>
                ) : l.kind === 'added' ? (
                  <ins key={j} className="rounded-sm bg-success-soft px-2 py-1 no-underline">
                    {l.text}
                  </ins>
                ) : (
                  <p key={j} className="m-0 px-2 text-muted-foreground">
                    {l.text}
                  </p>
                ),
              )}
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  )
}
