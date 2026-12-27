import { useState } from 'react'

import { Segmented } from '@/components/shared/Segmented'
import { Skeleton } from '@/components/ui/skeleton'
import { limitText, type printLimits } from '@/features/constructor/model/places'
import type { PlaceKey, PlacesParam } from '@/features/constructor/types'
import { MenuField } from '@/features/constructor/view/controls'
import { useGarmentTemplates } from '@/features/garments/api'
import { baseSize } from '@/features/garments/model/template'

import { NumField } from './fields'
import { GarmentLayer } from './GarmentLayer'
import { fieldAt, mmTransform, pathOf, type SideGeometry, sidesOf } from './model/garment'
import { mm, SIDE_NAME } from './model/labels'

const MAX_GAP_MM = 60

/**
 * Pd-Zone: the print field of a side as the system counts it, second level of «Положення друку». The colour, the size and
 * the template are only for the view; the largest single print comes from the equipment and is changed there.
 */
export function ZonePanel({ side, value, colors, groupIds, limits, presses, onChange }: { side: PlaceKey; value: PlacesParam; colors: { name: string; hex: string }[]; groupIds: string[]; limits: ReturnType<typeof printLimits>; presses: { id: string; name: string }[]; onChange: (p: Partial<PlacesParam>) => void }) {
  const garments = useGarmentTemplates()
  const [color, setColor] = useState(colors[0]?.name ?? '')
  const [templateId, setTemplateId] = useState<string | null>(null)
  const [size, setSize] = useState<string | null>(null)
  if (!garments.data) return garments.isError ? <p className="p-5 text-destructive">Не вдалося завантажити лекала</p> : <Skeleton className="m-5 h-[440px]" />
  const templates = garments.data.filter((t) => groupIds.includes(t.groupId))
  const template = templates.find((t) => t.id === templateId) ?? templates[0]
  const row = template && (template.sizes.find((s) => s.size === size) ?? baseSize(template))
  const fill = colors.find((c) => c.name === color)?.hex ?? '#ffffff'
  const item = template ? { groupId: template.groupId, attributes: template.attributes } : null
  const g = sidesOf({ kind: 'shirt', fill, item, size: row?.size ?? null, sizes: [], keys: [side], seamGapMm: value.seamGapMm, limit: null }, garments.data).get(side)!
  const { x, y, w, h } = g.view
  return (
    <div className="flex flex-col">
      <section className="flex flex-col gap-3 border-b px-5 py-4">
        {g.kind === 'body' && (
          <div className="flex items-center justify-between gap-2">
            {colors.length > 0 && <Segmented ariaLabel="Колір футболки" value={color} onChange={setColor} options={colors.map((c) => ({ value: c.name, label: c.name }))} />}
            {template && row && <Segmented ariaLabel="Розмір" className="ml-auto [&>button]:px-2" value={row.size} onChange={setSize} options={template.sizes.map((s) => ({ value: s.size, label: s.size }))} />}
          </div>
        )}
        <div className="relative h-[466px] rounded-lg bg-muted">
          <GarmentLayer g={g} />
          <svg viewBox={`${x} ${y} ${w} ${h}`} role="img" aria-label={`${SIDE_NAME[side]}: поле друку`} className="absolute inset-0 size-full">
            <g transform={mmTransform(g)}>
              <path d={pathOf(g.field)} fill="var(--primary)" fillOpacity={0.05} stroke="#52525b" strokeWidth={(1.5 * g.ui) / g.scale} strokeDasharray={`${(7 * g.ui) / g.scale} ${(6 * g.ui) / g.scale}`} />
            </g>
            <FieldGuides g={g} />
          </svg>
        </div>
      </section>
      <section className="flex flex-col gap-3 border-b px-5 py-4">
        <h3 className="anno m-0">Поле друку</h3>
        <div className="grid grid-cols-2 gap-x-2 gap-y-3">
          <NumField label="Від шва і згину" min={0} max={MAX_GAP_MM} value={value.seamGapMm} onChange={(v) => onChange({ seamGapMm: Math.round(v) })} />
          {g.kind === 'body' && template && <MenuField label="Лекало" value={template.id} groups={[{ items: templates.map((t) => ({ value: t.id, label: t.name })) }]} onChange={setTemplateId} />}
        </div>
      </section>
      <section className="flex flex-col gap-3 px-5 py-4">
        <h3 className="anno m-0">Найбільше нанесення</h3>
        <MenuField label="Термопрес" value={value.pressId} none="Без термопреса" groups={[{ items: presses.map((p) => ({ value: p.id, label: p.name })) }]} onChange={(pressId) => onChange({ pressId })} />
        <ul className="m-0 flex list-none flex-col gap-2 p-0 text-sm">
          {limits.map((l) => (
            <li key={l.key} className="num flex justify-between gap-3">
              <span className="text-muted-foreground">
                {l.name} · {l.reason}
              </span>
              <span className="flex-none">{l.limit ? limitText(l.limit) : 'не обмежено'}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}

/** the line of the neck, the widest and the longest line of the field */
function FieldGuides({ g }: { g: SideGeometry }) {
  const u = g.ui
  const text = { textAnchor: 'middle' as const, fontSize: 20 * u, fontWeight: 600, fill: 'var(--primary)', stroke: '#fff', strokeWidth: 4 * u, paintOrder: 'stroke' }
  const Y = (v: number) => g.originY + v * g.scale
  const bottom = Math.max(...g.field.map((p) => p[1]))
  const top = Math.min(...g.field.flatMap(([ax, ay], i) => {
    const [bx, by] = g.field[(i + 1) % g.field.length]
    return ax >= 0 !== bx >= 0 ? [ay + ((0 - ax) / (bx - ax)) * (by - ay)] : []
  }))
  const at = bottom * 0.72
  const half = fieldAt(g.field, at) ?? 0
  const tall = Math.round(half * 0.55) * g.scale
  return (
    <g className="num" pointerEvents="none" stroke="var(--primary)" strokeWidth={2 * u} fill="none">
      <path d={`M${-half * g.scale} ${Y(at)}H${half * g.scale}M${tall} ${Y(top)}V${Y(bottom)}`} />
      <text x={0} y={Y(at) - 9 * u} {...text}>
        {mm(2 * half)}
      </text>
      <text x={tall + 30 * u} y={(Y(top) + Y(bottom)) / 2} {...text}>
        {mm(bottom - top)}
      </text>
      {g.kind === 'body' && (
        <>
          <path d={`M${-120 * u} ${g.originY}H${120 * u}`} />
          <text x={0} y={g.originY - 9 * u} {...text}>
            Горло
          </text>
        </>
      )}
    </g>
  )
}
