/** «0,5» / «1 000» → 0.5 / 1000; empty or broken → null */
export function parseNum(s: string): number | null {
  const t = s.replace(/[\s\u00a0]/g, '').replace(',', '.')
  if (t === '' || t === '-' || t === '.') return null
  const n = Number(t)
  return Number.isFinite(n) ? n : null
}

/** 0.5 → «0,5», 10000 → «10 000» */
export function showNum(n: number): string {
  const [int, frac] = String(n).split('.')
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0')
  return frac === undefined ? grouped : `${grouped},${frac}`
}
