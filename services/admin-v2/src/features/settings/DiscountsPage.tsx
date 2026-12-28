import { InputWithUnit, Field } from '@/components/ui/field'
import { Card } from '@/features/money/parts'
import { usePageTitle } from '@/lib/usePageTitle'

import { useDiscountSettings, useSaveDiscounts } from './api'
import { SaveBar, SettingsPage } from './SettingsShell'
import { useDraft } from './useDraft'

/** «Налаштування» → «Знижки» (/system/settings/discounts, Set-Discounts). There is no automatic discount: his decision of 26.12.2026 */
export function DiscountsPage() {
  usePageTitle('Налаштування: знижки')
  const saved = useDiscountSettings().data
  const save = useSaveDiscounts()
  const { value: s, dirty, up, reset } = useDraft(saved)
  const field = (label: string, key: 'managerItemPct' | 'managerOrderPct') => (
    <Field label={label}>
      <InputWithUnit
        unit="%"
        inputMode="numeric"
        aria-label={label}
        value={s![key]}
        onChange={(e) => {
          const n = Number(e.target.value.replace(/\D/g, ''))
          if (n <= 100) up((v) => ({ ...v, [key]: n }))
        }}
      />
    </Field>
  )
  return (
    <SettingsPage tab="discounts" ready={Boolean(s)} bar={<SaveBar name="Знижки" dirty={dirty} save={() => save(s!)} reset={reset} />}>
      <div className="grid flex-none grid-cols-2 phone:grid-cols-1 items-start gap-4">
        <Card title="Найбільша ручна знижка менеджера">
          <div className="grid grid-cols-2 gap-3 p-4">
            {s && field('На позицію', 'managerItemPct')}
            {s && field('На замовлення', 'managerOrderPct')}
          </div>
        </Card>
      </div>
    </SettingsPage>
  )
}
