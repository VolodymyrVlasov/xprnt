import { Download, FileSpreadsheet, X } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'

import { RightRail } from '@/components/shared/RightRail'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { useBranchScope } from '@/features/branches/scope'
import type { Period } from '@/features/dashboard/period'
import { now } from '@/lib/clock'
import { buildXlsx, type Sheet as Table, XLSX_TYPE } from '@/lib/xlsx'

import { aboutSheet, fileName } from './exportData'

function save(name: string, bytes: Uint8Array<ArrayBuffer>) {
  const url = URL.createObjectURL(new Blob([bytes], { type: XLSX_TYPE }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/**
 * «Фільтри й налаштування» of a report: the export to Excel. `sheets` is null while the report is loading or has
 * failed, so a file never holds the numbers of another period.
 */
export function ExportRail({ report, period, sheets, extra }: { report: string; period: Period; sheets: (() => Table[]) | null; extra?: [string, string][] }) {
  const [open, setOpen] = useState(false)
  const scope = useBranchScope()
  const branch = scope.branchId ? scope.nameOf(scope.branchId) : scope.multi ? 'Усі філії' : '—'
  const name = fileName(report, period)
  const download = () => {
    if (!sheets) return
    save(name, buildXlsx([...sheets(), aboutSheet(report, period, branch, now(), extra)]))
    setOpen(false)
    toast.success('Файл завантажено', { description: name })
  }
  return (
    <>
      <RightRail onClick={() => setOpen(true)} />
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="right" showCloseButton={false} className="w-[380px] gap-0 p-0 sm:max-w-[380px]">
          <div className="flex h-14 flex-none items-center gap-2 border-b pr-3 pl-5">
            <div className="flex min-w-0 flex-1 flex-col">
              <SheetDescription className="text-xs leading-[14px]">{report}</SheetDescription>
              <SheetTitle className="text-[15px] leading-5">Фільтри й налаштування</SheetTitle>
            </div>
            <Button variant="ghost" size="icon-sm" aria-label="Закрити панель" onClick={() => setOpen(false)}>
              <X />
            </Button>
          </div>
          <section className="flex flex-col gap-3 border-b p-5">
            <h3 className="m-0 text-sm font-semibold">Експорт</h3>
            <div className="flex items-start gap-2.5 text-[13px]">
              <FileSpreadsheet className="mt-0.5 size-4 flex-none text-muted-foreground" />
              <span className="num min-w-0 break-words">{name}</span>
            </div>
            <Button className="self-start" disabled={!sheets} onClick={download}>
              <Download />
              Завантажити для Excel
            </Button>
          </section>
        </SheetContent>
      </Sheet>
    </>
  )
}
