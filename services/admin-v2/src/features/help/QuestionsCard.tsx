import { Check, Plus } from 'lucide-react'
import { useNavigate } from 'react-router'

import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { showError } from '@/features/merged/showError'
import { Card } from '@/features/money/parts'
import { formatDateTime, plural } from '@/lib/format'

import { useCloseQuestion, useOpenQuestions } from './api'

/** «Без відповіді» (Help-Questions): what the help does not say; a new process closes the question */
export function QuestionsCard() {
  const q = useOpenQuestions(true)
  const close = useCloseQuestion()
  const navigate = useNavigate()
  return (
    <Card title="Без відповіді" count={q.data?.length}>
      {q.data?.map((x) => (
        <div key={x.id} className="flex items-center gap-4 border-b px-4 py-3 last:border-b-0 phone:flex-col phone:items-stretch phone:gap-3">
          <div className="min-w-0 flex-1">
            <div className="text-sm leading-5 font-medium break-words">{x.text}</div>
            <div className="num text-xs leading-5 text-muted-foreground">
              {x.page} · {x.author} · {formatDateTime(x.at)}
              {x.count > 1 && ` · ${x.count} ${plural(x.count, ['раз', 'рази', 'разів'])}`}
            </div>
          </div>
          <div className="flex flex-none gap-2">
            <Button variant="outline" size="sm" onClick={() => void navigate(`/help/new?question=${encodeURIComponent(x.id)}`)}>
              <Plus />
              Новий процес
            </Button>
            <Button variant="ghost" size="sm" disabled={close.isPending} onClick={() => close.mutate(x.id, { onError: showError('Не закрито') })}>
              <Check />
              Закрити
            </Button>
          </div>
        </div>
      ))}
      {q.data?.length === 0 && <p className="m-0 p-4 text-[13px] text-muted-foreground">Питань немає</p>}
      {q.isPending && <Skeleton className="m-4 h-24" />}
      {q.isError && <p className="m-0 p-4 text-[13px] text-destructive">Не вдалося завантажити питання</p>}
    </Card>
  )
}
