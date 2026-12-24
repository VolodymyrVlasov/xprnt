/** «0,5» / «1 000» → 0.5 / 1000; empty or broken → null */
export function parseNum(s: string): number | null {
  const t = s.replace(/[\s\u00a0]/g, '').replace(',', '.')
  if (t === '' || t === '-' || t === '.') return null
  const n = Number(t)
  return Number.isFinite(n) ? n : null
}

/** 0.5 → «0,5» (no thousands separator inside inputs) */
export const showNum = (n: number) => String(n).replace('.', ',')
