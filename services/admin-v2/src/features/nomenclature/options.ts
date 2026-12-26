/** Group options: the ready parameters of the schemes the program can draw. Plain TS. */
import type { GroupOption, OptionParam, OptionScheme } from './types'

export const SCHEME_LABEL: Record<OptionScheme, string> = { none: 'Не показувати', point: 'Точка', line: 'Лінія', corners: 'Кути' }
export const SCHEMES = Object.keys(SCHEME_LABEL) as OptionScheme[]

/** a scheme is chosen — these parameters appear at once */
export const SCHEME_PARAMS: Record<OptionScheme, OptionParam[]> = {
  none: [],
  point: [
    { id: 'tl', name: 'Ліво верх', anchor: 'tl' },
    { id: 't', name: 'Центр верх', anchor: 't' },
    { id: 'tr', name: 'Право верх', anchor: 'tr' },
    { id: 'r', name: 'Право центр', anchor: 'r' },
    { id: 'br', name: 'Право низ', anchor: 'br' },
    { id: 'b', name: 'Центр низ', anchor: 'b' },
    { id: 'bl', name: 'Ліво низ', anchor: 'bl' },
    { id: 'l', name: 'Ліво центр', anchor: 'l' },
  ],
  line: [
    { id: 'v', name: 'Вертикально', anchor: 'v' },
    { id: 'h', name: 'Горизонтально', anchor: 'h' },
  ],
  corners: [
    { id: 'all', name: 'Усі', anchor: 'all' },
    { id: 'top', name: 'Верхні', anchor: 'top' },
    { id: 'bottom', name: 'Нижні', anchor: 'bottom' },
  ],
}

/** ready parameters that were removed and can come back */
export const removedParams = (o: GroupOption) => SCHEME_PARAMS[o.scheme].filter((p) => !o.params.some((x) => x.anchor === p.anchor))

/** option id → its error; a name is required and unique in the group, at least one parameter */
export function optionErrors(options: GroupOption[]): Record<string, string> {
  const out: Record<string, string> = {}
  options.forEach((o, i) => {
    const name = o.name.trim().toLowerCase()
    if (!name) out[o.id] = 'Вкажіть назву опції'
    else if (options.some((x, k) => k < i && x.name.trim().toLowerCase() === name)) out[o.id] = 'Така опція вже є'
    else if (!o.params.length) out[o.id] = 'Додайте хоча б один параметр'
  })
  return out
}
