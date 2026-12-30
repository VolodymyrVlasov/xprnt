import { useQueryClient } from '@tanstack/react-query'
import { ArrowRight, Check, CircleAlert, LoaderCircle, Upload } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'

import { LeaveGuard } from '@/components/shared/LeaveGuard'
import { Segmented } from '@/components/shared/Segmented'
import { StateBlock } from '@/components/shared/StateBlock'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Skeleton } from '@/components/ui/skeleton'
import { useSources } from '@/features/constructor/api'
import type { SourceIndex } from '@/features/constructor/model/sources'
import { guessMapping, type Mapping, missingFields, rememberMapping, savedMapping } from '@/features/import/columns'
import { ColumnsStep } from '@/features/import/ColumnsStep'
import { dataOf, headersOf, type SheetFile, withCsv, withSheet } from '@/features/import/file'
import { type BadFile, download, FilesCard, isBad } from '@/features/import/FilesCard'
import { ImportSteps } from '@/features/import/ImportSteps'
import { ApiError } from '@/lib/api'
import { REAL_LAYOUTS } from '@/lib/env'

import { garmentKeys, importGarments, useGarmentTemplates } from '../api'
import type { GarmentTemplate } from '../types'
import { CheckStep } from './CheckStep'
import { check, type Draft, draftsOf, fieldsOf, type FileKind, guessKind, guessUnit, KIND_LABEL, pointsSample, sizesSample, type Unit } from './model'
import { ReportStep, type ReportRow } from './ReportStep'

const LIST = '/catalog/constructor/garments'

interface GarmentFile extends SheetFile {
  kind: FileKind
  mapping: Mapping
  unit: Unit
}
const section = (kind: FileKind) => `garments-${kind}`

/** what is in the file is guessed again after it is read in another way */
function recognise(f: SheetFile, ix: SourceIndex): GarmentFile {
  const headers = headersOf(f)
  const kind = guessKind(headers)
  const fields = fieldsOf(kind, ix)
  const mapping = savedMapping(section(kind), headers, fields) ?? guessMapping(headers, fields)
  return { ...f, kind, mapping, unit: guessUnit(headers, dataOf(f), mapping) }
}

/** /catalog/constructor/garments/import — Tpl-Import-1…4 */
export function GarmentImportPage() {
  const templates = useGarmentTemplates()
  const sources = useSources(!REAL_LAYOUTS)
  const navigate = useNavigate()
  if (templates.isError || sources.isError)
    return (
      <section className="rounded-lg border bg-card">
        <StateBlock className="min-h-[420px]" tone="error" icon={<CircleAlert />} title="Не вдалося завантажити лекала">
          <Button variant="outline" onClick={() => navigate(LIST)}>
            До переліку лекал
          </Button>
        </StateBlock>
      </section>
    )
  if (!templates.data || !sources.ix) return <Skeleton className="h-[420px]" />
  return <Wizard templates={templates.data} ix={sources.ix} />
}

