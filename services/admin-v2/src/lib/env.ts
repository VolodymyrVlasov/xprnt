/**
 * What is real and what is answered by MSW. Sections leave the mocks one by one: VITE_REAL_API is their list.
 * `people` — sign-in, profile, «Працівники», «Філії», «Компанії», «Права доступу» (mocks/real.ts).
 * `catalog` — «Номенклатура», «Обладнання», «Курси валют», «Довідники»; only together with `people`: they need its sign-in.
 */
export const USE_MOCKS = import.meta.env.VITE_USE_MOCKS !== 'false'
const real = (import.meta.env.VITE_REAL_API ?? '').split(',').map((s) => s.trim())
export const REAL_PEOPLE = !USE_MOCKS || real.includes('people')
export const REAL_CATALOG = !USE_MOCKS || (REAL_PEOPLE && real.includes('catalog'))
