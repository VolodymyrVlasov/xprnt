/**
 * Modules (Налаштування → Модулі, boards Pd-Set-Modules, -Module-Add). A module is a separate program the system calls at
 * a known place: it gets a file with parameters and returns a file with a report, the original never changes. It describes
 * itself, so a new program needs no change here. Mock contract, ours until there is a backend.
 */
export type ModulePlace = 'image' | 'preflight' | 'imposition' | 'roll'
export type ModuleValue = number | string | boolean | null
export type ModuleValues = Record<string, ModuleValue>

export type ModuleParam = { key: string; label: string } & (
  | { type: 'number'; unit: string; min: number; max: number; default: number }
  | { type: 'select'; options: { value: string; label: string }[]; default: string }
  | { type: 'switch'; default: boolean }
  | { type: 'color'; default: string }
)

/** what a program answers about itself */
export interface ModuleManifest {
  name: string
  version: string
  place: ModulePlace
  params: ModuleParam[]
}
export type ModuleStatus = 'works' | 'silent' | 'off'
export interface SystemModule extends ModuleManifest {
  id: string
  /** a built-in one cannot be removed; the editor draws the two built-in effects itself */
  builtin: boolean
  /** «Вбудований, спрощений» or the address of the program */
  source: string
  enabled: boolean
  status: ModuleStatus
  values: ModuleValues
  /** the key is stored, never shown */
  hasKey: boolean
  checkedAt: string | null
}
export interface ModuleInput {
  url: string
  key: string
}
/** an image effect as the design editor sees it */
export type DesignEffect = Pick<SystemModule, 'id' | 'name' | 'params' | 'values'>
export const BACKGROUND_ID = 'background'
export const HALFTONE_ID = 'halftone'
export const defaultsOf = (params: ModuleParam[]): ModuleValues => Object.fromEntries(params.map((p) => [p.key, p.default]))
