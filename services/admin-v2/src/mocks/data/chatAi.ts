/** What the AI has «read» in the seeded conversations: examples in place of a model. Message n of chat ch-1 is «ch-1-n». */
import type { AiFact, AiPoint, AiSettings, ChatFlag } from '@/features/chats/aiTypes'

export interface ChatAiSeed {
  /** the draft answers this message; a later one needs a new draft */
  draft?: { to: string; variants: string[] }
  flag?: { of: string; flag: ChatFlag }
  summary?: { wants: AiPoint[]; agreed: AiPoint[]; open: AiPoint[] }
  facts?: AiFact[]
  order?: { product: string; quantity: number; diameter: number; file: { name: string; size: number }; quantityOf: string; fileOf: string }
  requisites?: { messageId: string; name: string; code: string; iban: string; address: string }
}

const p = (text: string, messageId: string): AiPoint => ({ text, messageId })
/** {price}, {qty}, {order}, {state}, {ready}, {sum} are filled in by the server from the calculator and the order */
export const CHAT_AI: Record<string, ChatAiSeed> = {
  'ch-1': {
    draft: {
      to: 'ch-1-10',
      variants: ['Ірино, замовлення {order} зараз у друці, за планом буде готове {ready}. Уточню в цеху, чи встигнемо до 10:00, і одразу напишу вам.', 'Дякую, реквізити отримали. Чи встигнемо завтра до 10:00, уточнюю в цеху й скоро відповім.'],
    },
    flag: { of: 'ch-1-10', flag: 'urgent' },
    summary: {
      wants: [p('Наліпки круглі Ø 50 мм, 1 000 шт, на світлі й чорні пакети', 'ch-1-3'), p('Забрати завтра зранку, до 10:00', 'ch-1-10')],
      agreed: [p('Матеріал: вініл', 'ch-1-2'), p('Макет перевірено, усе гаразд', 'ch-1-4'), p('Оплачено', 'ch-1-7'), p('Готовність завтра о 18:00', 'ch-1-8')],
      open: [p('Чи встигнемо до 10:00', 'ch-1-10'), p('Нова адреса для видаткової накладної', 'ch-1-9')],
    },
    facts: [
      { kind: 'qty', item: 'Наліпка кругла', value: 1000, messageId: 'ch-1-3' },
      { kind: 'deadline', value: '2026-11-26T10:00', messageId: 'ch-1-10' },
    ],
    requisites: { messageId: 'ch-1-9', name: 'ТОВ «Кавова гільдія»', code: '43517290', iban: 'UA54 3220 0100 0002 6005 3301 2244', address: 'Київ, вул. Антоновича, 48, оф. 5' },
  },
  'ch-2': {
    draft: {
      to: 'ch-2-1',
      variants: ['Добрий день! Круглі наліпки Ø 50 мм друкуємо цілими аркушами: {qty} шт коштують {price}. На який матеріал клеїтимете й коли потрібно?', 'Добрий день! {qty} круглих наліпок Ø 50 мм коштують {price}. Логотип отримали. Підкажіть, будь ласка, строк і доставку.'],
    },
    summary: {
      wants: [p('Наліпки круглі Ø 50 мм, 300 шт, з логотипом', 'ch-2-1'), p('Дізнатися ціну', 'ch-2-1')],
      agreed: [],
      open: [p('Матеріал', 'ch-2-1'), p('Строк', 'ch-2-1'), p('Доставка', 'ch-2-1')],
    },
    order: { product: 'Наліпки круглі', quantity: 300, diameter: 50, file: { name: 'logo_ranok.png', size: 655_360 }, quantityOf: 'ch-2-1', fileOf: 'ch-2-1' },
  },
  'ch-3': {
    draft: { to: 'ch-3-2', variants: ['Марто, дякуємо, файл отримали. Перевіримо якість банера й напишемо, чи можна друкувати.', 'Дякуємо! Банер отримали, перевіряємо.'] },
    summary: { wants: [p('Банер 3 × 1 м', 'ch-3-2')], agreed: [p('Замінити файл 150 dpi на кращий', 'ch-3-1')], open: [p('Перевірити новий файл', 'ch-3-2')] },
    facts: [{ kind: 'delivery', value: 'np', messageId: 'ch-3-1' }],
  },
  'ch-4': {
    summary: { wants: [p('Дізнатися, коли відправка календарів', 'ch-4-0')], agreed: [p('Відправка завтра зранку, надіслати ТТН', 'ch-4-1')], open: [] },
    facts: [{ kind: 'delivery', value: 'np', messageId: 'ch-4-0' }],
  },
  'ch-5': {
    summary: { wants: [p('Забрати листівки', 'ch-5-0')], agreed: [p('Готовність 25.11 о 16:00, повідомити', 'ch-5-1')], open: [] },
  },
  'ch-6': {
    summary: { wants: [p('Забрати наліпки сьогодні', 'ch-6-2')], agreed: [p('Наліпки готові', 'ch-6-0')], open: [p('До котрої можна забрати', 'ch-6-2')] },
  },
  'ch-7': {
    draft: {
      to: 'ch-7-2',
      variants: ['Іване, перепрошуємо, що довго не відповідали. Замовлення {order} чекає на оплату: {sum}. Після оплати друкуємо, за планом буде готове {ready}.', 'Іване, перепрошуємо за затримку з відповіддю. Уточнюю стан замовлення {order} і скоро напишу.'],
    },
    flag: { of: 'ch-7-2', flag: 'complaint' },
    summary: { wants: [p('Постер А2, 3 шт', 'ch-7-0')], agreed: [p('Макет прийнято', 'ch-7-1')], open: [p('Коли буде готово', 'ch-7-2')] },
    facts: [{ kind: 'qty', item: 'Постер А2', value: 3, messageId: 'ch-7-0' }],
  },
  'ch-8': {
    summary: { wants: [p('Візитки на чорному папері', 'ch-8-0')], agreed: [p('Чорний папір 300 г/м² є', 'ch-8-1')], open: [] },
  },
}

export const seedAiSettings = (): AiSettings => ({
  features: { draft: true, summary: true, order: true, check: true, requisites: true, flags: true, invoices: true, help: true },
  auto: { on: true, minutes: 5, topics: { status: true, ttn: true, hours: true, layout: true } },
  tone: 'Звертатися на «ви» й за іменем. Коротко, без вигуків. Не обіцяти знижок і строків, яких немає в замовленні.',
  model: 'haiku',
  server: '',
})
