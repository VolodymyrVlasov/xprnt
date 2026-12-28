import { Keyboard } from 'lucide-react'

import { Kbd } from '@/components/shared/Kbd'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'

const MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)
const MOD = MAC ? '⌘' : 'Ctrl'

type Key = string
const GROUPS: Array<{ title: string; rows: Array<[string, Key[], string?]> }> = [
  {
    title: 'Глобальні',
    rows: [
      ['Глобальний пошук', [MOD, 'K']],
      ['Довідка сторінки', ['F1']],
      ['Гарячі клавіші', ['?']],
      ['Закрити вікно, меню, панель', ['Esc']],
    ],
  },
  {
    title: 'Журнал замовлень',
    rows: [
      ['Нове замовлення', ['N']],
      ['Відкрити замовлення', ['Enter']],
      ['Відкрити в новій вкладці', [MOD, 'Enter']],
      ['Прокрутити на екран вгору / вниз', ['PageUp', 'PageDown'], '/'],
      ['Перейти на вкладку 1…9', [MOD, '1…9']],
      ['Сусідня вкладка (фокус на вкладках)', ['←', '→'], '/'],
    ],
  },
  {
    title: 'Вибір',
    rows: [
      ['Перейти між рядками', ['↑', '↓'], '/'],
      ['Додати / прибрати рядок', [MOD, 'клік'], '+'],
      ['Вибрати діапазон', ['Shift', 'клік'], '+'],
      ['Вибрати всі завантажені', [MOD, 'A']],
      ['Зняти вибір', ['Esc']],
    ],
  },
  {
    title: 'Дії',
    rows: [
      ['Створити на підставі', ['F9']],
      ['Друковані форми', [MOD, 'P']],
      ['Контекстне меню рядка', ['Shift', 'F10']],
    ],
  },
]

/** Orders-Shortcuts: «?» outside inputs. Dialog 640 px, two columns of groups. */
export function ShortcutsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[640px] gap-5 sm:max-w-[640px]">
        <div className="flex items-center gap-2">
          <Keyboard className="size-5 text-muted-foreground" />
          <DialogTitle className="text-xl leading-7 tracking-[-0.01em]">Гарячі клавіші</DialogTitle>
        </div>
        <div className="grid grid-cols-2 phone:grid-cols-1 gap-x-8 gap-y-5">
          {GROUPS.map((g) => (
            <div key={g.title} className="flex flex-col gap-2">
              <span className="anno">{g.title}</span>
              {g.rows.map(([label, keys, sep]) => (
                <div key={label} className="flex items-center justify-between gap-3 text-sm">
                  <span>{label}</span>
                  <span className="flex items-center gap-1">
                    {keys.map((k, i) => (
                      <span key={k} className="flex items-center gap-1">
                        {i > 0 && sep && <span className="text-xs text-muted-foreground">{sep}</span>}
                        <Kbd>{k}</Kbd>
                      </span>
                    ))}
                  </span>
                </div>
              ))}
            </div>
          ))}
        </div>
        <p className="m-0 text-[13px] leading-[18px] text-muted-foreground">
          На Windows замість ⌘ — Ctrl. Клавіші не працюють, поки курсор у полі вводу.
        </p>
      </DialogContent>
    </Dialog>
  )
}
