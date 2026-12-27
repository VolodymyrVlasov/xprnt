import { TriangleAlert } from 'lucide-react'

import { cn } from '@/lib/utils'

import type { SideGeometry } from './model/garment'
import { printSize, SIDE_NAME } from './model/labels'
import { SideThumb } from './Stage'
import type { DesignObject, DesignSettings, PlaceKey } from './types'

export function SideButton({ k, g, objects, settings, fill, on, warn, onClick, className }: { k: PlaceKey; g: SideGeometry; objects: DesignObject[]; settings: DesignSettings; fill: string; on: boolean; warn?: boolean; onClick: () => void; className?: string }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} className={cn('flex h-[68px] w-[184px] cursor-pointer items-center gap-2.5 rounded-lg border border-transparent bg-transparent px-2.5 text-left font-medium hover:bg-background/60', on && 'border-primary bg-background hover:bg-background', className)}>
      <SideThumb g={g} objects={objects} settings={settings} fill={fill} />
      <span className="min-w-0">
        <span className="flex items-center gap-1">
          <span className="whitespace-nowrap">{SIDE_NAME[k]}</span>
          {warn && <TriangleAlert className="size-3.5 flex-none text-warning" aria-label="Є зауваження" />}
        </span>
        <small className="num block truncate text-xs leading-4 font-normal text-muted-foreground">{printSize(objects) ?? 'Без друку'}</small>
      </span>
    </button>
  )
}
