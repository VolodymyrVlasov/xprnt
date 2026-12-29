import { HELP } from './content'

/** lines of the help with this text; null until three characters are typed */
export function searchHelp(q: string) {
  const s = q.trim().toLowerCase()
  if (s.length < 3) return null
  return Object.entries(HELP).flatMap(([k, t]) => t.sections.flatMap((sec) => sec.items.filter((x) => x.toLowerCase().includes(s) || sec.h.toLowerCase().includes(s)).map((x) => ({ k, title: t.title, h: sec.h, x }))))
}
