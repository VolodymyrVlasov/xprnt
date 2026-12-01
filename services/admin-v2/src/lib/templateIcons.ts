import { BookOpen, Coffee, FileText, Frame, Image, type LucideIcon, Shirt, Tag } from 'lucide-react'

import type { TemplateId } from '@/types/catalog'

/** Template icons (Cnst-New tiles, Cnst-List rows, Calc-Pick). */
export const TEMPLATE_ICON: Record<TemplateId, LucideIcon> = {
  sheet: FileText,
  multipage: BookOpen,
  sticker: Tag,
  wide: Image,
  tshirt: Shirt,
  mug: Coffee,
  canvas: Frame,
}
