/** Ukrainian numbers: «+380XXXXXXXXX» in the data, «+380 73 047 22 12» on the screen; a free line stays «0800…». */
export function normalizePhone(text: string): string {
  const d = text.replace(/\D/g, '')
  if (/^0800\d{6}$/.test(d)) return d
  if (/^0\d{9}$/.test(d)) return `+38${d}`
  if (/^380\d{9}$/.test(d)) return `+${d}`
  return text.trim()
}
export const phoneValid = (p: string) => /^(\+380\d{9}|0800\d{6})$/.test(p)
export const formatPhone = (p: string) => p.replace(/^\+380(\d{2})(\d{3})(\d{2})(\d{2})$/, '+380 $1 $2 $3 $4').replace(/^0800(\d{3})(\d{3})$/, '0 800 $1 $2')
