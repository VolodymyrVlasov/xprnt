import { Check, Pencil, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'

import { FormDialog } from '@/components/shared/FormDialog'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { BranchField } from '@/features/branches/BranchField'
import { useBranchScope } from '@/features/branches/scope'
import { Card, Chip } from '@/features/money/parts'
import { usePageTitle } from '@/lib/usePageTitle'

import { usePrintSettings, useSavePrint } from './api'
import { FORM_KEYS, FORMS, formsOf, MAX_COPIES, PAPER_LABEL, PAPER_SHORT, PAPERS, printerError, printError, suits } from './model'
import { Pick } from './Pick'
import { SaveBar, SettingsPage } from './SettingsShell'
import { HEAD, ROW } from './table'
import type { FormKey, FormPrint, Printer, PrintSettings } from './types'
import { useDraft } from './useDraft'

/** «Налаштування» → «Друк» (/system/settings/print, Set-Print, Set-Print-Printer) */
export function PrintSettingsPage() {
  usePageTitle('Налаштування: друк')
  const { showBranch, branches, home } = useBranchScope()
  const [picked, setPicked] = useState<string | null>(null)
  // with «Усі філії» the branch is chosen here; one draft — one branch
  const branchId = (showBranch && picked) || home
  return branchId && <BranchPrint key={branchId} branchId={branchId} choice={showBranch && <BranchField value={branchId} branches={branches} onChange={setPicked} className="w-64" />} />
}

function BranchPrint({ branchId, choice }: { branchId: string; choice: React.ReactNode }) {
  const saved = usePrintSettings(branchId).data
  const save = useSavePrint()
  const { value: s, dirty, up, reset } = useDraft(saved)
  const [edit, setEdit] = useState<Printer | null>(null)
  const setForm = (k: FormKey, p: Partial<FormPrint>) => up((v) => ({ ...v, forms: { ...v.forms, [k]: { ...v.forms[k], ...p } } }))
  const put = (p: Printer) => up((v) => ({ ...v, printers: v.printers.some((x) => x.id === p.id) ? v.printers.map((x) => (x.id === p.id ? p : x)) : [...v.printers, p] }))
  return (
    <SettingsPage tab="print" ready={Boolean(s)} bar={
        <div className="flex flex-none items-center gap-4">
          <SaveBar name="Друк" dirty={dirty} error={Boolean(s && printError(s))} save={() => save(s!)} reset={reset} />
          {choice}
        </div>
      }>
      {s && (
        <div className="grid flex-none grid-cols-[minmax(0,5fr)_minmax(0,7fr)] phone:grid-cols-1 items-start gap-4">
          <Card
            title="Принтери"
            actions={
              <Button size="sm" variant="outline" onClick={() => setEdit({ id: crypto.randomUUID(), name: '', papers: [] })}>
                <Plus />
                Додати
              </Button>
            }
          >
            <table className="tbl num w-full table-fixed border-collapse text-sm">
              <thead>
                <tr className={HEAD}>
                  <th>Назва</th>
                  <th className="w-40">Папір</th>
                  <th className="w-24" aria-label="Дії" />
                </tr>
              </thead>
              <tbody>
                {s.printers.map((p) => {
                  const used = formsOf(s, p.id)
                  return (
                    <tr key={p.id} className={`${ROW} [&>td]:h-[52px]`}>
                      <td className="truncate font-medium">{p.name}</td>
                      <td>{p.papers.map((x) => PAPER_SHORT[x]).join(', ')}</td>
                      <td className="text-right whitespace-nowrap">
                        <Button size="icon-sm" variant="ghost" aria-label={`Змінити: ${p.name}`} onClick={() => setEdit(p)}>
                          <Pencil />
                        </Button>
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          aria-label={`Видалити: ${p.name}`}
                          title={used.length ? `Вибраний для: ${used.map((k) => FORMS[k].label).join(', ')}` : undefined}
                          disabled={used.length > 0}
                          onClick={() => up((v) => ({ ...v, printers: v.printers.filter((x) => x.id !== p.id) }))}
                        >
                          <Trash2 />
                        </Button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </Card>
          <Forms s={s} onChange={setForm} />
        </div>
      )}
      {edit && s && <PrinterDialog printer={edit} s={s} onDone={(p) => (put(p), setEdit(null))} onClose={() => setEdit(null)} />}
    </SettingsPage>
  )
}

function Forms({ s, onChange }: { s: PrintSettings; onChange: (k: FormKey, p: Partial<FormPrint>) => void }) {
  return (
    <Card title="Форми" actions={<Chip className={s.agent ? 'bg-success-soft text-success' : 'bg-foreground/8 text-muted-foreground'}>{s.agent ? 'Програму друку підключено' : 'Програму друку не підключено'}</Chip>}>
      <table className="tbl num w-full table-fixed border-collapse text-sm">
        <thead>
          <tr className={HEAD}>
            <th>Форма</th>
            <th className="w-56">Принтер</th>
            <th className="w-20">Копій</th>
            <th className="w-24 text-center!">Без вікна</th>
          </tr>
        </thead>
        <tbody>
          {FORM_KEYS.map((k) => {
            const { label, papers, auto } = FORMS[k]
            const f = s.forms[k]
            return (
              <tr key={k} className={`${ROW} [&>td]:h-[58px]`}>
                <td>
                  <span className="block leading-[18px] font-medium">{label}</span>
                  <span className="block text-xs leading-4 text-muted-foreground">{papers.map((p) => PAPER_SHORT[p]).join(', ')}</span>
                </td>
                <td>
                  <Pick bare label={`Принтер: ${label}`} value={f.printerId ?? ''} options={s.printers.filter((p) => suits(p, k)).map((p) => ({ value: p.id, label: p.name }))} onPick={(printerId) => onChange(k, { printerId })} />
                </td>
                <td>
                  <Input
                    inputMode="numeric"
                    aria-label={`Копій: ${label}`}
                    aria-invalid={!f.copies || undefined}
                    className="num w-14 text-center"
                    value={f.copies || ''}
                    onChange={(e) => {
                      const n = Number(e.target.value.replace(/\D/g, ''))
                      if (n <= MAX_COPIES) onChange(k, { copies: n })
                    }}
                  />
                </td>
                <td className="text-center">
                  {auto ? <Switch aria-label={`Без вікна: ${label}`} checked={f.auto} disabled={!s.agent || !f.printerId} onCheckedChange={(v) => onChange(k, { auto: v })} /> : <span className="text-muted-foreground">—</span>}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </Card>
  )
}

function PrinterDialog({ printer, s, onDone, onClose }: { printer: Printer; s: PrintSettings; onDone: (p: Printer) => void; onClose: () => void }) {
  const [p, setP] = useState(printer)
  // the paper of a form that prints here cannot be taken away
  const lost = formsOf(s, p.id).find((k) => !suits(p, k))
  const twin = p.name.trim() && printerError({ ...p, papers: ['a4'] }, s.printers)
  return (
    <FormDialog title="Принтер" width={440} onClose={onClose} action={{ label: 'Готово', icon: <Check />, disabled: Boolean(lost || printerError(p, s.printers)), run: async () => onDone({ ...p, name: p.name.trim() }) }}>
      <Field label="Назва" error={twin || undefined}>
        <Input autoFocus aria-label="Назва" aria-invalid={Boolean(twin) || undefined} maxLength={60} value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} />
      </Field>
      <Field label="Папір" plain error={lost && `Тут друкується «${FORMS[lost].label}»`}>
        <div className="flex flex-col">
          {PAPERS.map((x) => (
            <label key={x} className="flex min-h-8 cursor-pointer items-center gap-2.5 text-sm">
              <Checkbox checked={p.papers.includes(x)} onCheckedChange={(on) => setP({ ...p, papers: PAPERS.filter((y) => (y === x ? on === true : p.papers.includes(y))) })} />
              {PAPER_LABEL[x]}
            </label>
          ))}
        </div>
      </Field>
    </FormDialog>
  )
}
