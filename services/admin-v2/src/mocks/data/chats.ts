/** Seed of «Чати» as on the Chat-* boards (demo «now» is 25.11.2026 14:20). People and messages are invented. */
import type { ChatMessage, ChatSettings, Channel, EventMatrix, RoomMessage } from '@/features/chats/types'
import type { Contact } from '@/types/clients'

import { seedAiSettings } from './chatAi'
import { EMPLOYEE_ID } from './employees'

export interface StoredChat {
  id: string
  contactId: string | null
  identities: { channel: Channel; address: string }[]
  messages: ChatMessage[]
  orderNumber: string | null
  assigneeId: string | null
  /** user → the moment of the last message they have seen */
  readAt: Record<string, string>
  /** the last message of the client that needs no answer */
  settledAt: string | null
  /** the message the AI must not answer by itself: the manager does it */
  aiHeld?: string | null
}
export interface StoredRoom {
  id: string
  kind: 'group' | 'direct'
  title: string
  /** null = the whole team */
  memberIds: string[] | null
  messages: (RoomMessage & { authorId: string })[]
}

const { volodymyr, iryna, sasha, diana, pavlo } = EMPLOYEE_ID
const ON = { admin: true, manager: true, prepress: true, postpress: true }
const OFFICE = { admin: true, manager: true, prepress: false, postpress: false }
const OFF = { admin: false, manager: false, prepress: false, postpress: false }
export const seedEvents = (): EventMatrix => ({
  client_message: { ...OFFICE },
  waiting: { ...OFFICE },
  mention: { ...ON },
  colleague_message: { ...ON },
  assigned: { ...ON },
  status: { ...ON },
  urgent: { ...ON },
  payment_error: { ...OFFICE },
  unknown_payment: { ...OFFICE },
  preflight: { ...OFFICE, prepress: true },
  breakdown: { ...OFFICE },
  // the keys are of the admin
  module: { ...OFF, admin: true },
  // Володимир, 27.12.2026: new orders must not fill the list of chats
  new_order: { ...OFF },
})

export const seedChatSettings = (): ChatSettings => {
  const ch = (channel: Channel, account: string) => ({ channel, account, connected: true, enabled: true, checkedAt: new Date(2026, 10, 25, 14, 15).toISOString() })
  return {
    channels: [ch('telegram', '+380730472212'), ch('whatsapp', '+380730472212'), ch('viber', 'Чат-бот'), ch('instagram', 'Обліковий запис Instagram'), ch('email', 'Скринька замовлень')],
    access: {
      admin: { clients: 'reply', scope: 'all', first: 'clients' },
      manager: { clients: 'reply', scope: 'all', first: 'clients' },
      prepress: { clients: 'none', scope: 'all', first: 'internal' },
      postpress: { clients: 'none', scope: 'all', first: 'internal' },
    },
    byOrder: true,
    defaultAssigneeId: iryna,
    slaMinutes: 15,
    events: seedEvents(),
    auto: { on: true, text: 'Дякуємо за повідомлення! Працюємо пн–пт 10:00–19:00, відповімо в робочий час.' },
    templates: [
      { id: 'tpl-ready', name: 'Замовлення готове', text: 'Добрий день, {client}! Замовлення {order} готове. Забрати можна {ready}.', whatsapp: 'approved' },
      { id: 'tpl-pay', name: 'Чекаємо на оплату', text: '{client}, замовлення {order} на {sum} чекає на оплату.', whatsapp: 'approved' },
      { id: 'tpl-layout', name: 'Потрібен інший макет', text: 'Макет до замовлення {order} має низьку якість. Надішліть, будь ласка, інший файл.', whatsapp: 'review' },
      { id: 'tpl-hours', name: 'Графік роботи', text: 'Працюємо пн–пт 10:00–19:00, вул. Ярославська, 20/14.', whatsapp: null },
    ],
    ai: seedAiSettings(),
  }
}

