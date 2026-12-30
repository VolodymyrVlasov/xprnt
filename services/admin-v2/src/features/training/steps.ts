/** «Навчання»: popovers that walk through the screens. A step only shows and explains — it never does anything.
 * `target` is a CSS selector, or `text=…` for the first button, link or tab with that text. A step whose target
 * is not on the screen (no rights, a phone view) stands in the middle and still reads. */
import type { Role } from '@/types'

export interface Step {
  title: string
  text: string
  target?: string
  /** where the step is shown; without it — on the page that is open */
  path?: string
  /** the step is only for a person who may do this */
  needs?: 'canCreateOrder'
}

/** the steps of one section; `path` opens the section when the step is part of a route */
const section = (path: string | undefined, steps: Array<[title: string, text: string, target?: string]>): Step[] => steps.map(([title, text, target]) => ({ path, title, text, target }))

export const SECTIONS = {
  dashboard: section('/dashboard', [['Дашборд', 'Перше, що видно зранку: замовлення й завдання на сьогодні. Склад віджетів залежить від вашої ролі.', 'main']]),
  chats: section('/chats', [
    ['Розмови з клієнтами', 'Тут усі, хто написав у месенджер чи на пошту. «Без відповіді» — ті, хто чекає на вас.', 'input[placeholder="Пошук"]'],
    ['Написати першим', 'Почати розмову з клієнтом, якого знаєте.', 'text=Написати клієнту'],
    ['Замовлення з розмови', 'Відкрийте розмову: праворуч картка клієнта, його замовлення й «Нове замовлення». Невідомого клієнта додають там само.', 'main'],
  ]),
  clients: section('/clients', [
    ['Новий клієнт', 'Досить імені й телефону. Перед цим пошукайте, щоб не було дублів.', 'text=Новий контакт'],
    ['Компанія', 'Платник із реквізитами. За ЄДРПОУ дані заповняться самі.', 'text=Нова компанія'],
    ['Картка', 'Клік по рядку відкриває картку: контакти, компанії, історію.', 'main'],
  ]),
  orders: [
    { path: '/orders', title: 'Нове замовлення', text: 'Кнопка або клавіша N.', target: 'text=Нове замовлення', needs: 'canCreateOrder' },
    ...section('/orders', [
    ['Вкладки', '«Очікують» — нові від клієнтів. «+» — ваша власна вкладка з потрібними станами.', '[role="tablist"]'],
    ['Список', 'Перша колонка — оплата. Червоний рядок — дедлайн сьогодні або минув. Подвійний клік відкриває замовлення, правий — дії з ним.', 'main'],
    ]),
  ],
  'order-new': section('/orders/new', [
    ['Реквізити', 'Клієнт, оплата, доставка, дедлайн і канал звернення. Червоне «не вказано» — ще не заповнено.', 'text=Контакт · Платник'],
    ['Вироби', '«Додати»: виріб, розмір, матеріал, тираж. Ціна рахується сама.', 'text=Додати'],
    ['Якщо клієнт думає', 'Збережіть як розрахунок: макет не обовʼязковий.', 'text=Зберегти як розрахунок'],
    ['Оформити', 'Кнопка стане активною, коли виконано список «Щоб оформити» внизу.', 'text=Оформити замовлення'],
  ]),
  'order-detail': section(undefined, [
    ['Стан замовлення', 'Дві кнопки: крок назад і крок вперед. Поруч видно пройдені етапи.', 'main button'],
    ['Реквізити', 'Клік по полю відкриває панель. «Оплата» — провести оплату, «Доставка» — ТТН.', 'text=Оплата'],
    ['Вироби', 'Під назвою видно, чи є макет, перевірка і спуск. Клік розгортає матеріали й файли.', 'main'],
  ]),
  'super-orders': section('/super-orders', [['Зведені замовлення', 'Кілька замовлень одного клієнта з одним рахунком. Зібрати їх можна з журналу замовлень.', 'main']]),
  cash: section('/cash', [
    ['Знайти замовлення', 'За номером, телефоном або іменем.', 'input[placeholder="Номер, телефон, імʼя"]'],
    ['Оплата й чек', 'Виберіть замовлення, потім готівку чи термінал. «Фіскалізувати» зберігає оплату й чек разом.', 'text=Фіскалізувати'],
    ['Чеки й зміни', '«Помилки» — чеки, які не пройшли: там «Повторити».', '[role="tablist"]'],
    ['Готівка', '«Внесення» — покласти розмін, «Видача готівки» — забрати з каси.', 'text=Внесення'],
  ]),
  bank: section('/bank', [
    ['Надходження', 'Операції з виписок. Оплати з номером замовлення зараховуються самі.', 'main'],
    ['Нерозпізнані', 'Решту привʼяжіть до замовлення вручну.', '[role="tablist"]'],
  ]),
  products: section('/catalog/products', [['Вироби', 'Швидкий розрахунок для клієнта: порахуйте, складіть у кошик і створіть замовлення.', 'main']]),
  constructor: section('/catalog/constructor', [['Конструктор виробів', 'Тут налаштовують калькулятори: які параметри й операції має виріб.', 'main']]),
  nomenclature: section('/catalog/nomenclature', [['Номенклатура', 'Матеріали з цінами за порогами кількості. Від них рахує калькулятор.', 'main']]),
  preflight: section('/production/preflight', [['Префлайт', 'Перевірка файлів перед друком. Відкрийте позицію з помилкою й прочитайте звіт.', 'main']]),
  imposition: section('/production/imposition', [['Імпозинг', 'Спуск на аркуш: перевірте розкладку й підтвердьте.', 'main']]),
  schedule: section('/production/schedule', [['Графік робіт', 'Що і на чому друкується сьогодні й далі. Звідси береться найближчий час готовності.', 'main']]),
  equipment: section('/workshop/equipment', [['Обладнання', 'Машини, матеріали в них і поломки. Про поломку повідомляйте тут.', 'main']]),
  stock: section('/stock', [['Склад', 'Залишки, надходження, переміщення й переоблік.', 'main']]),
  employees: section('/system/employees', [['Працівники', 'Додайте людину, її права доступу й графік. Паролі задає сама людина за посиланням.', 'main']]),
  companies: section('/system/companies', [['Компанії', 'Ваші ФОП і ТОВ: реквізити, податки, рахунки.', 'main']]),
  branches: section('/system/branches', [['Філії', 'Адреси, каси й склади кожної філії.', 'main']]),
  modules: section('/system/modules', [
    ['Модулі', 'Кожен сервіс — окремий модуль: ключі, перевірка звʼязку, вимикач.', 'nav[aria-label="Модулі"]'],
    ['Як налаштувати', 'Покрокова інструкція саме для вибраного модуля.', 'text=Як налаштувати'],
  ]),
  settings: section('/system/settings', [['Налаштування', 'Друк, повідомлення, знижки, курси й довідники.', 'main']]),
  profile: section('/profile', [['Профіль', 'Ваші дані, тема, кнопка «Навчання» й сеанси.', 'main']]),
  help: section('/help', [['Довідка', 'Тут сценарії крок за кроком, налаштування модулів і правила цеху. F1 відкриває довідку поточної сторінки.', 'main']]),
} satisfies Record<string, Step[]>

