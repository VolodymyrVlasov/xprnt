import { formatInt } from '@/lib/format'
import type { Order } from '@/types'

import type { AiFact, AiTopic, FormDiff } from './aiTypes'
import { dayTime } from './view'

export const TOPIC_LABEL: Record<AiTopic, string> = {
  status: 'Стан замовлення й час готовності',
  ttn: 'Номер ТТН',
  hours: 'Адреса й графік',
  layout: 'Вимоги до макета',
}
export const FLAG_LABEL = { complaint: 'Скарга', urgent: 'Терміново' } as const
export const DELIVERY_LABEL = { np: 'Нова Пошта', pickup: 'самовивіз', taxi: 'таксі' } as const

/** a wish to change something is never answered by itself */
const CHANGE = /встигн|раніше|швидше|до \d{1,2}(:\d\d)?(\s|\?|$)|знижк|дешевш|змін|замін|скасу|ще \d+|скільки кошту|ціна/iu
const TOPICS: [AiTopic, RegExp][] = [
  ['ttn', /ттн|трек|номер (накладної|посилки)/iu],
  ['hours', /графік|адрес|працюєте|до котрої|о котрій|де (ви|вас)/iu],
  ['layout', /вимог\S* до макет|(який|якому|в якому) формат/iu],
  ['status', /(коли|чи|вже|уже).*(готов|забрати)|стан замовлення|де (моє|наше) замовлення/iu],
]
/** the typical question of a message; null = a person must read it */
export const topicOf = (text: string): AiTopic | null => (CHANGE.test(text) ? null : (TOPICS.find(([, re]) => re.test(text))?.[0] ?? null))
export const isGreeting = (text: string) => /^(добрий|доброго|добридень|вітаю|привіт|дякую)[^?]{0,20}$/iu.test(text.trim())

/** The form against the conversation: every contradiction, with the message where the client said it. */
export function compareForm(facts: AiFact[], order: Pick<Order, 'finish_at' | 'delivery'>, items: { name: string; qty: number; unit: string }[]): FormDiff[] {
  return facts.flatMap((f): FormDiff[] => {
    const { messageId } = f
    if (f.kind === 'qty') {
      const item = items.find((i) => i.name.toLowerCase().includes(f.item.toLowerCase()))
      if (!item) return [{ label: 'Виріб', said: f.item, form: 'немає', messageId }]
      return item.qty === f.value ? [] : [{ label: `${item.name}, тираж`, said: `${formatInt(f.value)} ${item.unit}`, form: `${formatInt(item.qty)} ${item.unit}`, messageId }]
    }
    if (f.kind === 'deadline') return order.finish_at && new Date(order.finish_at) <= new Date(f.value) ? [] : [{ label: 'Строк', said: dayTime(f.value), form: order.finish_at ? dayTime(order.finish_at) : 'не вказано', messageId }]
    return order.delivery.type === f.value ? [] : [{ label: 'Доставка', said: DELIVERY_LABEL[f.value], form: DELIVERY_LABEL[order.delivery.type as keyof typeof DELIVERY_LABEL] ?? order.delivery.type, messageId }]
  })
}
