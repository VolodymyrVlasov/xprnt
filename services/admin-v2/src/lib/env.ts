/**
 * What is real and what is answered by MSW. Sections leave the mocks one by one: VITE_REAL_API is their list.
 * `people` — sign-in, profile, «Працівники», «Філії», «Компанії», «Права доступу» (mocks/real.ts).
 * `clients` — «Клієнти»; needs `people`, whose sign-in the server knows.
 * `catalog` — «Номенклатура», «Обладнання», «Курси валют», «Довідники»; needs `people` too.
 * `products` — «Конструктор виробів», «Вироби» and the calculator of an order; needs `people` and `catalog`.
 * `orders` — «Замовлення», «Аналітика», the dashboard, money marked by hand, printed forms, «Графік робіт», «Операції й норми», «Склад», «Договори» with the public offer,
 *   «Зведені замовлення»; needs `people`, `clients` and `products`: the server counts every line itself, a contract lets an order start unpaid.
 * `money` — «Каса», «Банк», receipts, returns, online payment and their modules; needs `orders` and `modules`, without them it stays a sample.
 * `modules` — «Модулі» the server already has; `settings` — «Друк», «Повідомлення», «Знижки»; both need `people` (mocks/bridge.ts).
 * `help` — «Довідка»: «Запитати», «Процеси», «Без відповіді»; needs `people` and `modules`: the key of the AI is entered there.
 * `delivery` — ТТН of Nova Poshta, its settings and directories; needs `orders` and `modules`.
 * `chats` — «Чати», the bell and the channels of «Модулі»; needs `orders`, `modules` and `settings`: automatic messages follow all three.
 * `layouts` — files, designs and settings of Product Designer, «Лекала», «Префлайт», «Імпозинг»; needs `orders` and `modules`: the shirts are those of
 *   the nomenclature, the effects are the programs of «Модулі».
 */
export const USE_MOCKS = import.meta.env.VITE_USE_MOCKS !== 'false'
const real = (section: string) => !USE_MOCKS || (import.meta.env.VITE_REAL_API ?? '').split(',').map((s) => s.trim()).includes(section)
export const REAL_PEOPLE = real('people')
export const REAL_CLIENTS = real('clients')
export const REAL_CATALOG = real('catalog')
export const REAL_PRODUCTS = real('products')
export const REAL_ORDERS = real('orders')
export const REAL_MODULES = real('modules')
export const REAL_SETTINGS = real('settings')
export const REAL_HELP = REAL_PEOPLE && REAL_MODULES && real('help')
export const REAL_MONEY = REAL_ORDERS && REAL_MODULES && real('money')
export const REAL_DELIVERY = REAL_ORDERS && REAL_MODULES && real('delivery')
export const REAL_LAYOUTS = REAL_ORDERS && REAL_MODULES && real('layouts')
export const REAL_CHATS = REAL_ORDERS && REAL_MODULES && REAL_SETTINGS && real('chats')
/** the chats keep the sample clients while they are samples: mocks/browser.ts answers them here */
export const SAMPLE_CLIENTS = USE_MOCKS && REAL_CLIENTS ? '/__demo' : ''
/** the clients the conversations belong to */
export const CHAT_CLIENTS = REAL_CHATS ? '' : SAMPLE_CLIENTS
/** the sample orders and shirts keep the sample products, nomenclature and equipment */
export const SAMPLE_PRODUCTS = USE_MOCKS && REAL_PRODUCTS ? '/__demo' : ''
/** the same for orders, while they are samples */
export const ORDER_CLIENTS = REAL_ORDERS ? '' : SAMPLE_CLIENTS
