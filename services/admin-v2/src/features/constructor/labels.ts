import {
  Archive,
  BookOpen,
  CalendarDays,
  Coffee,
  Copy,
  FileText,
  Folder,
  Frame,
  Image,
  Layers,
  Link2,
  List,
  type LucideIcon,
  Mail,
  MapPin,
  Paperclip,
  Printer,
  Receipt,
  Ruler,
  Scissors,
  Settings,
  Shirt,
  Sparkles,
  Tag,
  Ticket,
  Users,
  BookCopy,
  BookMarked,
  Stamp,
  Maximize2,
} from 'lucide-react'

import type { ParamType, ProductStatus, TemplateKey } from './types'

export const STATUS_LABEL: Record<ProductStatus, string> = { draft: 'Чернетка', enabled: 'Увімкнено', disabled: 'Вимкнено' }
export const STATUSES: ProductStatus[] = ['draft', 'enabled', 'disabled']

export const TEMPLATE_KEYS: TemplateKey[] = ['sheet', 'booklet', 'sticker', 'wide', 'tshirt', 'cup', 'canvas']

/** Template icons (Cnst-List rows, Cnst-Main template select). */
export const TEMPLATE_ICON: Record<TemplateKey, LucideIcon> = {
  sheet: FileText,
  booklet: BookOpen,
  sticker: Tag,
  wide: Image,
  tshirt: Shirt,
  cup: Coffee,
  canvas: Frame,
}

/** The icon set of Cnst-Main-Icon (15 tiles). */
export const PRODUCT_ICONS: Record<string, LucideIcon> = {
  file: FileText,
  book: BookOpen,
  tag: Tag,
  image: Image,
  shirt: Shirt,
  cup: Coffee,
  frame: Frame,
  receipt: Receipt,
  layers: Layers,
  scissors: Scissors,
  calendar: CalendarDays,
  folder: Folder,
  mail: Mail,
  ticket: Ticket,
  box: Archive,
}

export const productIcon = (icon: string | null, template: TemplateKey | null): LucideIcon => (icon && PRODUCT_ICONS[icon]) || (template ? TEMPLATE_ICON[template] : Image)

/** Param row icons (Cnst-Params). */
export const PARAM_ICON: Record<ParamType, LucideIcon> = {
  size: Ruler,
  material: Layers,
  print: Printer,
  cut: Scissors,
  coating: Sparkles,
  post: Settings,
  custom: Users,
  quantity: List,
  sets: Copy,
  cover: BookMarked,
  block: BookCopy,
  insert: Paperclip,
  binding: Link2,
  shirt: Shirt,
  places: MapPin,
  stretch: Maximize2,
  fixing: Stamp,
  cup: Coffee,
}
