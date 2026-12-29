/**
 * What is real and what is answered by MSW. Sections leave the mocks one by one: VITE_REAL_API is their list.
 * `people` — sign-in, profile, «Працівники», «Філії», «Компанії», «Права доступу» (mocks/real.ts).
 */
export const USE_MOCKS = import.meta.env.VITE_USE_MOCKS !== 'false'
export const REAL_PEOPLE = !USE_MOCKS || (import.meta.env.VITE_REAL_API ?? '').split(',').map((s) => s.trim()).includes('people')
