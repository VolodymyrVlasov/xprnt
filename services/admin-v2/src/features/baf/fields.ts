/**
 * Fields a BAF list can fill. The aliases only make the first guess of a column: what a person chooses on step 2 is
 * stored with the columns of the file (features/import/columns), so another configuration of BAF needs no change here.
 */
import { guessMapping, type ImportField, type Mapping, missingFields } from '@/features/import/columns'

import type { BafKind } from './types'

const f = (key: string, label: string, aliases: string[], required = false): ImportField => ({ key, label, aliases, required })

export const KIND_LABEL: Record<BafKind, string> = { clients: 'Клієнти', items: 'Номенклатура', orders: 'Замовлення', lines: 'Вироби замовлень' }

export const FIELDS: Record<BafKind, ImportField[]> = {
  clients: [
    f('code', 'Код BAF', ['код', 'код контрагента', 'код baf'], true),
    f('name', 'Назва або ПІБ', ['найменування', 'назва', 'контрагент', 'назва або піб', 'піб'], true),
    f('fullName', 'Повна назва', ['повне найменування', 'повна назва', 'найменування повне', 'юридична назва', 'найменування для друку']),
    f('edrpou', 'ЄДРПОУ / ІПН', ['код за єдрпоу', 'єдрпоу', 'єдрпоу іпн', 'код єдрпоу', 'код за єдрпоу дрфо', 'ідентифікаційний код', 'іпн', 'інн', 'рнокпп']),
    f('phone', 'Телефон', ['телефон', 'телефони', 'номер телефону', 'контактний телефон']),
    f('email', 'Email', ['e mail', 'email', 'електронна пошта', 'адреса електронної пошти', 'пошта']),
    f('person', 'Контактна особа', ['контактна особа', 'основна контактна особа', 'контактні особи']),
    f('address', 'Юридична адреса', ['юридична адреса', 'адреса', 'фактична адреса']),
    f('iban', 'IBAN', ['основний банківський рахунок', 'iban', 'банківський рахунок', 'розрахунковий рахунок', 'рахунок']),
    f('note', 'Примітка', ['коментар', 'примітка', 'додаткова інформація']),
    f('role', 'Покупець чи постачальник', ['група', 'входить до групи', 'група контрагентів', 'тип контрагента', 'вид контрагента', 'покупець постачальник']),
  ],
  items: [
    f('code', 'Код', ['код', 'код номенклатури', 'код baf']),
    f('name', 'Назва', ['найменування', 'назва', 'номенклатура', 'повне найменування'], true),
    f('shortName', 'Коротка назва', ['коротка назва', 'коротке найменування']),
    f('article', 'Артикул', ['артикул']),
    f('group', 'Група', ['група', 'група номенклатури', 'входить до групи']),
    f('unit', 'Одиниця', ['одиниця', 'од', 'од виміру', 'одиниця виміру', 'базова одиниця', 'одиниця зберігання']),
    f('cost', 'Собівартість', ['собівартість', 'ціна закупівлі', 'закупівельна ціна', 'облікова ціна', 'ціна надходження']),
    f('stock', 'Залишок', ['залишок', 'кількість', 'кінцевий залишок', 'вільний залишок', 'в наявності']),
    f('supplier', 'Постачальник', ['постачальник', 'основний постачальник']),
    f('type', 'Товар чи послуга', ['тип номенклатури', 'тип', 'вид номенклатури', 'вид']),
    // «Ширина мм» is read without its «мм»
    f('width', 'Ширина, мм', ['ширина']),
    f('height', 'Висота, мм', ['висота']),
    f('rollLength', 'Довжина рулону, м', ['довжина рулону м', 'довжина рулону', 'метраж', 'метраж рулону']),
    f('description', 'Опис', ['опис']),
  ],
  orders: [
    f('number', 'Номер', ['номер', 'номер замовлення', 'замовлення', 'документ'], true),
    f('date', 'Дата', ['дата', 'дата замовлення', 'дата документа'], true),
    f('clientCode', 'Код клієнта', ['код контрагента', 'код клієнта', 'код покупця', 'контрагент код']),
    f('client', 'Клієнт', ['контрагент', 'клієнт', 'покупець', 'замовник']),
    f('total', 'Сума', ['сума', 'сума документа', 'сума замовлення', 'всього', 'разом'], true),
    f('paid', 'Оплачено', ['оплачено', 'сума оплати', 'оплата сума', 'оплачена сума']),
    f('state', 'Стан у BAF', ['стан', 'статус', 'стан замовлення', 'статус замовлення']),
    f('payment', 'Спосіб оплати', ['спосіб оплати', 'форма оплати', 'оплата', 'вид оплати']),
    f('deadline', 'Дедлайн', ['дата відвантаження', 'термін', 'термін виконання', 'дата виконання', 'дедлайн']),
    f('manager', 'Менеджер', ['менеджер', 'відповідальний', 'відповідальний менеджер']),
  ],
  lines: [
    f('number', 'Номер замовлення', ['номер замовлення', 'замовлення', 'замовлення покупця', 'номер', 'документ', 'номер документа'], true),
    f('date', 'Дата замовлення', ['дата замовлення', 'дата', 'дата документа']),
    f('name', 'Виріб', ['номенклатура', 'виріб', 'товар', 'найменування', 'назва', 'товар послуга'], true),
    f('qty', 'Кількість', ['кількість', 'к сть'], true),
    f('unit', 'Одиниця', ['одиниця', 'од', 'од виміру', 'одиниця виміру']),
    f('price', 'Ціна', ['ціна']),
    f('sum', 'Сума', ['сума', 'всього', 'разом'], true),
  ],
}

/** the list a file is: recognised by its columns, corrected on step 1 */
export function guessKind(headers: string[]): BafKind {
  const has = (kind: BafKind, ...keys: string[]) => {
    const m = guessMapping(headers, FIELDS[kind])
    return keys.every((k) => m.includes(k))
  }
  if (has('orders', 'number', 'date', 'total') && (has('orders', 'client') || has('orders', 'clientCode')) && !has('lines', 'qty')) return 'orders'
  if (has('lines', 'number', 'name', 'qty', 'sum') && !has('items', 'code')) return 'lines'
  if (has('orders', 'number', 'date', 'total')) return 'orders'
  if (has('items', 'name') && (has('items', 'code') || has('items', 'group')) && ['unit', 'cost', 'stock', 'article', 'type'].some((k) => has('items', k)) && !has('clients', 'edrpou') && !has('clients', 'phone')) return 'items'
  return 'clients'
}

/** labels of the columns the list cannot be imported without */
export function lacking(kind: BafKind, m: Mapping): string[] {
  const out = missingFields(m, FIELDS[kind]).map((x) => x.label)
  if (kind === 'orders' && !m.includes('client') && !m.includes('clientCode')) out.push('Клієнт')
  return out
}