function Wizard({ templates, ix }: { templates: GarmentTemplate[]; ix: SourceIndex }) {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const [step, setStep] = useState(0)
  const [files, setFiles] = useState<(GarmentFile | BadFile)[]>([])
  const [fileId, setFileId] = useState<string | null>(null)
  const [drafts, setDrafts] = useState<Draft[]>([])
  /** the ones a person has switched off */
  const [off, setOff] = useState<ReadonlySet<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const [report, setReport] = useState<{ rows: ReportRow[]; skipped: number } | null>(null)
  const leaving = useRef(false)

  const good = files.filter((f): f is GarmentFile => !isBad(f))
  const file = good.find((f) => f.id === fileId) ?? good[0]
  const checked = useMemo(() => check(drafts, templates, ix), [drafts, templates, ix])
  const chosen = checked.filter((c) => (c.state === 'new' || c.state === 'update') && !off.has(c.draft.key))

  const change = (id: string, f: (x: GarmentFile) => GarmentFile) => setFiles((all) => all.map((x) => (x.id === id && !isBad(x) ? f(x) : x)))
  const lacking = good.flatMap((f) => missingFields(f.mapping, fieldsOf(f.kind, ix)).map((m) => `${f.name}: немає колонки «${m.label}»`))

  const toCheck = () => {
    for (const f of good) rememberMapping(section(f.kind), headersOf(f), f.mapping)
    setDrafts(draftsOf(good.map((f) => ({ kind: f.kind, rows: dataOf(f), mapping: f.mapping, unit: f.unit })), templates, ix))
    setOff(new Set())
    setStep(2)
  }
  const save = async () => {
    setBusy(true)
    try {
      const saved = await importGarments({ items: chosen.map((c) => ({ ...(c.existing ? { id: c.existing.id } : {}), template: c.template })) })
      qc.setQueryData<GarmentTemplate[]>(garmentKeys.all, (all) => all && [...all.map((t) => saved.find((s) => s.id === t.id) ?? t), ...saved.filter((s) => !all.some((t) => t.id === s.id))])
      setReport({ rows: saved.map((template, i) => ({ template, created: chosen[i].state === 'new', sizes: chosen[i].draft.rows.length, estimated: chosen[i].estimated.size })), skipped: checked.length - chosen.length })
      setStep(4)
    } catch (e) {
      toast.error('Не вдалося імпортувати', { description: e instanceof ApiError ? e.detail : undefined })
    } finally {
      setBusy(false)
    }
  }
  const restart = () => {
    setFiles([])
    setDrafts([])
    setReport(null)
    setStep(0)
  }

  const broken = files.length - good.length
  return (
    <>
      <div className="flex min-h-9 flex-none items-center gap-2">
        {step === 0 && (
          <Button disabled={!good.length || broken > 0} title={broken ? 'Приберіть файл, який не вдалося прочитати' : undefined} onClick={() => setStep(1)}>
            <ArrowRight />
            Далі
          </Button>
        )}
        {step === 1 && (
          <Button disabled={lacking.length > 0} title={lacking[0]} onClick={toCheck}>
            <ArrowRight />
            Далі
          </Button>
        )}
        {step === 2 && (
          <Button disabled={busy || !chosen.length} onClick={() => void save()}>
            {busy ? <LoaderCircle className="animate-spin" /> : <Check />}
            Імпортувати {chosen.length || ''}
          </Button>
        )}
        {step === 4 && <Button onClick={() => navigate(LIST)}>До лекал</Button>}
        {step === 4 && (
          <Button variant="outline" onClick={restart}>
            <Upload />
            Новий імпорт
          </Button>
        )}
        {(step === 1 || step === 2) && (
          <Button variant="outline" disabled={busy} onClick={() => setStep(step - 1)}>
            Назад
          </Button>
        )}
        {step < 3 && (
          <Button variant="ghost" disabled={busy} onClick={() => navigate(LIST)}>
            Скасувати
          </Button>
        )}
        {step === 1 && good.length > 1 && file && <Segmented ariaLabel="Файл" value={file.id} onChange={setFileId} options={good.map((f) => ({ value: f.id, label: good.some((x) => x !== f && x.kind === f.kind) ? f.name : KIND_LABEL[f.kind] }))} />}
        <ImportSteps step={step} />
      </div>

      {step === 0 && (
        <FilesCard<GarmentFile>
          files={files}
          kindOf={(f) => KIND_LABEL[f.kind]}
          samples={[
            { label: 'Зразок: розміри', onClick: () => download('lekala-rozmiry.csv', sizesSample(templates[0], ix)) },
            { label: 'Зразок: точки', onClick: () => download('lekala-tochky.csv', pointsSample(templates[0])) },
          ]}
          onAdd={(added) => setFiles((all) => [...all, ...added.map((f) => (isBad(f) ? f : recognise(f, ix)))])}
          onRemove={(id) => setFiles((all) => all.filter((f) => f.id !== id))}
        />
      )}
      {step === 1 && file && (
        <ColumnsStep file={file} fields={fieldsOf(file.kind, ix)} mapping={file.mapping} fieldTitle="Поле лекала" onMapping={(mapping) => change(file.id, (f) => ({ ...f, mapping }))} onCsv={(csv) => change(file.id, (f) => recognise(withCsv(f, csv), ix))} onSheet={(i) => change(file.id, (f) => recognise(withSheet(f, i), ix))} onHeader={(header) => change(file.id, (f) => recognise({ ...f, header }, ix))}>
          {file.kind === 'sizes' && (
            <Field label="Одиниці у файлі" plain>
              <Segmented<Unit>
                ariaLabel="Одиниці у файлі"
                value={file.unit}
                onChange={(unit) => change(file.id, (f) => ({ ...f, unit }))}
                options={[
                  { value: 'cm', label: 'см' },
                  { value: 'mm', label: 'мм' },
                ]}
                className="flex h-10 [&>button]:h-9 [&>button]:flex-1 [&>button]:justify-center [&>button]:text-sm"
              />
            </Field>
          )}
        </ColumnsStep>
      )}
      {step === 2 && (
        <CheckStep
          checked={checked}
          off={off}
          ix={ix}
          onToggle={(keys, on) => setOff((s) => new Set(on ? [...s].filter((k) => !keys.includes(k)) : [...s, ...keys]))}
          onChange={(key, f) => setDrafts((all) => all.map((d) => (d.key === key ? f(d) : d)))}
        />
      )}
      {step === 4 && report && <ReportStep {...report} onOpen={(id, side) => navigate(`${LIST}/${id}?side=${side}`)} />}

      <LeaveGuard dirty={files.length > 0 && step < 3} passing={leaving} name="Імпорт лекал" />
    </>
  )
}
