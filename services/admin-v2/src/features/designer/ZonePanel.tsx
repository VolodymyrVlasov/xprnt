import { useState } from 'react'

import { Segmented } from '@/components/shared/Segmented'
import { Skeleton } from '@/components/ui/skeleton'
import type { PlaceItem } from '@/features/constructor/types'
import { MenuField } from '@/features/constructor/view/controls'
import { useGarmentTemplates } from '@/features/garments/api'
import { STANDARD_SHIRT } from '@/features/garments/model/shirt'
import { baseSize, shapeOf } from '@/features/garments/model/template'

import { useDesignSettings } from './api'
import { NumField } from './fields'
import { type SideGeometry, sideGeometry, SLEEVE_GAP_MM, ZONE_TOP_MM } from './model/garment'
import { mm, SIDE_NAME } from './model/labels'
import { sideBounds } from './model/objects'
import { Stage } from './Stage'
import type { DesignObject, FrameObject } from './types'

/** Pd-Zone: the largest print on the drawn shirt. Second level of «Положення друку». The colour, the size and the template are only for the view */
export function ZonePanel({ place, colors, groupIds, onChange }: { place: PlaceItem; colors: { name: string; hex: string }[]; groupIds: string[]; onChange: (p: Partial<PlaceItem>) => void }) {
  const settings = useDesignSettings()
  const garments = useGarmentTemplates()
  const [color, setColor] = useState(colors[0]?.name ?? '')
  const [templateId, setTemplateId] = useState<string | null>(null)
  const [size, setSize] = useState<string | null>(null)
  if (!settings.data || !garments.data) return settings.isError || garments.isError ? <p className="p-5 text-destructive">Не вдалося завантажити налаштування редактора</p> : <Skeleton className="m-5 h-[440px]" />
  const templates = garments.data.filter((t) => groupIds.includes(t.groupId))
  const template = templates.find((t) => t.id === templateId) ?? templates[0]
  const row = template && (template.sizes.find((s) => s.size === size) ?? baseSize(template))
  const g = sideGeometry(place, template && row ? { shape: shapeOf(template, row), measured: true } : { shape: STANDARD_SHIRT, measured: false })
  const zone: FrameObject = { id: 'zone', type: 'frame', file: null, x: 0, y: g.zone.y + g.zone.h / 2, w: g.zone.w, h: g.zone.h, rot: 0 }

  const drag = (objects: DesignObject[]) => {
    const b = sideBounds(objects)!
    // the zone stays on the axis of the product
    const maxWidth = Math.max(10, Math.round(b.w))
    const maxHeight = Math.max(10, Math.round(b.h))
    onChange({ maxWidth, maxHeight, zoneTop: g.sleeve ? Math.max(0, Math.round(g.bottomMm - b.y - b.h)) : Math.max(0, Math.round(b.y)) })
  }

  return (
    <div className="flex flex-col">
      <section className="flex flex-col gap-3 border-b px-5 py-4">
        {!g.sleeve && (
          <div className="flex items-center justify-between gap-2">
            {colors.length > 0 && <Segmented ariaLabel="Колір футболки" value={color} onChange={setColor} options={colors.map((c) => ({ value: c.name, label: c.name }))} />}
            {template && row && <Segmented ariaLabel="Розмір" className="ml-auto [&>button]:px-2" value={row.size} onChange={setSize} options={template.sizes.map((s) => ({ value: s.size, label: s.size }))} />}
          </div>
        )}
        <div className="h-[466px] rounded-lg bg-muted">
          <Stage
            whole
            className="size-full"
            g={g}
            objects={[zone]}
            settings={settings.data}
            fill={colors.find((c) => c.name === color)?.hex ?? '#ffffff'}
            label={`${SIDE_NAME[place.key]}: зона друку ${mm(g.zone.w)} × ${mm(g.zone.h)} мм`}
            dims={false}
            selectedId={null}
            onSelect={() => undefined}
            onChange={() => undefined}
            onChangeAll={drag}
            guides={<ZoneGuides g={g} />}
          />
        </div>
      </section>
      <section className="flex flex-col gap-3 px-5 py-4">
        <h3 className="anno m-0">Зона друку</h3>
        <div className="grid grid-cols-2 gap-x-2 gap-y-3">
          <NumField label="Макс. ширина" min={10} value={place.maxWidth} onChange={(v) => onChange({ maxWidth: Math.round(v) })} />
          <NumField label="Макс. висота" min={10} value={place.maxHeight} onChange={(v) => onChange({ maxHeight: Math.round(v) })} />
          <NumField label={g.sleeve ? 'Від низу рукава' : 'Від горла'} min={0} value={place.zoneTop ?? (g.sleeve ? SLEEVE_GAP_MM : ZONE_TOP_MM)} onChange={(v) => onChange({ zoneTop: Math.round(v) })} />
          {!g.sleeve && template && <MenuField label="Лекало" value={template.id} groups={[{ items: templates.map((t) => ({ value: t.id, label: t.name })) }]} onChange={setTemplateId} />}
        </div>
      </section>
    </div>
  )
}

/** the size of the zone, the line of the neck and the edges of the shirt */
function ZoneGuides({ g }: { g: SideGeometry }) {
  const u = g.ui
  const text = { textAnchor: 'middle' as const, fontSize: 22 * u, fontWeight: 600, fill: 'var(--primary)', stroke: '#fff', strokeWidth: 4 * u, paintOrder: 'stroke' }
  const half = g.widthMm / 2
  const bottom = g.originY + g.bottomMm
  const widthY = bottom - 68 * u
  return (
    <g className="num" pointerEvents="none" stroke="var(--primary)" strokeWidth={2.2 * u} fill="none">
      <text x={0} y={g.originY + (g.zone.y + g.zone.h / 2) * g.scale + 8 * u} {...text}>
        {mm(g.zone.w)} × {mm(g.zone.h)} мм
      </text>
      {!g.sleeve && (
        <>
          <path d={`M${-130 * u} ${g.originY}H${130 * u}`} />
          <text x={0} y={g.originY - 9 * u} {...text}>
            Горло
          </text>
        </>
      )}
      {!g.sleeve && g.measured && (
        <>
          <path d={`M${-half} ${g.originY + 160 * u}V${bottom - 5}M${half} ${g.originY + 160 * u}V${bottom - 5}M${-half} ${widthY}H${half}`} />
          <text x={0} y={widthY - 9 * u} {...text}>
            {mm(g.widthMm)}
          </text>
        </>
      )}
    </g>
  )
}
