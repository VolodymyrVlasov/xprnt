import { useState } from 'react'

import { Input } from '@/components/ui/input'

/** «930», «9:30», «9» → «09:30», «09:00»; null — not a time */
function parseTime(text: string): string | null {
  const m = /^(\d{1,2})(?:[:.,\s]?(\d{2}))?$/.exec(text.trim())
  if (!m || Number(m[1]) > 23 || Number(m[2] ?? 0) > 59) return null
  return `${m[1].padStart(2, '0')}:${m[2] ?? '00'}`
}

/** Time ГГ:ХХ, always 24 hours (the native field follows the language of the system). */
export function TimeInput({ value, onChange, ...props }: Omit<React.ComponentProps<'input'>, 'value' | 'onChange' | 'type'> & { value: string; onChange: (v: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  const commit = () => {
    const t = draft === null ? null : parseTime(draft)
    if (t && t !== value) onChange(t)
    setDraft(null)
  }
  return <Input inputMode="numeric" placeholder="ГГ:ХХ" maxLength={5} {...props} className="num" value={draft ?? value} onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && commit()} />
}
