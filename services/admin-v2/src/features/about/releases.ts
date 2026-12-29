import data from './releases.json'

export const CHANGE_LABEL = { new: 'Нове', better: 'Покращено', fixed: 'Виправлено' }
export type ChangeType = keyof typeof CHANGE_LABEL

export interface Release {
  /** X.Y.Z, the same as the tag vX.Y.Z on GitHub */
  version: string
  /** YYYY-MM-DD */
  date: string
  note?: string
  changes: Array<{ type: ChangeType; title?: string; text: string }>
}

/**
 * Versions of the program, the newest first. .github/workflows/release.yml reads the same file:
 * a merge into main tags the first version of the list.
 */
export const RELEASES = data as Release[]
export const VERSION = RELEASES[0].version

/** changes of a release by type: «Нове», «Покращено», «Виправлено»; empty types are left out */
export const byType = (r: Release) =>
  (Object.keys(CHANGE_LABEL) as ChangeType[]).map((type) => ({ type, items: r.changes.filter((c) => c.type === type) })).filter((g) => g.items.length > 0)
