/** Which draft belongs to the calculator opened again: the customer has no account, so the browser remembers it. */
const KEY = 'xprnt.designDrafts'

const read = (): Record<string, string> => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, string>
  } catch {
    return {}
  }
}
const write = (d: Record<string, string>) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(d))
  } catch {
    // without the storage the draft lives until the editor is closed
  }
}
/** a confirmed design is not changed: its edit is a separate draft */
export const draftKey = (productId: string, designId: string | null) => `${productId}|${designId ?? 'new'}`
export const draftOf = (key: string): string | null => read()[key] ?? null
export const rememberDraft = (key: string, id: string) => write({ ...read(), [key]: id })
export function forgetDraft(key: string) {
  const { [key]: _gone, ...rest } = read()
  write(rest)
}
