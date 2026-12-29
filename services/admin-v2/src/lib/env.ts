/**
 * What is real and what is answered by MSW. Sections leave the mocks one by one: VITE_REAL_API is their list.
 * `people` — sign-in, profile, «Працівники», «Філії», «Компанії», «Права доступу» (mocks/real.ts).
 * `clients` — «Клієнти»; needs `people`, whose sign-in the server knows.
 * `catalog` — «Номенклатура», «Обладнання», «Курси валют», «Довідники»; needs `people` too.
 * `modules` — «Модулі» the server already has; `settings` — «Друк», «Повідомлення», «Знижки»; both need `people` (mocks/bridge.ts).
 */
export const USE_MOCKS = import.meta.env.VITE_USE_MOCKS !== 'false'
const real = (section: string) => !USE_MOCKS || (import.meta.env.VITE_REAL_API ?? '').split(',').map((s) => s.trim()).includes(section)
export const REAL_PEOPLE = real('people')
export const REAL_CLIENTS = real('clients')
export const REAL_CATALOG = real('catalog')
export const REAL_MODULES = real('modules')
export const REAL_SETTINGS = real('settings')
/** orders, chats and contracts keep the sample clients until their steps: mocks/browser.ts answers them here */
export const SAMPLE_CLIENTS = USE_MOCKS && REAL_CLIENTS ? '/__demo' : ''
