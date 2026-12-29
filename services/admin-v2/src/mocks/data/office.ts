import type { Office } from '../officeStore'

const rows = (key: string, names: string[]) => names.map((name, i) => ({ id: `${key}-${i + 1}`, name }))

/** rates of the National Bank: INVENTED for the prototype, the backend asks bank.gov.ua */
export const NBU = { date: '2026-11-25', rates: { EUR: 57.48, USD: 49.62 } }

// the texts of Володимир from BAF, 29.12.2026
const CONFIRM = `🖖 {client}, вітаємо!

‼️ Перевірте кожен пункт нижче: замовлення буде виготовлене саме у такому вигляді. Якщо виявите неточності або потрібно внести зміни, повідомте про це до оплати. Після оплати всі параметри вважаються остаточно погодженими.

🛒 Замовлення {order}

{items}

💸 Сума: {sum}
🚀 Готовність: {ready}
🏢 Доставка: {delivery}

{pay}`
const IN_WORK = `🦊 Дякуємо, Ваше замовлення у роботі!

🛒 Номер замовлення: {order}
🚀 Готовність: {ready}
🕛 Офіс закритого типу. Якщо забираєте замовлення самі, повідомте про візит за 10 хвилин: ми його підготуємо.

☀️ Гарного дня!`
const READY = `✔️ Ваше замовлення готове.

⚠️ Отримання за номером: {order}
✔️ {address}
✔️ {hours}
✔️ На Google Maps: {map}`

/** names of the printers are invented; the texts are proposals */
export const seedOffice = (): Omit<Office, 'version'> => ({
  print: {
    podil: {
      branchId: 'podil',
      agent: false,
      printers: [
        { id: 'pr-documents', name: 'Принтер документів', papers: ['a4'] },
        { id: 'pr-labels', name: 'Принтер наліпок', papers: ['label60x40', 'label80x80', 'label100x100'] },
        { id: 'pr-receipts', name: 'Чековий принтер', papers: ['roll58'] },
      ],
      forms: {
        invoice: { printerId: 'pr-documents', copies: 1, auto: false },
        waybill: { printerId: 'pr-documents', copies: 2, auto: false },
        ttn: { printerId: 'pr-documents', copies: 3, auto: false },
        reconciliation: { printerId: 'pr-documents', copies: 2, auto: false },
        label: { printerId: 'pr-labels', copies: 1, auto: false },
        marking100: { printerId: 'pr-labels', copies: 1, auto: false },
        receipt: { printerId: 'pr-receipts', copies: 1, auto: false },
      },
    },
  },
  messages: {
    templates: [
      { event: 'accepted', mode: 'manual', text: CONFIRM },
      { event: 'paid', mode: 'auto', text: IN_WORK },
      { event: 'readyPickup', mode: 'manual', text: READY },
      { event: 'readyDelivery', mode: 'manual', text: '{client}, замовлення {order} готове. Передаємо його в доставку, номер ТТН надішлемо окремо.' },
      { event: 'shipped', mode: 'auto', text: '{client}, замовлення {order} відправлено Новою Поштою. ТТН {ttn}.' },
      { event: 'canceled', mode: 'off', text: '{client}, замовлення {order} скасовано.' },
    ],
    first: 'last',
    spare: 'email',
    from: '09:00',
    till: '20:00',
  },
  discounts: { managerItemPct: 20, managerOrderPct: 20 },
  rates: {
    mode: 'manual',
    reservePct: 0,
    rates: { EUR: 55, USD: 50 },
    history: [
      { at: '2026-11-02T10:12:00', rates: { EUR: 55, USD: 50 }, author: 'Володимир Власов' },
      { at: '2026-09-14T11:40:00', rates: { EUR: 54.2, USD: 49.1 }, author: 'Павло Смолов' },
      { at: '2026-08-03T09:55:00', rates: { EUR: 53, USD: 48.5 }, author: 'Володимир Власов' },
    ],
  },
  reasons: {
    cancelReasons: rows('cancel', ['Клієнт відмовився', 'Не вдалося звʼязатися з клієнтом', 'Дубль замовлення', 'Немає матеріалу', 'Інше']),
    backReasons: rows('back', ['Помилка в макеті', 'Брак друку / обробки', 'Запит клієнта на зміни', 'Помилка менеджера', 'Немає матеріалу', 'Інше']),
    reprintReasons: rows('reprint', ['Брак друку', 'Брак порізки', 'Брак ламінації', 'Брак матеріалу', 'Помилка підготовки макета з нашої вини', 'Пошкодження при доставці']),
    refundReasons: rows('refund', ['Брак', 'Клієнт відмовився', 'Помилка в замовленні', 'Інше']),
  },
  suppliers: [
    { id: 'sp-pmu', name: 'ПМУ' },
    { id: 'sp-papirus', name: 'Папірус Україна' },
    { id: 'sp-fedrigoni', name: 'Fedrigoni' },
    { id: 'sp-antalis', name: 'Antalis Україна' },
    { id: 'sp-igepa', name: 'Igepa Україна' },
    { id: 'sp-ritrama', name: 'Ritrama Україна' },
    { id: 'sp-print', name: 'Принт-Сервіс' },
  ],
  sessions: {},
  passwordAt: {},
})