export type SectionKey = keyof typeof SECTIONS

/** the main flow of each role */
export const ROUTES: Record<Role, { title: string; sections: SectionKey[] }> = {
  manager: { title: 'Менеджер: від розмови до видачі', sections: ['chats', 'clients', 'orders', 'order-new', 'cash', 'help'] },
  prepress: { title: 'Допечатка: від черги до спуску', sections: ['schedule', 'orders', 'preflight', 'imposition', 'equipment', 'help'] },
  postpress: { title: 'Післядрук: від черги до готового', sections: ['schedule', 'orders', 'equipment', 'stock', 'help'] },
  admin: { title: 'Адміністратор: налаштувати друкарню', sections: ['companies', 'branches', 'employees', 'nomenclature', 'modules', 'settings', 'dashboard', 'help'] },
}

/** the section of the page that is open; null — nothing to tell about it yet */
export function sectionFor(pathname: string): SectionKey | null {
  if (pathname === '/orders/new') return 'order-new'
  if (/^\/orders\/[^/]+$/.test(pathname)) return 'order-detail'
  const found = (Object.entries(SECTIONS) as [SectionKey, Step[]][]).find(([, s]) => s[0].path && (pathname === s[0].path || pathname.startsWith(`${s[0].path}/`)))
  return found?.[0] ?? null
}
