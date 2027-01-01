import { useNavigate } from 'react-router'

import { Segmented } from '@/components/shared/Segmented'

const TABS = [
  { value: 'access', label: 'Права доступу', path: '/system/settings' },
  { value: 'designer', label: 'Редактор дизайну', path: '/system/settings/designer' },
  { value: 'chats', label: 'Чати', path: '/system/settings/chats' },
  { value: 'print', label: 'Друк', path: '/system/settings/print' },
  { value: 'messages', label: 'Повідомлення', path: '/system/settings/messages' },
  { value: 'discounts', label: 'Знижки', path: '/system/settings/discounts' },
  { value: 'rates', label: 'Курси валют', path: '/system/settings/rates' },
  { value: 'dictionaries', label: 'Довідники', path: '/system/settings/dictionaries' },
  { value: 'contracts', label: 'Договори', path: '/system/settings/contracts' },
  { value: 'config', label: 'Імпорт конфігурації', path: '/system/settings/import-config' },
] as const
export type SettingsTab = (typeof TABS)[number]['value']
export function SettingsTabs({ value }: { value: SettingsTab }) {
  const go = useNavigate()
  return <Segmented<SettingsTab> ariaLabel="Налаштування" className="w-full flex-wrap phone:flex-nowrap phone:justify-start phone:overflow-x-auto phone:*:flex-none" value={value} onChange={(v) => v !== value && void go(TABS.find((t) => t.value === v)!.path)} options={[...TABS]} />
}
