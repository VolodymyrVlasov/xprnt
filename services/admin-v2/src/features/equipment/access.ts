import { useRole } from '@/features/auth/authStore'
import { CAPABILITIES } from '@/lib/permissions'

/**
 * Обладнання: admin edits; manager, prepress and postpress open everything read-only but may create events
 * and open training materials. Without «Фінансові дані» amortisation, cost, multipliers, rounding and margin
 * are hidden; without «Вартість у замовленнях» the prices too. The mocks do not filter by role (no existing
 * handler does), so this is UI-only.
 */
export function useEquipmentAccess() {
  const role = useRole()
  const caps = CAPABILITIES[role]
  return { canEdit: role === 'admin', canSeeFinance: caps.canSeeFinance, canSeePrices: caps.canSeePrices, canCreateEvents: true }
}
