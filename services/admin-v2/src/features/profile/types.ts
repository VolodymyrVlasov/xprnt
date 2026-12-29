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
  /** null — signs in without a password or never changed it */
  passwordAt: string | null
  /** the newest first; `current` — the one that asks */
  sessions: Array<UserSession & { current: boolean }>
}
