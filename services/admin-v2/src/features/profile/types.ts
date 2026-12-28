/** what a person changes about themselves; the title and the role belong to «Працівники» */
export interface ProfileInput {
  name: string
  lastname: string
  phone: string
  email: string
  telegram: string
}
export interface UserSession {
  id: string
  device: string
  city: string
  at: string
}
export interface UserAccess {
  passwordAt: string
  /** the newest first; `current` — the one that asks */
  sessions: Array<UserSession & { current: boolean }>
}
