import { useNavigate } from 'react-router'

import { Segmented } from '@/components/shared/Segmented'
import { notImplemented } from '@/lib/notImplemented'

const TABS = [
  { value: 'general', label: 'Загальні' },
  { value: 'users', label: 'Користувачі' },
  { value: 'access', label: 'Права доступу', path: '/system/settings' },
  { value: 'designer', label: 'Редактор дизайну', path: '/system/settings/designer' },
  { value: 'modules', label: 'Модулі', path: '/system/settings/modules' },
  { value: 'payments', label: 'Каса і банк', path: '/system/settings/payments' },
  { value: 'chats', label: 'Чати', path: '/system/settings/chats' },
  { value: 'delivery', label: 'Доставка', path: '/system/settings/delivery' },
  { value: 'integrations', label: 'Інтеграції', path: '/system/settings/integrations' },
]
export function SettingsTabs({ value }: { value: 'access' | 'designer' | 'modules' | 'chats' | 'payments' | 'delivery' | 'integrations' }) {
  const go = useNavigate()
  const open = (v: string) => {
    const path = TABS.find((t) => t.value === v)?.path
    if (path) void go(path)
    else notImplemented('Розділ налаштувань')
  }
  return <Segmented ariaLabel="Налаштування" className="w-full" value={value} onChange={(v: string) => v !== value && open(v)} options={TABS} />
}
