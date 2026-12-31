/**
 * Seed of «Працівники» and of the norms (specs/31-employees.md). Five people of 27.12.2026.
 * Both printers print on every machine (his answer of 27.12.2026), the post-press differs. The norms of time
 * are MOCK DATA until Володимир confirms them.
 */
import { distribute } from '@/features/production/model/shifts'
import type { Employee, OpKind, PlanSettings, ShiftMap, SkillLevel, WorkOp, WorkSchedule } from '@/features/production/types'

import { SEED_BRANCHES } from './companies'

export const PLAN_SETTINGS: PlanSettings = { bufferMin: 60, cutoff: '12:00', standardReady: '18:00', useReserve: false, backupGainMin: 120 }

/** the free hours of the reserve, already divided equally for the first four weeks of the demo */
export const seedShifts = (): ShiftMap =>
  distribute(seedEmployees(), SEED_BRANCHES[0].hours, { branchId: SEED_BRANCHES[0].id, ids: [EMPLOYEE_ID.pavlo, EMPLOYEE_ID.volodymyr], from: '2026-11-23', to: '2026-12-20', minShiftMin: 180, maxWeekMin: null, equalDays: true }).shifts

const MF = [1, 2, 3, 4, 5]
const week = (days: number[], start: string, end: string) => Object.fromEntries(days.map((d) => [d, { start, end }]))

export const SCHEDULES: WorkSchedule[] = [
  { id: 'ws-52', name: 'Пн–Пт, 10:00–19:00', rule: { type: 'weekly', from: '2026-11-23', weeks: [week(MF, '10:00', '19:00')] } },
  { id: 'ws-22', name: '2 через 2', rule: { type: 'cycle', from: '2026-11-23', on: 2, off: 2, start: '10:00', end: '19:00' } },
]

/** the first four are the demo logins (db.ts DEMO_USERS) */
export const EMPLOYEE_ID = {
  volodymyr: 'u0000000-0000-4000-8000-000000000001',
  iryna: 'u0000000-0000-4000-8000-000000000002',
  sasha: 'u0000000-0000-4000-8000-000000000003',
  diana: 'u0000000-0000-4000-8000-000000000004',
  pavlo: 'u0000000-0000-4000-8000-000000000005',
}

export function seedEmployees(): Employee[] {
  const base = { scheduleId: 'ws-52', otherJob: null, absences: [], branchId: SEED_BRANCHES[0].id, extraBranchIds: [] as string[] }
  const people: Array<Omit<Employee, 'roles' | 'contactId'>> = [
    { ...base, id: EMPLOYEE_ID.iryna, name: 'Ірина', lastname: 'Кардаш', title: 'Менеджер', phone: '+380503318842', email: 'i.kardash@xprnt.ua', role: 'manager', plan: 'none' },
    { ...base, id: EMPLOYEE_ID.sasha, name: 'Олександр', lastname: 'Самек', title: 'Друкар-постобробник', phone: '+380937720415', email: 'o.samek@xprnt.ua', role: 'prepress', plan: 'main' },
    { ...base, id: EMPLOYEE_ID.diana, name: 'Діана', lastname: 'Кутова', title: 'Постобробник', phone: '+380661094377', email: 'd.kutova@xprnt.ua', role: 'postpress', plan: 'main' },
    {
      ...base,
      id: EMPLOYEE_ID.pavlo,
      name: 'Павло',
      lastname: 'Смолов',
      title: 'Адміністратор-універсал',
      phone: '+380671112233',
      email: 'p.smolov@xprnt.ua',
      role: 'admin',
      plan: 'reserve',
      scheduleId: null,
      // his answer of 27.12.2026: 5/2, a week 7:00–15:00, a week 12:00–20:00. Which week is the first and the way are ASSUMPTIONS
      otherJob: { rule: { type: 'weekly', from: '2026-11-23', weeks: [week(MF, '07:00', '15:00'), week(MF, '12:00', '20:00')] }, travelMin: 60 },
    },
    {
      ...base,
      id: EMPLOYEE_ID.volodymyr,
      name: 'Володимир',
      lastname: 'Власов',
      title: 'Адміністратор-універсал',
      phone: '+380672145590',
      email: 'v.vlasov@xprnt.ua',
      role: 'admin',
      plan: 'reserve',
      scheduleId: null,
      // 3/3, 8:00–20:00, the cycle starts on 5 January; before it the cycle runs backwards. The way is an ASSUMPTION
      otherJob: { rule: { type: 'cycle', from: '2027-01-05', on: 3, off: 3, start: '08:00', end: '20:00' }, travelMin: 60 },
    },
  ]
  return people.map((e) => ({ ...e, roles: [e.role], contactId: '' }))
}

