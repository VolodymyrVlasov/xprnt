import { ImageIcon } from 'lucide-react'
import { createElement } from 'react'

import { productIcon } from '../labels'
import type { TemplateKey } from '../types'

/** the product icon: chosen from the set, else the template's; a picture icon before a template is chosen */
export function ProductGlyph({ icon, template, className }: { icon: string | null; template: TemplateKey | null; className?: string }) {
  // a lookup in a static set of icon components, not a component created during render
  return createElement(icon || template ? productIcon(icon, template) : ImageIcon, { className })
}
