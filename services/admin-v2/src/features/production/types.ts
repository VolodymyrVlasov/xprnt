/**
 * Працівники, зміни й планування цеху (docs/admin-design/specs/08-rsch.md, 31-employees.md).
 * Mock contract — ours until a backend exists; the plain TS of ./model goes to the backend as it is.
 */
import type { Role } from '@/types'

/** «10:00» */
export type HHMM = string
/** «2026-11-25» */
export type Ymd = string

export interface Hours {
  start: HHMM
  end: HHMM
}

/** hours by days of the week, 1 — Monday … 7 — Sunday */
export type WeekHours = Partial<Record<number, Hours>>
/** a repeating schedule: weeks that follow each other (one — the same every week) from the week of `from`, or «N working days, M days off» */
export type WorkRule = { type: 'weekly'; from: Ymd; weeks: WeekHours[] } | ({ type: 'cycle'; from: Ymd; on: number; off: number } & Hours)

/** «Графіки роботи»: a named schedule several people may share */
export interface WorkSchedule {
  id: string
  name: string
  rule: WorkRule
}

/** main — the plan gives them work; reserve — only when it is switched on; none — not in the workshop */
export type PlanRole = 'main' | 'reserve' | 'none'

export type AbsenceType = 'vacation' | 'sick' | 'dayoff'
export interface Absence {
  id: string
  type: AbsenceType
  from: Ymd
  to: Ymd
}

export interface OtherJob {
  rule: WorkRule
  /** the way between the two jobs, minutes */
  travelMin: number
}

export interface Employee {
  id: string
  name: string
  lastname: string
  title: string
  phone: string
  email: string
  /** the highest of `roles` */
  role: Role
  /** «Права доступу», the highest first */
  roles: Role[]
  /** the card of the person, the same one a client has */
  contactId: string
  plan: PlanRole
  /** null — no fixed schedule, only the shifts of the «Зміни» tab */
  scheduleId: string | null
  otherJob: OtherJob | null
  absences: Absence[]
  /** «Основна філія» */
  branchId: string
  /** «Також працює»: a shift can be set there, its data is visible too */
  extraBranchIds: string[]
  /** «Вхід у систему»; only the admin gets it */
  access?: EmployeeAccess | null
}
export interface EmployeeAccess {
  enabled: boolean
  /** new — never set a password; reset — the password was dropped; active — signs in with a password */
  state: 'new' | 'reset' | 'active'
  lastLoginAt: string | null
  /** the link for the password works until */
  linkUntil: string | null
  /** when and who switched the sign-in on or off */
  changedAt: string | null
  changedBy: string | null
}

/** working hours of the branch: the frame of the grid and the limit of every shift */
export interface BranchHours extends Hours {
  days: number[]
  lunchStart: HHMM
  lunchMinutes: number
}

/** hours in a branch; without `branchId` — in the main branch of the person */
export type ShiftHours = Hours & { branchId?: string }
/** a day set by hand or by the distribution; null — a day off. Wins over the schedule. One day — one branch */
export type ShiftMap = Record<string, Record<Ymd, ShiftHours | null>>

/** a branch as the calendar needs it */
export interface CalendarBranch {
  id: string
  name: string
  workshop: boolean
  hours: BranchHours
}

// ---------------------------------------------------------------- operations

export type OpKind = 'print' | 'coat' | 'cut' | 'post' | 'pack'
export type SkillLevel = 'main' | 'backup'

/** the norm of time of an operation and who does it. The operation is an option of a machine or a group of works of the nomenclature */
export interface WorkOp {
  /** «eq:eq-4065/cmyk40», «nom:g-hot», «pack» */
  key: string
  kind: OpKind
  name: string
  /** the machine it occupies; null — by hand */
  machineId: string | null
  machineName: string | null
  /** the machine is broken: the operation cannot be planned */
  broken: boolean
  /** the branch has no machine for it */
  absent?: boolean
  unit: string
  setupMin: number
  /** units per hour; null — only the preparation time */
  perHour: number | null
  /** no norm was set yet, the values are the default ones */
  isDefault: boolean
  people: Record<string, SkillLevel>
}

/** one operation of an order item: how many units of the operation it takes */
export interface WorkStep {
  op: string
  qty: number
}