const at = (day: number, hm: string) => {
  const [h, m] = hm.split(':').map(Number)
  return new Date(2026, 10, day, h, m).toISOString()
}
/** Drawn pictures in place of photos. */
const picture = (bg: string, body: string) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240" width="240" height="240"><rect width="240" height="240" fill="${bg}"/>${body}</svg>`)}`
const LABEL = '<circle cx="120" cy="130" r="36" fill="#fff"/><circle cx="120" cy="130" r="30" fill="none" stroke="#6b3f22" stroke-width="3"/><path d="M106 126h24v8a12 12 0 0 1-24 0zM130 128h5a4 4 0 0 1 0 9h-6" fill="none" stroke="#6b3f22" stroke-width="3"/>'
const PICTURES: Record<string, string> = {
  'paket_foto.jpg': picture('#d9d4cc', `<path d="M66 40h108l8 168H58z" fill="#b98a5a"/><path d="M66 40h108l2 22H64z" fill="#a5784b"/>${LABEL}`),
  'nalipka_na_paketi.jpg': picture('#c3cdc6', `<path d="M40 60h160v150H40z" fill="#2f3b37"/>${LABEL}`),
  'logo_ranok.png': picture('#fff7e8', '<circle cx="120" cy="120" r="80" fill="#f2a93b"/><path d="M56 132a64 64 0 0 1 128 0z" fill="#fff"/><path d="M40 146h160" stroke="#7a3b12" stroke-width="8"/>'),
}
type Line = [channel: Channel, day: number, time: string, text: string, who?: 'me' | 'sys', file?: [string, number]]

export function seedChats(contacts: Contact[]): StoredChat[] {
  const chat = (id: string, name: string | null, addresses: Partial<Record<Channel, string>>, orderNumber: string | null, lines: Line[], p: { seen?: number; settled?: boolean } = {}): StoredChat[] => {
    const c = name ? contacts.find((x) => x.name === name) : undefined
    if (name && !c) return []
    const phone = c?.points.find((x) => x.kind === 'phone')?.value ?? ''
    const messages: ChatMessage[] = lines.map(([channel, day, time, text, who, file], i) => ({ id: `${id}-${i}`, channel, direction: who === 'me' ? 'out' : who === 'sys' ? 'system' : 'in', text, at: at(day, time), author: who === 'me' ? 'Ірина Кардаш' : null, orderNumber, ...(who === 'me' ? { read: true } : {}), ...(file ? { file: { name: file[0], size: file[1], ...(PICTURES[file[0]] ? { preview: PICTURES[file[0]] } : {}) } } : {}) }))
    // `seen` = how many of the last messages nobody has opened yet
    const read = messages.at(-1 - (p.seen ?? 0))?.at ?? at(1, '00:00')
    return [{ id, contactId: c?.id ?? null, identities: Object.entries(addresses).map(([channel, a]) => ({ channel: channel as Channel, address: a || phone })), messages, orderNumber, assigneeId: null, readAt: { [volodymyr]: read, [iryna]: read, [sasha]: read, [diana]: read, [pavlo]: read }, settledAt: p.settled ? read : null }]
  }
  return [
    ...chat('ch-1', 'Ірина Мельник', { telegram: '', whatsapp: '', email: 'i.melnyk@kava-guild.ua' }, 'W-2481', [
      ['telegram', 23, '11:08', 'Вітаю! Хочемо наліпки на такі пакети', undefined, ['paket_foto.jpg', 1_887_437]],
      ['telegram', 23, '11:09', 'На чорних теж мають триматися', undefined, ['nalipka_na_paketi.jpg', 2_202_010]],
      ['telegram', 23, '11:20', 'Вітаю! Так, підійдуть вінілові. Вимоги до макета: https://example.com/vymohy-do-maketu', 'me'],
      ['email', 24, '16:20', 'Добрий день! Кольори з брендбуку: https://example.com/kava-guild/brandbook. Надсилаю макет наліпок, потрібно 1 000 штук.', undefined, ['nalipky_50mm.pdf', 2_516_582]],
      ['email', 24, '16:48', 'Дякуємо! Макет перевірено, усе гаразд. Рахунок і посилання на оплату в листі.', 'me'],
      ['email', 25, '09:14', 'Замовлення W-2481 створено', 'sys'],
      ['email', 25, '10:35', 'Надсилаю платіжну інструкцію', undefined, ['platizhka_W-2481.pdf', 188_416]],
      ['telegram', 25, '14:02', 'Вітаю, це Ірина з «Кавової гільдії». Оплатила, коли буде готово?'],
      ['telegram', 25, '14:05', 'Вітаю! Друкуємо сьогодні, готово буде завтра о 18:00.', 'me'],
      ['email', 25, '14:09', 'І реквізити для видаткової накладної, у нас змінилася адреса', undefined, ['rekvizyty.pdf', 96_256]],
      ['telegram', 25, '14:16', 'А можна завтра зранку, до 10:00?'],
    ], { seen: 1 }),
    ...chat('ch-2', null, { instagram: '@ranok.coffee' }, null, [
      ['instagram', 25, '14:10', 'Добрий день!'],
      ['instagram', 25, '14:11', 'Скільки коштують 300 круглих наліпок? Діаметр 50, з логотипом', undefined, ['logo_ranok.png', 655_360]],
    ], { seen: 1 }),
    ...chat('ch-3', 'Марта Олійник', { viber: '', email: 'marta@brava.studio' }, 'W-2480', [
      ['viber', 25, '11:02', 'Вітаю! У макеті банера 150 dpi, зблизька буде видно пікселі. Маєте файл у кращій якості?', 'me'],
      ['viber', 25, '13:50', 'Так, зараз знайду'],
      ['viber', 25, '13:52', 'Надсилаю банер у кращій якості', undefined, ['banner_3x1_v2.pdf', 48_234_496]],
    ], { seen: 2 }),
    ...chat('ch-4', 'Дмитро Козак', { email: 'd.kozak@agro-skhid.ua' }, 'W-2477', [
      ['email', 25, '11:05', 'Календарі: коли відправка?'],
      ['email', 25, '11:30', 'Відправимо завтра зранку, ТТН надішлю', 'me'],
    ]),
    ...chat('ch-5', 'Софія Лисенко', { whatsapp: '', email: 'sofia@vidkryte.org' }, 'O-0936', [
      ['whatsapp', 24, '11:05', 'Замовила листівки. Коли зможемо забрати?'],
      ['whatsapp', 24, '11:12', 'Готово буде завтра о 16:00, повідомимо.', 'me'],
      ['whatsapp', 24, '11:20', 'Дякую, чекаємо'],
    ], { settled: true }),
    ...chat('ch-6', 'Оксана Гуменюк', { telegram: '' }, 'W-2476', [
      ['telegram', 24, '10:31', 'Наліпки готові, можна забирати або відправимо Новою поштою', 'me'],
      ['telegram', 24, '10:40', 'Добре, передзвоню'],
      ['telegram', 25, '14:18', 'Доброго дня! До котрої сьогодні можна забрати наліпки?'],
    ], { seen: 1, settled: true }),
    ...chat('ch-7', 'Іван Петренко', { viber: '' }, 'W-2490', [
      ['viber', 24, '09:50', 'Надсилаю постер А2, потрібно 3 штуки', undefined, ['poster_a2.pdf', 9_437_184]],
      ['viber', 24, '10:04', 'Макет прийнято, дякуємо', 'me'],
      ['viber', 25, '14:08', 'Втретє питаю: коли буде мій постер? Ніхто не відповідає'],
    ], { seen: 1 }),
    ...chat('ch-8', 'Роман Мельничук', { instagram: '@melnychuk.rs' }, 'O-0941', [
      ['instagram', 22, '12:15', 'Чи є чорний папір для візиток?'],
      ['instagram', 22, '12:31', 'Так, є 300 г/м²', 'me'],
    ]),
  ]
}

