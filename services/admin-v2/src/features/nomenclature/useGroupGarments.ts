import { useSources } from '@/features/constructor/api'
import { groupItems } from '@/features/constructor/model/sources'
import { useGarmentTemplates } from '@/features/garments/api'
import { garmentLinks, hasGarments, previewColors } from '@/features/garments/model/template'
import { REAL_LAYOUTS } from '@/lib/env'
import { plural } from '@/lib/format'

/** null — nothing to show: still loading, or the group has neither sizes nor templates */
export function useGroupGarments(groupId: string | null) {
  const templates = useGarmentTemplates()
  const { ix } = useSources(!REAL_LAYOUTS)
  const group = groupId === null ? undefined : ix?.groups.get(groupId)
  if (!group || !templates.data || !hasGarments(templates.data, group)) return null
  const links = garmentLinks(templates.data, group, groupItems(ix!, group.id))
  return links.length ? { groupId: group.id, links, colors: previewColors(group.swatches) } : null
}
export type GroupGarmentsData = NonNullable<ReturnType<typeof useGroupGarments>>

/** «3 лекала · 1 без лекала» */
export function garmentsSummary({ links }: GroupGarmentsData): string {
  const none = links.filter((l) => !l.template).length
  const n = links.length - none
  return [n > 0 && `${n} ${plural(n, ['лекало', 'лекала', 'лекал'])}`, none > 0 && `${none} без лекала`].filter(Boolean).join(' · ')
}