export interface ItemWork {
  steps: WorkStep[]
  /** pause after print and lamination, before the rest */
  dryHours: number
}

// ---------------------------------------------------------------- plan

export interface PlanSettings {
  /** «Запас»: minutes between the end of work and the promised time, at least */
  bufferMin: number
  /** same-day orders are only those paid before it */
  cutoff: HHMM
  /** standard ready time of a day */
  standardReady: HHMM
  /** give work to the reserve */
  useReserve: boolean
  /** a backup takes the operation when the order gains at least so many minutes */
  backupGainMin: number
}

export interface PlanItem extends ItemWork {
  id: string
  name: string
}

export interface PlanOrder {
  number: string
  client: string
  deadline: string | null
  createdAt: string
  urgent: boolean
  items: PlanItem[]
}

export interface Segment {
  /** local ISO minute, «2026-11-25T10:00» */
  start: string
  end: string
}

export interface PlanTask {
  /** «W-2481:0:eq:eq-4065/cmyk40», «W-2481:pack» */
  id: string
  order: string
  client: string
  deadline: string | null
  item: string
  op: string
  opName: string
  kind: OpKind
  machineId: string | null
  machineName: string | null
  qty: number
  unit: string
  employeeId: string
  /** one piece; more — an operation longer than a working day */
  segments: Segment[]
  minutes: number
  /** the person or the time was set by hand */
  pinned: boolean
  /** «Передав …»: who gave it to another person, when and whose it was */
  moved?: TaskMove | null
}

export interface TaskMove {
  by: string
  /** local ISO minute */
  at: string
  was: string | null
}

/** a change by hand: who does the operation and not earlier than when */
export interface TaskPin {
  employeeId?: string
  start?: string
}

export interface BlockedStep {
  order: string
  item: string
  opName: string
  reason: string
}

export interface OrderReady {
  order: string
  client: string
  readyAt: string
  deadline: string | null
  /** minutes after the deadline, 0 — in time */
  lateMin: number
  /** in time, but the reserve does not fit before the deadline */
  tight: boolean
}

export interface PlanResult {
  tasks: PlanTask[]
  orders: OrderReady[]
  blocked: BlockedStep[]
}

/** GET /production/plan: every branch with a workshop has a plan of its own */
export interface PlanPerson {
  id: string
  name: string
  title: string
  plan: PlanRole
  /** working intervals by days, lunch is cut out */
  days: Record<Ymd, Segment[]>
}
export interface BranchPlan extends PlanResult {
  branchId: string
  name: string
  branch: BranchHours
  people: PlanPerson[]
  machines: { id: string; name: string }[]
}
export interface PlanResponse {
  from: Ymd
  to: Ymd
  plans: BranchPlan[]
}

/** what an order needs to know about its branches */
export interface OrderBranches {
  /** accepts and hands over */
  branchId?: string
  /** makes; without it — the same branch if it can, else the first one that can */
  productionBranchId?: string
}
/** can a branch make these items and when */
export interface BranchReady {
  branchId: string
  readyAt: string | null
  /** operations the branch has no machine for */
  missing: string[]
}

/** POST /production/ready — the nearest ready time of a new order */
export interface ReadyResponse {
  /** the standard time of the first day the order fits; null — some operation has nobody to do it */
  readyAt: string | null
  /** the end of the last operation in the queue, without the reserve */
  workEnd: string | null
  /** the first day by the time of payment alone; later than it — the queue or drying moved the time */
  standardAt: string
  /** working time of all operations */
  workMin: number
  dryHours: number
  tasks: PlanTask[]
  blocked: BlockedStep[]
  /** where it is made */
  productionBranchId: string
  /** every branch with a workshop; `readyAt` counts the way to the branch that hands over */
  branches: BranchReady[]
}

// ---------------------------------------------------------------- distribution of shifts

export interface DistributeInput {
  branchId: string
  ids: string[]
  from: Ymd
  to: Ymd
  /** a shorter shift is not worth the way */
  minShiftMin: number
  /** per person; null — no limit */
  maxWeekMin: number | null
  /** also the same number of days; off — equal hours with as few shifts as possible */
  equalDays: boolean
}
export interface DistributeResult {
  shifts: ShiftMap
  totals: Record<string, { days: number; minutes: number }>
  /** working days of the branch without any of these people */
  empty: Ymd[]
}