export function seedRooms(): StoredRoom[] {
  const msg = (id: string, authorId: string, author: string, role: string, day: number, time: string, text: string, file?: [name: string, size: number]) => ({ id, kind: 'message' as const, authorId, author, role, text, at: at(day, time), ...(file ? { file: { name: file[0], size: file[1], ...(PICTURES[file[0]] ? { preview: PICTURES[file[0]] } : {}) } } : {}) })
  return [
    { id: 'shop', kind: 'group', title: 'Цех', memberIds: null, messages: [msg('s1', sasha, 'Олександр Самек', 'друкар', 25, '13:22', 'Коли звільниться гільйотина?'), msg('s2', diana, 'Діана Кутова', 'постобробник', 25, '13:40', 'Гільйотина вільна після 15:00'), msg('s3', diana, 'Діана Кутова', 'постобробник', 25, '13:41', 'Зразок наліпки на пакеті, колір звірила', ['nalipka_na_paketi.jpg', 2_202_010])] },
    { id: 'all', kind: 'group', title: 'Загальний', memberIds: null, messages: [msg('a1', pavlo, 'Павло Смолов', 'адміністратор', 25, '12:05', 'Завтра буду з 12:00'), msg('a2', pavlo, 'Павло Смолов', 'адміністратор', 25, '12:06', '', ['hrafik_hruden.pdf', 143_360])] },
    { id: 'd1', kind: 'direct', title: '', memberIds: [iryna, sasha], messages: [msg('d11', sasha, 'Олександр Самек', 'друкар', 25, '11:20', 'Листівки O-0936 на столі видачі'), msg('d12', iryna, 'Ірина Кардаш', 'менеджер', 25, '11:26', 'Дякую, передам клієнтці')] },
  ]
}
