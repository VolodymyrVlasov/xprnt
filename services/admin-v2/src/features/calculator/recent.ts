const RECENT_KEY = 'xprnt-calc-recent'
/** products picked last on step ① (this browser) */
export const loadRecent = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]') as string[]
  } catch {
    return []
  }
}
export const rememberRecent = (id: string) => localStorage.setItem(RECENT_KEY, JSON.stringify([id, ...loadRecent().filter((x) => x !== id)].slice(0, 4)))
