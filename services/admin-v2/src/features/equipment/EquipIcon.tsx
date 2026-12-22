import { createElement } from 'react'

import { cn } from '@/lib/utils'

import { DEFAULT_ICON, EQUIP_ICONS } from './icons'

/** One icon of the equipment set (EQUIP_ICONS); unknown ids fall back to the printer. */
export function EquipIcon({ id, className }: { id: string | null | undefined; className?: string }) {
  const icon = EQUIP_ICONS.find((i) => i.id === id) ?? EQUIP_ICONS.find((i) => i.id === DEFAULT_ICON)!
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden className={cn('size-5', className)}>
      {icon.els.map(([tag, attrs], i) => createElement(tag, { key: i, ...attrs }))}
    </svg>
  )
}

/** Machine picture: the uploaded image or the icon, on a muted tile. */
export function EquipPicture({ imageUrl, icon, className, iconClassName }: { imageUrl: string | null; icon: string | null; className?: string; iconClassName?: string }) {
  return (
    <span className={cn('grid flex-none place-items-center overflow-hidden rounded-md bg-muted text-foreground', className)}>
      {imageUrl ? <img src={imageUrl} alt="" className="size-full object-cover" /> : <EquipIcon id={icon} className={iconClassName} />}
    </span>
  )
}
