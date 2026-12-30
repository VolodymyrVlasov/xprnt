/** What the editor of a flat product has of its own: the legend of the lines and «Шаблон PDF». */
import { Download } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

import { LINE } from './Art'
import { type BlankScene, blankShape } from './model/blank'
import { mm } from './model/labels'
import { templateName, templatePdf } from './model/templatePdf'

export function downloadTemplate(s: BlankScene) {
  const url = URL.createObjectURL(new Blob([templatePdf(s) as BlobPart], { type: 'application/pdf' }))
  const a = document.createElement('a')
  a.href = url
  a.download = templateName(s)
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

/** null scene — the size is not entered yet */
export function TemplateButton({ scene, variant = 'ghost', className }: { scene: BlankScene | null; variant?: 'ghost' | 'outline'; className?: string }) {
  return (
    <Button type="button" variant={variant} className={className} disabled={!scene} onClick={() => scene && downloadTemplate(scene)}>
      <Download />
      Шаблон PDF
    </Button>
  )
}

export function BlankLegend({ scene: s, className }: { scene: BlankScene; className?: string }) {
  const size = (grow: number) => {
    const b = blankShape(s, grow)
    return s.round ? `Ø ${mm(b.w)} мм` : `${mm(b.w)} × ${mm(b.h)} мм`
  }
  const items: { name: string; value: string; color: string; fill?: boolean; dash?: boolean }[] = []
  if (s.bleedMm > 0) items.push({ name: 'Вильоти', value: size(s.bleedMm), color: LINE.bleed, fill: true })
  items.push({ name: s.cut === 'pack' ? 'Край стікерпака' : s.sticker && s.cut === 'die' ? 'Контур наліпки' : s.cut ? 'Лінія порізки' : 'Після обрізки', value: size(0), color: LINE.cut })
  if (s.cut === 'die') items.push({ name: 'Контур підкладки', value: size(1), color: LINE.backing })
  if (s.safeMm > 0) items.push({ name: 'Безпечне поле', value: size(-s.safeMm), color: LINE.safe, dash: true })
  if (s.cut === 'pack') items.push({ name: 'Контур наліпки', value: s.cutLayer, color: LINE.backing })
  return (
    <ul className={cn('m-0 flex flex-none list-none flex-wrap justify-center gap-x-4 gap-y-1 px-4 py-2 text-xs', className)}>
      {items.map((i) => (
        <li key={i.name} className="flex items-center gap-1.5">
          <svg width={14} height={14} viewBox="0 0 14 14" aria-hidden="true">
            <rect x={1} y={1} width={12} height={12} fill={i.fill ? i.color : 'none'} fillOpacity={0.3} stroke={i.fill ? 'none' : i.color} strokeWidth={1.5} strokeDasharray={i.dash ? '3 2' : undefined} />
          </svg>
          {i.name} <span className="num text-muted-foreground">{i.value}</span>
        </li>
      ))}
    </ul>
  )
}
