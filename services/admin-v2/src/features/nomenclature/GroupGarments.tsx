/** Group panel, view mode: which shirts of the group have a template (Nom-Group-Garments). The link itself is edited in the template. */
import { ChevronRight, Plus, Shirt, TriangleAlert } from 'lucide-react'
import { Link } from 'react-router'

import { Button } from '@/components/ui/button'
import { thumbView } from '@/features/garments/model/outline'
import { baseSize, type GarmentLink, garmentShape, newGarmentQuery, sizeRange } from '@/features/garments/model/template'
import { ShirtView } from '@/features/garments/ShirtView'

import type { GroupGarmentsData } from './useGroupGarments'

const GARMENTS = '/catalog/constructor/garments'

const pairText = (l: GarmentLink) => Object.values(l.attributes).join(' · ')

export function GroupGarments({ groupId, links, colors }: GroupGarmentsData) {
  return (
    <ul className="-mx-5 -mb-[18px] flex list-none flex-col p-0">
      {links.map((l, i) => {
        const t = l.template
        const pair = pairText(l)
        const garment = t && garmentShape(t, baseSize(t))
        const row = 'flex min-h-16 items-center gap-3 border-t px-5 py-[7px]'
        return (
          <li key={t?.id ?? pair}>
            {t && garment ? (
              <Link to={`${GARMENTS}/${t.id}`} className={`${row} text-foreground no-underline outline-none hover:bg-accent focus-visible:bg-accent`}>
                <svg viewBox={thumbView(garment)} width={56} height={48} aria-hidden="true" className="flex-none rounded-md bg-muted">
                  <ShirtView thumb garment={garment} side="front" hex={colors[i % colors.length].hex} />
                </svg>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate font-semibold">{t.name}</span>
                  <span className="truncate text-xs text-muted-foreground">{pair}</span>
                </span>
                <span className="flex max-w-[45%] flex-col items-end text-[13px] leading-[18px]">
                  <span className="num">{sizeRange(t)}</span>
                  {l.missingSizes.length > 0 && (
                    <span className="inline-flex items-start gap-1 text-right text-warning">
                      <TriangleAlert className="mt-0.5 size-3.5 flex-none" />
                      Немає {l.missingSizes.join(', ')}
                    </span>
                  )}
                </span>
                <ChevronRight className="size-4 flex-none text-muted-foreground" />
              </Link>
            ) : (
              <div className={row}>
                <span className="grid h-12 w-14 flex-none place-items-center rounded-md bg-muted text-muted-foreground">
                  <Shirt className="size-5" />
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="text-muted-foreground">Немає лекала</span>
                  <span className="truncate text-xs text-muted-foreground">{pair}</span>
                </span>
                <Button asChild variant="outline" size="sm">
                  <Link to={`${GARMENTS}/new?${newGarmentQuery(groupId, l.attributes)}`} className="text-foreground no-underline" aria-label={`Нове лекало: ${pair}`}>
                    <Plus />
                    Лекало
                  </Link>
                </Button>
              </div>
            )}
          </li>
        )
      })}
    </ul>
  )
}
