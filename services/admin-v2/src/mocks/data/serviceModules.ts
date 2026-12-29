/** Descriptions of the modules (specs/46-modules.md): what they add and what is left without them. The state is counted in moduleStore. */
import type { Place, ServiceModuleId, SystemModule } from '@/features/modules/contract'
import type { ModulePlace } from '@/features/modules/types'

export type Forms = [string, string, string]
export interface ModuleText {
  places: Place[]
  hides: string[]
  keeps: string[]
  /** open cases: «3 замовлення чекають…» */
  waiting?: Forms
}
/** what differs from type to type, without the state */
type Described = SystemModule extends infer M ? (M extends SystemModule ? Omit<M, 'state' | 'enabled' | 'checkedAt' | 'places' | 'program'> : never) : never
export type ServiceModule = Exclude<Described, { type: 'file' }> & { id: ServiceModuleId } & ModuleText

const place = (section: string, adds: string): Place => ({ section, adds })
const KEYS = 'Ключі компаній'
const channel = (id: 'telegram' | 'whatsapp' | 'viber' | 'instagram' | 'email', name: string): ServiceModule => ({
  id,
  name,
  type: 'channel',
  channel: id,
  places: [place('Чати', `розмови в ${name}`), place('Замовлення', 'повідомлення клієнту')],
  hides: [`Нові повідомлення через ${name}`],
  keeps: ['Листування в чатах'],
  waiting: ['розмова чекає відповіді', 'розмови чекають відповіді', 'розмов чекають відповіді'],
})

export const SERVICE_MODULES: ServiceModule[] = [
  {
    id: 'kasa',
    name: 'Вчасно.Каса',
    type: 'fiscal',
    places: [place('Каса', 'фіскалізація, чеки, зміни'), place('Замовлення', '«Фіскалізувати», чек повернення')],
    hides: ['Кнопки «Фіскалізувати»', 'Автоматичні чеки після оплати'],
    keeps: ['Чеки й зміни', 'Внесення чека, виданого в кабінеті каси', KEYS],
    waiting: ['чек чекає фіскалізації', 'чеки чекають фіскалізації', 'чеків чекають фіскалізації'],
  },
  ...(['liqpay', 'monopay'] as const).map((id): ServiceModule => {
    const name = id === 'liqpay' ? 'LiqPay' : 'Monopay'
    return {
      id,
      name,
      type: 'payment',
      method: id,
      confirm: 'auto',
      places: [place('Замовлення', `посилання на оплату, спосіб «${name}»`), place('Каса', `оплати ${name}`)],
      hides: [`Спосіб оплати «${name}» у замовленні й касі`, 'Нові посилання на оплату'],
      keeps: ['Проведені оплати й чеки', KEYS],
      waiting: ['замовлення чекає оплати за посиланням', 'замовлення чекають оплати за посиланням', 'замовлень чекають оплати за посиланням'],
    }
  }),
  {
    id: 'terminal',
    name: 'Термінал',
    type: 'payment',
    method: 'card',
    confirm: 'manual',
    places: [place('Замовлення', 'спосіб «Термінал»'), place('Каса', 'оплата карткою на місці')],
    hides: ['Спосіб оплати «Термінал» у замовленні й касі'],
    keeps: ['Проведені оплати й чеки'],
    waiting: ['замовлення чекає оплати через термінал', 'замовлення чекають оплати через термінал', 'замовлень чекають оплати через термінал'],
  },
  ...(['privat', 'mono'] as const).map((id): ServiceModule => ({
    id,
    name: id === 'privat' ? 'Виписка ПриватБанку' : 'Виписка monobank',
    type: 'bankFeed',
    bank: id,
    places: [place('Банк', 'операції та залишки'), place('Замовлення', 'оплата за рахунком')],
    hides: ['Автоматичне завантаження виписки', id === 'privat' ? 'Звіряння виплат LiqPay' : 'Звіряння виплат Monopay і термінала'],
    keeps: ['Завантажені операції', 'Внесення надходження вручну', KEYS],
  })),
  {
    id: 'np',
    name: 'Нова Пошта',
    type: 'delivery',
    places: [place('Замовлення', '«Створити ТТН», маркування, відстеження'), place('Журнал замовлень', 'групове маркування ТТН')],
    hides: ['«Створити ТТН» і маркування', 'Відстеження посилок'],
    keeps: ['Створені ТТН', 'Номер ТТН можна вписати вручну', KEYS],
    waiting: ['замовлення чекає ТТН', 'замовлення чекають ТТН', 'замовлень чекають ТТН'],
  },
  channel('telegram', 'Telegram'),
  channel('whatsapp', 'WhatsApp'),
  channel('viber', 'Viber'),
  channel('instagram', 'Instagram'),
  channel('email', 'E-mail'),
  { id: 'sms', name: 'SMS', type: 'channel', channel: 'sms', places: [place('Повідомлення', 'запасний канал'), place('Вхід', 'код із SMS')], hides: ['Повідомлення клієнтам через SMS', 'Вхід за кодом із SMS'], keeps: ['Надіслані повідомлення', 'Ключ API'] },
  { id: 'edo', name: 'Вчасно.ЕДО', type: 'documents', places: [place('Замовлення', '«Надіслати у Вчасно.ЕДО»'), place('Зведені замовлення', 'рахунок у Вчасно.ЕДО'), place('Договори', 'надсилання на підпис')], hides: ['Надсилання у Вчасно.ЕДО'], keeps: ['Надіслані документи', KEYS] },
  { id: 'ai', name: 'ШІ', type: 'ai', places: [place('Чати', 'підказки, підсумок, автовідповіді'), place('Склад', '«Розпізнати документ»'), place('Довідка', 'відповіді на питання')], hides: ['Підказки й автовідповіді в чатах', 'Перевірка форми замовлення', '«Розпізнати документ» на складі', 'Поле «Запитати» в довідці'], keeps: ['Надіслані відповіді й журнал ШІ', 'Довідка і процеси', 'Ключ і налаштування'] },
  { id: 'baf', name: 'Імпорт із BAF', type: 'import', places: [place('Клієнти', 'перенесення контактів і компаній'), place('Номенклатура', 'перенесення позицій'), place('Замовлення', 'перенесення історії')], hides: ['Кнопка «Імпорт з BAF»'], keeps: ['Перенесені дані'] },
  { id: 'google', name: 'Google', type: 'signIn', places: [place('Вхід', '«Увійти через Google»')], hides: ['Кнопка «Увійти через Google»'], keeps: ['Вхід за e-mail і паролем', 'Ключ'] },
]

export const PROGRAM_TEXT: Record<ModulePlace, ModuleText> = {
  image: { places: [place('Редактор дизайну', 'обробка зображення')], hides: ['Ефект у редакторі дизайну'], keeps: ['Готові макети'] },
  preflight: { places: [place('Префлайт', 'перевірка файлів')], hides: ['Автоматична перевірка файлів'], keeps: ['Звіти префлайту'] },
  imposition: { places: [place('Імпозинг', 'спуск на аркуш')], hides: ['Автоматичний спуск'], keeps: ['Готові спуски'] },
  roll: { places: [place('Імпозинг', 'розкладка рулону DTF')], hides: ['Автоматична розкладка рулону'], keeps: ['Готові розкладки'] },
}