export type OpNorm = Pick<WorkOp, 'setupMin' | 'perHour' | 'people'> & { kind?: OpKind; machineId?: string | null; name?: string }

const S = EMPLOYEE_ID.sasha
const D = EMPLOYEE_ID.diana
const RESERVE = { [EMPLOYEE_ID.pavlo]: 'backup', [EMPLOYEE_ID.volodymyr]: 'backup' } as const
const who = (main: string[], backup: string[] = []): Record<string, SkillLevel> => ({ ...RESERVE, ...Object.fromEntries(backup.map((x) => [x, 'backup'])), ...Object.fromEntries(main.map((x) => [x, 'main'])) })
const sasha = who([S], [D])
const diana = who([D], [S])
const both = who([S, D])

export function seedNorms(): Record<string, OpNorm> {
  const n = (setupMin: number, perHour: number | null, people: Record<string, SkillLevel>, more: Partial<OpNorm> = {}): OpNorm => ({ setupMin, perHour, people, ...more })
  const color = n(5, 1200, both)
  return {
    'eq:eq-4065/cmyk40': color,
    'eq:eq-4065/cmyk44': color,
    'eq:eq-4065/k10': n(5, 2400, both),
    'eq:eq-4065/k11': n(5, 2400, both),
    'eq:eq-c3070/cmyk40': color,
    'eq:eq-c3070/cmyk44': color,
    'eq:eq-c8000w/wcmy40': n(10, 600, both),
    'eq:eq-c8000w/wcmy44': n(10, 600, both),
    'eq:eq-tm350/std': n(10, 30, both),
    'eq:eq-dtf/dtf': n(15, 6, both),
    'eq:eq-dtg/dtg': n(15, 3, both),
    'eq:eq-4700/format': n(5, 60, who([S])),
    'eq:eq-6560/format': n(5, 60, who([S])),
    'eq:eq-plotter/kiss': n(10, 120, who([D])),
    'eq:eq-plotter/die': n(10, 90, who([D])),
    'eq:eq-plotter/pack': n(10, 100, who([D])),
    'eq:eq-roller/format': n(5, 60, diana),
    'nom:g-hot': n(10, 300, diana, { machineId: 'eq-laminator' }),
    'nom:g-cold': n(10, 30, sasha, { machineId: 'eq-laminator' }),
    'nom:g-stickerlam': n(10, 200, sasha, { machineId: 'eq-laminator' }),
    'nom:g-envelope': n(5, 60, diana, { machineId: 'eq-laminator' }),
    'nom:g-foil': n(15, 150, diana, { machineId: 'eq-laminator' }),
    'nom:g-cutformat': n(5, 60, who([S]), { kind: 'cut', machineId: 'eq-6560' }),
    'nom:g-plotcut': n(10, 120, who([D]), { kind: 'cut', machineId: 'eq-plotter' }),
    'nom:g-packs': n(10, 100, who([D]), { kind: 'cut', machineId: 'eq-plotter' }),
    'nom:g-post': n(5, 300, both),
    'nom:g-crease': n(5, 600, both, { machineId: 'eq-creaser' }),
    'nom:g-perf': n(5, 600, both, { machineId: 'eq-creaser' }),
    'nom:g-round': n(5, 1200, both),
    'nom:g-drill': n(5, 1200, both),
    'nom:g-binding': n(10, 120, both),
    'nom:g-personal': n(10, 600, sasha),
    'nom:g-numbering': n(10, 600, sasha),
    'nom:g-handwork': n(5, 4, both),
    'nom:g-press': n(5, 30, diana),
    'nom:g-frame': n(10, 12, diana),
    'nom:g-fixing': n(5, 60, diana),
    'nom:g-mugs180': n(10, 20, diana),
    'nom:g-mugs': n(10, 20, diana),
    'nom:g-mugs425': n(10, 20, diana),
    pack: n(10, null, both),
  }
}
