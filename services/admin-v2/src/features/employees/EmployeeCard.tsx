import { CircleAlert } from 'lucide-react'
import { useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { toast } from 'sonner'

import { LeaveGuard } from '@/components/shared/LeaveGuard'
import { StateBlock } from '@/components/shared/StateBlock'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { useRole } from '@/features/auth/authStore'
import { useBranchScope } from '@/features/branches/scope'
import { ClientCard } from '@/features/clients/ClientScreen'
import { ApiError } from '@/lib/api'

import { type EmployeesState, useEmployees, useSaveEmployee } from './api'
import { fullName } from './view'
import { blankEmployee, missingIn, WorkForm } from './WorkForm'

/** /system/employees/:id — the card of the person with «Робота» open; «new» — a new person. */
export function EmployeeCard() {
  const { id = '' } = useParams()
  const q = useEmployees()
  const found = q.data?.employees.find((e) => e.id === id)
  if (!q.data && !q.isError) return <Skeleton className="h-[480px] rounded-lg" />
  if (q.data && id === 'new') return <NewEmployee data={q.data} />
  if (!found)
    return (
      <section className="flex flex-1 rounded-lg border bg-card">
        <StateBlock className="flex-1" tone="error" icon={<CircleAlert />} title="Працівника не знайдено" />
      </section>
    )
  return <ClientCard mode="contacts" id={found.contactId} start="work" />
}

function NewEmployee({ data }: { data: EmployeesState }) {
  const { multi, branchId } = useBranchScope()
  const admin = useRole() === 'admin'
  const navigate = useNavigate()
  const save = useSaveEmployee()
  const [initial] = useState(() => blankEmployee(data, branchId, admin))
  const [e, setE] = useState(initial)
  const leaving = useRef(false)
  const up = (p: Partial<typeof e>) => setE((x) => ({ ...x, ...p }))
  const submit = () =>
    save.mutate(
      { id: 'new', body: e },
      {
        onSuccess: (saved) => {
          toast.success(`${fullName(saved)}: збережено`)
          leaving.current = true
          navigate(`/system/employees/${saved.id}`, { replace: true })
        },
        onError: (x) => toast.error('Не вдалося зберегти', { description: x instanceof ApiError ? x.detail : undefined }),
      },
    )
  const text = (key: 'name' | 'lastname' | 'phone' | 'email', label: string, more?: React.ComponentProps<'input'>) => (
    <Field label={label}>
      <Input value={e[key]} aria-label={label} onChange={(x) => up({ [key]: x.target.value })} {...more} />
    </Field>
  )
  return (
    <>
      <div className="flex min-h-9 items-center gap-2">
        <Button disabled={e === initial || missingIn(e, multi) !== null || save.isPending} onClick={submit}>
          Додати
        </Button>
        <Button variant="outline" onClick={() => navigate('/system/employees')}>
          Скасувати
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto phone:flex-none">
        <div className="max-w-[560px]">
          <WorkForm
            data={data}
            employee={null}
            value={e}
            onChange={up}
            person={
              <>
                <div className="grid grid-cols-2 gap-2.5">
                  {text('lastname', 'Прізвище', { autoFocus: true })}
                  {text('name', 'Імʼя')}
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  {text('phone', 'Телефон', { type: 'tel', className: 'num' })}
                  {text('email', 'E-mail', { type: 'email' })}
                </div>
              </>
            }
          />
        </div>
      </div>
      <LeaveGuard dirty={e !== initial} name={fullName(e) || 'Новий працівник'} passing={leaving} />
    </>
  )
}
