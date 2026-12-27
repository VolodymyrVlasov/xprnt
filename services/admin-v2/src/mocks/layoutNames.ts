import type { OrderItem } from '@/components/order/types'

/** «O-0943_1_Перед_logo.pdf»: the number, the line, the side, the name given by the customer. The file itself does not change. */
export const layoutName = (number: string, line: number, label: string, original: string) => `${number}_${line}_${label}_${original}`

/** two files with one name on one side get different names */
export function nameLayouts<T extends OrderItem>(number: string, items: T[]): T[] {
  return items.map((it, i) => {
    if (!it.files.layouts) return it
    const used = new Set<string>()
    const layouts = it.files.layouts.map((f) => {
      let name = layoutName(number, i + 1, f.label, f.original)
      for (let n = 2; used.has(name); n++) name = layoutName(number, i + 1, f.label, f.original.replace(/(\.[^.]*)?$/, (ext) => ` (${n})${ext}`))
      used.add(name)
      return { ...f, name }
    })
    return { ...it, files: { ...it.files, layouts, layout: layouts[0]?.name ?? null } }
  })
}
