import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronDown, FlaskConical, Globe, LogOut, MapPin, MessageCircle, RotateCcw, ServerCrash, Timer, UserRound } from 'lucide-react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'

import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { logout, switchDemoBranchManager, switchDemoRole } from '@/features/auth/api'
import { useCurrentUser, userFullName, userInitials } from '@/features/auth/authStore'
import { useSessionStore } from '@/features/auth/sessionStore'
import { refreshChats } from '@/features/chats/api'
import { api } from '@/lib/api'
import { useDemoStore } from '@/lib/demo'
import { REAL_CHATS, REAL_ORDERS, REAL_PEOPLE } from '@/lib/env'
import { ROLE_LABEL, roleNames, ROLES, rolesOf } from '@/lib/permissions'
import type { Role } from '@/types'

export function Avatar({ initials }: { initials: string }) {
  return (
    <span className="grid size-8 flex-none place-items-center rounded-full bg-secondary text-xs font-semibold text-secondary-foreground">
      {initials}
    </span>
  )
}

/** Profile (avatar · name · role) + prototype «Демо» submenu. */
export function ProfileMenu() {
  const user = useCurrentUser()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const failServer = useDemoStore((s) => s.failServer)
  const setFailServer = useDemoStore((s) => s.setFailServer)
  const role = user.role.role
  const second = useQuery({ queryKey: ['demo', 'branch'], queryFn: () => api.get<{ on: boolean }>('/__demo/branch'), enabled: !REAL_PEOPLE }).data?.on ?? false

  const onSecond = async (on: boolean) => {
    try {
      await api.post('/__demo/branch', { on })
      await queryClient.invalidateQueries()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Не вдалося змінити')
    }
  }

  const onRole = async (r: string) => {
    try {
      await switchDemoRole(r as Role)
      toast.success(`Роль: ${ROLE_LABEL[r as Role]}`, { id: 'demo-role' })
    } catch {
      toast.error('Не вдалося змінити роль')
    }
  }

  const onReset = async () => {
    await api.post('/__demo/reset')
    localStorage.removeItem(`xprnt-recent-search:${user.id}`)
    await queryClient.invalidateQueries()
    toast.success('Демо-дані скинуто', { id: 'demo-reset' })
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="flex cursor-pointer items-center gap-2 rounded-md border-none bg-transparent py-1 pr-2 pl-1 text-left hover:bg-accent data-[state=open]:bg-accent">
        <Avatar initials={userInitials(user)} />
        <span className="flex flex-col">
          <span className="text-sm leading-[18px] font-medium">{userFullName(user)}</span>
          <span className="text-xs leading-4 text-muted-foreground">{roleNames(rolesOf(user))}</span>
        </span>
        <ChevronDown className="size-4 text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel className="flex flex-col">
          <span>{userFullName(user)}</span>
          <span className="text-xs font-normal text-muted-foreground">
            {roleNames(rolesOf(user))} · {user.email}
          </span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => navigate('/profile')}>
          <UserRound />
          Профіль
        </DropdownMenuItem>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <FlaskConical />
            Демо
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="w-64">
            {/* with real sign-in the role is the one of the person */}
            {!REAL_PEOPLE && (
              <>
                <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">Роль</DropdownMenuLabel>
                <DropdownMenuRadioGroup value={role} onValueChange={onRole}>
                  {ROLES.map((r) => (
                    <DropdownMenuRadioItem key={r} value={r}>
                      {ROLE_LABEL[r]}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
                <DropdownMenuSeparator />
              </>
            )}
            <DropdownMenuCheckboxItem
              checked={failServer}
              onSelect={(e) => e.preventDefault()}
              onCheckedChange={(v) => {
                setFailServer(Boolean(v))
                void queryClient.invalidateQueries()
              }}
            >
              <ServerCrash />
              Імітувати помилку сервера
            </DropdownMenuCheckboxItem>
            {!REAL_PEOPLE && (
              <DropdownMenuCheckboxItem checked={second} onSelect={(e) => e.preventDefault()} onCheckedChange={(v) => void onSecond(Boolean(v))}>
                <MapPin />
                Друга філія (приклад)
              </DropdownMenuCheckboxItem>
            )}
            {second && (
              <DropdownMenuItem onSelect={() => void switchDemoBranchManager()}>
                <UserRound />
                Увійти як менеджер «Оболоні»
              </DropdownMenuItem>
            )}
            {!REAL_ORDERS && (
              <DropdownMenuItem
                onSelect={async () => {
                  await api.post('/__demo/new-order')
                  await queryClient.invalidateQueries({ queryKey: ['orders'] })
                }}
              >
                <Globe />
                Нове замовлення з сайту
              </DropdownMenuItem>
            )}
            {!REAL_CHATS && (
              <DropdownMenuItem
                onSelect={async () => {
                  await api.post('/__demo/client-message')
                  await refreshChats(queryClient)
                }}
              >
                <MessageCircle />
                Повідомлення від клієнта
              </DropdownMenuItem>
            )}
            <DropdownMenuItem onSelect={() => useSessionStore.getState().setIdle()}>
              <Timer />
              Показати «Ви ще тут?»
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={onReset}>
              <RotateCcw />
              Скинути демо-дані
            </DropdownMenuItem>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onSelect={async () => {
            await logout()
            navigate('/login', { replace: true })
          }}
        >
          <LogOut />
          Вийти
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
