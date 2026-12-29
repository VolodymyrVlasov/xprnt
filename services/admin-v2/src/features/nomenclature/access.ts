import { useRole } from '@/features/auth/authStore'
import { CAPABILITIES } from '@/lib/permissions'

/** Номенклатура: only the admin writes; without «Фінансові дані» the server sends no cost and no multipliers. */
export function useNomAccess() {
  const role = useRole()
  return { canEdit: role === 'admin', canSeeFinance: CAPABILITIES[role].canSeeFinance }
}
