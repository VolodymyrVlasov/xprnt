import { createContext, useContext } from 'react'
import { createPortal } from 'react-dom'

import { SaveBar } from '@/features/settings/SettingsShell'

/** place of «Зберегти» and «Скасувати» over the list: the buttons belong to the settings of the chosen module */
export const BarSlot = createContext<HTMLElement | null>(null)
export function ModuleBar(p: React.ComponentProps<typeof SaveBar>) {
  const slot = useContext(BarSlot)
  return slot && createPortal(<SaveBar {...p} />, slot)
}
const nothing = async () => undefined
/** a module without settings of its own */
export const EmptyBar = () => <ModuleBar name="" dirty={false} save={nothing} reset={() => undefined} />
