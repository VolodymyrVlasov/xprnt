import { TriangleAlert } from 'lucide-react'

import { cn } from '@/lib/utils'

import type { SideGeometry } from './model/garment'
import { printSize, SIDE_NAME } from './model/labels'
import { SideThumb } from './SideThumb'
import type { DesignObject, DesignSettings } from './types'

/** a picture with two lines under the drawing: a side of a shirt, a view of a cup or a canvas */
export function ViewButton({ thumb, title, note, on, warn, onClick, className }: { thumb: React.ReactNode; title: string; note: string; on: boolean; warn?: boolean; onClick: () => void; className?: string }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} className={cn('flex h-[68px] w-[184px] cursor-pointer items-center gap-2.5 rounded-lg border border-transparent bg-transparent px-2.5 text-left font-medium hover:bg-background/60', on && 'border-primary bg-background hover:bg-background', className)}>
      {thumb}
      <span className="min-w-0">
        <span className="flex items-center gap-1">
          <span className="leading-5">{title}</span>
          {warn && <TriangleAlert className="size-3.5 flex-none text-warning" aria-label="Є зауваження" />}
        </span>
        <small className="num block truncate text-xs leading-4 font-normal text-muted-foreground">{note}</small>
      </span>
    </button>
  )
}

export function SideButton({ g, objects, settings, word, ...rest }: { g: SideGeometry; objects: DesignObject[]; settings: DesignSettings; word?: [string, string, string]; on: boolean; warn?: boolean; onClick: () => void; className?: string }) {
  return <ViewButton thumb={<SideThumb g={g} objects={objects} settings={settings} />} title={SIDE_NAME[g.key]} note={printSize(objects, g, settings.joinMm, word) ?? 'Без друку'} {...rest} />
}
