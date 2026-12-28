import { useRef } from 'react'
import { toast } from 'sonner'

import { printSheets } from '@/features/print-forms/print'

/** prints the <Paper> that has this `box` */
export function usePaperPrint(title: string) {
  const box = useRef<HTMLDivElement>(null)
  const print = (copies = 1, pdf = false) => {
    if (!box.current) return
    printSheets(box.current, { form: 'contract', size: 's', copies, title })
    if (pdf) toast('Виберіть «Зберегти як PDF» у вікні друку')
  }
  return { box, print }
}
