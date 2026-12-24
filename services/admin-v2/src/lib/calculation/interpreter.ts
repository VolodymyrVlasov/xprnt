/**
 * Sandboxed interpreter of the product calculation code (docs/admin-design/specs/16-cnst-formulas.md).
 *
 * The code is parsed with acorn and the AST is walked here — it is NEVER run as native JS (no eval,
 * no new Function). Only a small JavaScript subset is allowed; everything else is rejected with a
 * Ukrainian message and a line number before the code runs. Plain TS, no React: to be ported to
 * calculator-service together with the rest of lib/calculation.
 *
 * Allowed: let, const, function declarations and expressions, arrow functions, return, if / else, for,
 * for…of, assignments (= += -= *= /= %=, ++, --), arithmetic, comparison, logical and conditional
 * operators, template literals, object and array literals, property access, the array methods map,
 * forEach, filter, reduce, push and .length, Math.ceil / floor / round / max / min / abs / PI.
 * `==` and `!=` compare strictly, like `===` and `!==`.
 */
import { parse } from 'acorn'

// ---------------------------------------------------------------- values

/** A function declared in the code */
export class Closure {
  readonly node: Node
  readonly env: Env
  readonly name: string
  constructor(node: Node, env: Env, name: string) {
    this.node = node
    this.env = env
    this.name = name
  }
}

/** A function given by the host (methods of the calculation, Math.*) */
export class Native {
  readonly name: string
  readonly fn: (...args: Value[]) => Value
  constructor(name: string, fn: (...args: Value[]) => Value) {
    this.name = name
    this.fn = fn
  }
}

export type Value = number | string | boolean | null | undefined | Closure | Native | Value[] | { [key: string]: Value }
export type Obj = { [key: string]: Value }

export class CalcError extends Error {
  readonly line: number
  readonly column: number
  constructor(message: string, line = 0, column = 0) {
    super(message)
    this.name = 'CalcError'
    this.line = line
    this.column = column
  }
}

export interface Limits {
  steps: number
  depth: number
  arrayLength: number
  stringLength: number
}

export const DEFAULT_LIMITS: Limits = { steps: 100_000, depth: 50, arrayLength: 10_000, stringLength: 10_000 }

export interface RunOptions {
  /** read-only variables (parameters, tech requirements, extra nomenclature) */
  inputs: Record<string, Value>
  /** host functions (methods of the calculation) */
  methods: Record<string, (...args: Value[]) => Value>
  /** more names that cannot be declared (e.g. parameters the product does not have) */
  reserved?: Iterable<string>
  /** name → message: a reference to the name is an error (removed parameter, disabled field) */
  forbidden?: Record<string, string>
  limits?: Partial<Limits>
}

export interface RunResult {
  result: Obj
  /** source line → the last value assigned on it (the grey values at the right of the editor) */
  lines: Record<number, unknown>
  /** top-level field of `result` → line of its last assignment */
  fieldLines: Record<string, number>
}

// ---------------------------------------------------------------- AST

interface Loc {
  start: { line: number; column: number }
}

/** acorn ESTree node, loosely typed: the walkers check `type` themselves */
export interface Node {
  type: string
  start: number
  end: number
  loc: Loc
  [key: string]: unknown
}

const n = (x: unknown) => x as Node
const list = (x: unknown) => (x ?? []) as Node[]

const BLOCKED_KEYS = new Set(['__proto__', 'prototype', 'constructor'])
const ARRAY_METHODS = new Set(['map', 'forEach', 'filter', 'reduce', 'push'])
const GLOBALS = new Set([
  'window', 'globalThis', 'self', 'document', 'eval', 'Function', 'Object', 'Array', 'JSON', 'Number', 'String', 'Boolean', 'Date',
  'RegExp', 'Promise', 'Symbol', 'Reflect', 'Proxy', 'console', 'process', 'require', 'module', 'exports', 'fetch', 'XMLHttpRequest',
  'setTimeout', 'setInterval', 'localStorage', 'sessionStorage', 'navigator', 'location', 'Intl', 'Map', 'Set', 'WeakMap', 'WeakSet',
  'Error', 'parseInt', 'parseFloat', 'isNaN', 'isFinite', 'NaN', 'Infinity', 'BigInt', 'Atomics', 'WebAssembly', 'arguments',
])
const ASSIGN_OPS = new Set(['=', '+=', '-=', '*=', '/=', '%='])
const BINARY_OPS = new Set(['+', '-', '*', '/', '%', '**', '<', '>', '<=', '>=', '===', '!==', '==', '!='])

/** Ukrainian name of a rejected construct */
const REJECTED: Record<string, string> = {
  WhileStatement: 'Цикл while заборонено — використовуйте for',
  DoWhileStatement: 'Цикл do…while заборонено — використовуйте for',
  ForInStatement: 'Цикл for…in заборонено — використовуйте for…of',
  ClassDeclaration: 'Класи заборонено',
  ClassExpression: 'Класи заборонено',
  NewExpression: 'Оператор new заборонено',
  ThisExpression: 'this заборонено',
  Super: 'super заборонено',
  ImportDeclaration: 'import заборонено',
  ImportExpression: 'import заборонено',
  ExportNamedDeclaration: 'export заборонено',
  ExportDefaultDeclaration: 'export заборонено',
  ExportAllDeclaration: 'export заборонено',
  AwaitExpression: 'async і await заборонено',
  YieldExpression: 'Генератори заборонено',
  TryStatement: 'try і catch заборонено',
  ThrowStatement: 'throw заборонено',
  SwitchStatement: 'switch заборонено — використовуйте if / else',
  BreakStatement: 'break заборонено',
  ContinueStatement: 'continue заборонено',
  LabeledStatement: 'Мітки заборонено',
  WithStatement: 'with заборонено',
  DebuggerStatement: 'debugger заборонено',
  SpreadElement: 'Оператор … заборонено',
  RestElement: 'Оператор … заборонено',
  ObjectPattern: 'Деструктуризацію заборонено',
  ArrayPattern: 'Деструктуризацію заборонено',
  AssignmentPattern: 'Значення параметрів за замовчуванням заборонено',
  SequenceExpression: 'Оператор «кома» заборонено',
  ChainExpression: 'Оператор ?. заборонено',
  TaggedTemplateExpression: 'Теговані шаблони заборонено',
  MetaProperty: 'new.target і import.meta заборонено',
}

const SYNTAX: [RegExp, string][] = [
  [/^Unexpected token/, 'неочікуваний символ'],
  [/^Unexpected character/, 'неочікуваний символ'],
  [/^Unterminated string constant/, 'незакритий рядок'],
  [/^Unterminated template/, 'незакритий шаблон'],
  [/^Unterminated comment/, 'незакритий коментар'],
  [/^Unterminated regular expression/, 'незакритий регулярний вираз'],
  [/^Identifier '(.+)' has already been declared/, 'імʼя «$1» вже оголошено'],
  [/^Assigning to rvalue/, 'присвоєння не змінній'],
  [/^Invalid left-hand side/, 'присвоєння не змінній'],
  [/^'return' outside of function/, 'return поза функцією'],
  [/^The keyword '(.+)' is reserved/, 'слово «$1» зарезервоване'],
  [/^Unexpected keyword '(.+)'/, 'неочікуване слово «$1»'],
  [/^Missing semicolon/, 'бракує крапки з комою'],
  [/^Complex binding patterns require an initialization value/, 'бракує значення'],
  [/^Missing initializer in const declaration/, 'константі бракує значення'],
]

function syntaxMessage(raw: string): string {
  const msg = raw.replace(/\s*\(\d+:\d+\)\s*$/, '')
  for (const [re, uk] of SYNTAX) if (re.test(msg)) return `Синтаксична помилка: ${msg.replace(re, uk)}`
  return `Синтаксична помилка: ${msg}`
}

/** Levenshtein distance, early exit above `max` */
function distance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    prev = cur
  }
  return prev[b.length]
}

/** the closest name, for «Можливо, …?» */
export function suggest(name: string, candidates: Iterable<string>): string | null {
  const max = Math.max(1, Math.floor(name.length / 3))
  let best: string | null = null
  let bestD = max + 1
  for (const c of candidates) {
    const d = distance(name.toLowerCase(), c.toLowerCase(), max)
    if (d < bestD) {
      best = c
      bestD = d
    }
  }
  return best
}

const maybe = (s: string | null, prefix = '') => (s ? `. Можливо, ${prefix}${s}?` : '')

// ---------------------------------------------------------------- parse + static checks

export function parseCode(code: string): Node {
  try {
    return parse(code, { ecmaVersion: 2022, sourceType: 'script', locations: true, allowReturnOutsideFunction: false }) as unknown as Node
  } catch (e) {
    if (e instanceof RangeError || /not enough stack/i.test(String((e as Error).message))) throw new RangeError('parse')
    const err = e as SyntaxError & { loc?: { line: number; column: number } }
    throw new CalcError(syntaxMessage(err.message), err.loc?.line ?? 1, err.loc?.column ?? 0)
  }
}

const fail = (node: Node, message: string): never => {
  throw new CalcError(message, node.loc.start.line, node.loc.start.column)
}

interface Scope {
  reserved: Set<string>
  forbidden: Record<string, string>
  inputs: Set<string>
}

/**
 * Walks the whole program (executed or not): allowed constructs only, no redeclared reserved names,
 * no references to forbidden or unknown names, a top-level `result`.
 */
export function checkProgram(program: Node, opts: RunOptions): void {
  const scope: Scope = {
    reserved: new Set([...Object.keys(opts.inputs), ...Object.keys(opts.methods), 'Math', 'undefined', ...(opts.reserved ?? []), ...Object.keys(opts.forbidden ?? {})]),
    forbidden: opts.forbidden ?? {},
    inputs: new Set(Object.keys(opts.inputs)),
  }
  const declared = new Set<string>()
  const refs: Node[] = []

  const declare = (id: Node) => {
    if (id.type !== 'Identifier') fail(id, REJECTED[id.type] ?? `Конструкцію «${id.type}» не підтримано`)
    const name = String(id.name)
    if (scope.reserved.has(name)) fail(id, `Імʼя «${name}» зарезервоване — виберіть інше`)
    if (GLOBALS.has(name)) fail(id, `Імʼя «${name}» зарезервоване — виберіть інше`)
    declared.add(name)
  }

  const fn = (node: Node) => {
    if (node.async) fail(node, 'async і await заборонено')
    if (node.generator) fail(node, 'Генератори заборонено')
    if (node.id) declare(n(node.id))
    for (const p of list(node.params)) declare(p)
    if (n(node.body).type === 'BlockStatement') list(n(node.body).body).forEach(stmt)
    else expr(n(node.body))
  }

  const stmt = (node: Node): void => {
    if (REJECTED[node.type]) fail(node, REJECTED[node.type])
    switch (node.type) {
      case 'EmptyStatement':
        return
      case 'ExpressionStatement':
        return expr(n(node.expression))
      case 'VariableDeclaration':
        if (node.kind === 'var') fail(node, 'var заборонено — використовуйте let або const')
        for (const d of list(node.declarations)) {
          declare(n(d.id))
          if (d.init) expr(n(d.init))
        }
        return
      case 'FunctionDeclaration':
        return fn(node)
      case 'ReturnStatement':
        if (node.argument) expr(n(node.argument))
        return
      case 'IfStatement':
        expr(n(node.test))
        stmt(n(node.consequent))
        if (node.alternate) stmt(n(node.alternate))
        return
      case 'BlockStatement':
        return list(node.body).forEach(stmt)
      case 'ForStatement':
        if (node.init) {
          if (n(node.init).type === 'VariableDeclaration') stmt(n(node.init))
          else expr(n(node.init))
        }
        if (node.test) expr(n(node.test))
        if (node.update) expr(n(node.update))
        return stmt(n(node.body))
      case 'ForOfStatement':
        if (node.await) fail(node, 'async і await заборонено')
        if (n(node.left).type === 'VariableDeclaration') {
          const decl = n(node.left)
          if (decl.kind === 'var') fail(decl, 'var заборонено — використовуйте let або const')
          for (const d of list(decl.declarations)) declare(n(d.id))
        } else assignTarget(n(node.left))
        expr(n(node.right))
        return stmt(n(node.body))
      default:
        fail(node, `Конструкцію «${node.type}» не підтримано`)
    }
  }

  const assignTarget = (node: Node) => {
    if (node.type === 'Identifier') refs.push(node)
    else if (node.type === 'MemberExpression') expr(node)
    else fail(node, REJECTED[node.type] ?? 'Присвоювати можна лише змінній або полю')
  }

  const expr = (node: Node): void => {
    if (REJECTED[node.type]) fail(node, REJECTED[node.type])
    switch (node.type) {
      case 'Identifier':
        refs.push(node)
        return
      case 'Literal':
        if (node.regex) fail(node, 'Регулярні вирази заборонено')
        if (typeof node.value === 'bigint') fail(node, 'BigInt заборонено')
        return
      case 'TemplateLiteral':
        return list(node.expressions).forEach(expr)
      case 'ArrayExpression':
        for (const el of list(node.elements)) {
          if (!el) fail(node, 'Пропуски в масиві заборонено')
          expr(el)
        }
        return
      case 'ObjectExpression':
        for (const p of list(node.properties)) {
          if (p.type !== 'Property') fail(p, REJECTED[p.type] ?? `Конструкцію «${p.type}» не підтримано`)
          if (p.kind !== 'init' || p.method) fail(p, 'Методи, get і set в обʼєктах заборонено')
          const key = n(p.key)
          if (p.computed) expr(key)
          else {
            const k = key.type === 'Identifier' ? String(key.name) : String(key.value)
            if (BLOCKED_KEYS.has(k)) fail(key, `Доступ до «${k}» заборонено`)
          }
          expr(n(p.value))
        }
        return
      case 'FunctionExpression':
      case 'ArrowFunctionExpression':
        return fn(node)
      case 'UnaryExpression':
        if (!['!', '-', '+'].includes(String(node.operator))) fail(node, `Оператор ${String(node.operator)} заборонено`)
        return expr(n(node.argument))
      case 'UpdateExpression':
        return assignTarget(n(node.argument))
      case 'BinaryExpression':
        if (!BINARY_OPS.has(String(node.operator))) fail(node, `Оператор ${String(node.operator)} заборонено`)
        expr(n(node.left))
        return expr(n(node.right))
      case 'LogicalExpression':
        expr(n(node.left))
        return expr(n(node.right))
      case 'ConditionalExpression':
        expr(n(node.test))
        expr(n(node.consequent))
        return expr(n(node.alternate))
      case 'AssignmentExpression':
        if (!ASSIGN_OPS.has(String(node.operator))) fail(node, `Оператор ${String(node.operator)} заборонено`)
        assignTarget(n(node.left))
        return expr(n(node.right))
      case 'MemberExpression': {
        expr(n(node.object))
        const prop = n(node.property)
        if (node.computed) expr(prop)
        else if (prop.type === 'Identifier' && BLOCKED_KEYS.has(String(prop.name))) fail(prop, `Доступ до «${String(prop.name)}» заборонено`)
        else if (prop.type === 'PrivateIdentifier') fail(prop, 'Приватні поля заборонено')
        return
      }
      case 'CallExpression':
        if (node.optional) fail(node, 'Оператор ?. заборонено')
        expr(n(node.callee))
        return list(node.arguments).forEach(expr)
      default:
        fail(node, `Конструкцію «${node.type}» не підтримано`)
    }
  }

  const body = list(program.body)
  body.forEach(stmt)

  const known = new Set([...declared, ...scope.reserved])
  for (const ref of refs) {
    const name = String(ref.name)
    if (scope.forbidden[name]) fail(ref, scope.forbidden[name])
    if (GLOBALS.has(name)) fail(ref, `Глобальний обʼєкт «${name}» недоступний`)
    if (!known.has(name)) fail(ref, `Невідома змінна ${name}${maybe(suggest(name, known))}`)
  }

  const hasResult = body.some((s) => s.type === 'VariableDeclaration' && list(s.declarations).some((d) => n(d.id).name === 'result'))
  if (!hasResult) throw new CalcError('Немає обʼєкта result: оголосіть на початку коду const result = { … }', 1, 0)
}

// ---------------------------------------------------------------- runtime

interface Binding {
  value: Value
  constant: boolean
  input?: boolean
}

export class Env {
  readonly vars = new Map<string, Binding>()
  readonly parent: Env | null
  constructor(parent: Env | null) {
    this.parent = parent
  }
  find(name: string): Binding | undefined {
    return this.vars.get(name) ?? this.parent?.find(name)
  }
  names(): string[] {
    return [...this.vars.keys(), ...(this.parent?.names() ?? [])]
  }
}

type Completion = { returned: false } | { returned: true; value: Value }
const NORMAL: Completion = { returned: false }

const isObj = (v: Value): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v) && !(v instanceof Closure) && !(v instanceof Native)
const isFn = (v: Value): v is Closure | Native => v instanceof Closure || v instanceof Native

function typeName(v: Value): string {
  if (v === null) return 'null'
  if (v === undefined) return 'undefined'
  if (Array.isArray(v)) return 'масив'
  if (isFn(v)) return 'функція'
  if (isObj(v)) return 'обʼєкт'
  return typeof v === 'number' ? 'число' : typeof v === 'string' ? 'рядок' : 'логічне значення'
}

/** JSON-safe copy for the line values and the result; `budget` bounds the size of shared or nested values */
export function plain(v: Value, depth = 0, budget = { left: 20_000 }): unknown {
  if (isFn(v)) return 'ƒ'
  if (--budget.left < 0) return '…'
  if (Array.isArray(v)) return depth > 4 ? '[…]' : v.slice(0, 200).map((x) => plain(x, depth + 1, budget))
  if (isObj(v)) {
    if (depth > 4) return '{…}'
    const o: Record<string, unknown> = {}
    for (const k of Object.keys(v)) o[k] = plain(v[k], depth + 1, budget)
    return o
  }
  return v === undefined ? null : v
}

class Interpreter {
  steps = 0
  depth = 0
  readonly limits: Limits
  readonly readonly = new WeakSet<object>()
  readonly lines: Record<number, unknown> = {}
  readonly fieldLines: Record<string, number> = {}
  readonly src: string
  readonly globals: Env
  resultObj: Obj | null = null
  program: Env | null = null

  constructor(src: string, opts: RunOptions) {
    this.src = src
    this.limits = { ...DEFAULT_LIMITS, ...opts.limits }
    this.globals = new Env(null)
    for (const [k, v] of Object.entries(opts.inputs)) {
      this.freeze(v)
      this.globals.vars.set(k, { value: v, constant: true, input: true })
    }
    for (const [k, f] of Object.entries(opts.methods)) this.globals.vars.set(k, { value: new Native(k, f), constant: true, input: true })
    const math: Obj = {
      ceil: new Native('Math.ceil', (x) => Math.ceil(this.num(x, 'Math.ceil'))),
      floor: new Native('Math.floor', (x) => Math.floor(this.num(x, 'Math.floor'))),
      round: new Native('Math.round', (x) => Math.round(this.num(x, 'Math.round'))),
      abs: new Native('Math.abs', (x) => Math.abs(this.num(x, 'Math.abs'))),
      max: new Native('Math.max', (...xs) => Math.max(...xs.map((x) => this.num(x, 'Math.max')))),
      min: new Native('Math.min', (...xs) => Math.min(...xs.map((x) => this.num(x, 'Math.min')))),
      PI: Math.PI,
    }
    this.readonly.add(math)
    this.globals.vars.set('Math', { value: math, constant: true, input: true })
    this.globals.vars.set('undefined', { value: undefined, constant: true, input: true })
  }

  num(x: Value, where: string): number {
    if (typeof x !== 'number') throw new CalcError(`${where}: очікується число, а не ${typeName(x)}`)
    return x
  }

  freeze(v: Value) {
    if (Array.isArray(v)) {
      if (this.readonly.has(v)) return
      this.readonly.add(v)
      v.forEach((x) => this.freeze(x))
    } else if (isObj(v)) {
      if (this.readonly.has(v)) return
      this.readonly.add(v)
      Object.values(v).forEach((x) => this.freeze(x))
    }
  }

  tick(node: Node) {
    if (++this.steps > this.limits.steps) fail(node, `Перевищено ліміт обчислень: ${this.limits.steps.toLocaleString('uk-UA')} кроків`)
  }

  text(node: Node) {
    return this.src.slice(node.start, node.end)
  }

  checkArray(arr: Value[], node: Node) {
    if (arr.length > this.limits.arrayLength) fail(node, `Масив довший за ${this.limits.arrayLength.toLocaleString('uk-UA')} елементів`)
  }

  record(line: number, v: Value) {
    this.lines[line] = plain(v, 0, { left: 500 })
  }

  // ---- statements

  hoist(body: Node[], env: Env) {
    for (const s of body) if (s.type === 'FunctionDeclaration') env.vars.set(String(n(s.id).name), { value: new Closure(s, env, String(n(s.id).name)), constant: false })
  }

  block(body: Node[], env: Env): Completion {
    this.hoist(body, env)
    for (const s of body) {
      const c = this.exec(s, env)
      if (c.returned) return c
    }
    return NORMAL
  }

  exec(node: Node, env: Env): Completion {
    this.tick(node)
    switch (node.type) {
      case 'EmptyStatement':
      case 'FunctionDeclaration':
        return NORMAL
      case 'ExpressionStatement':
        this.eval(n(node.expression), env)
        return NORMAL
      case 'VariableDeclaration':
        for (const d of list(node.declarations)) {
          const id = n(d.id)
          const name = String(id.name)
          if (env.vars.has(name)) fail(id, `Імʼя «${name}» вже оголошено`)
          if (node.kind === 'const' && !d.init) fail(id, 'Константі бракує значення')
          const v = d.init ? this.eval(n(d.init), env) : undefined
          env.vars.set(name, { value: v, constant: node.kind === 'const' })
          if (d.init) this.record(id.loc.start.line, v)
          if (name === 'result' && env === this.program && isObj(v)) {
            this.resultObj = v
            for (const p of list(n(d.init).properties)) {
              const key = n(p.key)
              this.fieldLines[key.type === 'Identifier' ? String(key.name) : String(key.value)] = key.loc.start.line
            }
          }
        }
        return NORMAL
      case 'ReturnStatement':
        return { returned: true, value: node.argument ? this.eval(n(node.argument), env) : undefined }
      case 'IfStatement':
        if (this.truthy(this.eval(n(node.test), env))) return this.exec(n(node.consequent), new Env(env))
        return node.alternate ? this.exec(n(node.alternate), new Env(env)) : NORMAL
      case 'BlockStatement':
        return this.block(list(node.body), new Env(env))
      case 'ForStatement': {
        const loop = new Env(env)
        if (node.init) {
          if (n(node.init).type === 'VariableDeclaration') this.exec(n(node.init), loop)
          else this.eval(n(node.init), loop)
        }
        while (!node.test || this.truthy(this.eval(n(node.test), loop))) {
          this.tick(node)
          const c = this.exec(n(node.body), new Env(loop))
          if (c.returned) return c
          if (node.update) this.eval(n(node.update), loop)
        }
        return NORMAL
      }
      case 'ForOfStatement': {
        const arr = this.eval(n(node.right), env)
        if (!Array.isArray(arr)) fail(n(node.right), `for…of: ${this.text(n(node.right))} — не масив`)
        for (const item of [...(arr as Value[])]) {
          this.tick(node)
          const it = new Env(env)
          const left = n(node.left)
          if (left.type === 'VariableDeclaration') {
            const id = n(list(left.declarations)[0].id)
            it.vars.set(String(id.name), { value: item, constant: left.kind === 'const' })
          } else this.assign(left, item, env)
          const c = this.exec(n(node.body), it)
          if (c.returned) return c
        }
        return NORMAL
      }
      default:
        return fail(node, `Конструкцію «${node.type}» не підтримано`)
    }
  }

  // ---- expressions

  truthy(v: Value): boolean {
    if (Array.isArray(v) || isObj(v) || isFn(v)) return true
    return Boolean(v)
  }

  lookup(node: Node, env: Env): Value {
    const name = String(node.name)
    const b = env.find(name)
    if (!b) fail(node, `Невідома змінна ${name}${maybe(suggest(name, env.names()))}`)
    return b!.value
  }

  eval(node: Node, env: Env): Value {
    this.tick(node)
    switch (node.type) {
      case 'Identifier':
        return this.lookup(node, env)
      case 'Literal':
        return node.value as Value
      case 'TemplateLiteral': {
        const quasis = list(node.quasis)
        const exprs = list(node.expressions)
        let s = ''
        quasis.forEach((q, i) => {
          s += String((q.value as { cooked: string }).cooked)
          if (i < exprs.length) s += this.str(this.eval(exprs[i], env), node)
          this.checkString(s, node)
        })
        return s
      }
      case 'ArrayExpression': {
        const arr = list(node.elements).map((el) => this.eval(el, env))
        this.checkArray(arr, node)
        return arr
      }
      case 'ObjectExpression': {
        const o: Obj = {}
        for (const p of list(node.properties)) {
          const key = n(p.key)
          const k = p.computed ? this.key(this.eval(key, env), key) : key.type === 'Identifier' ? String(key.name) : String(key.value)
          o[k] = this.eval(n(p.value), env)
        }
        return o
      }
      case 'FunctionExpression':
      case 'ArrowFunctionExpression': {
        const name = node.id ? String(n(node.id).name) : ''
        const fnEnv = name ? new Env(env) : env
        const c = new Closure(node, fnEnv, name)
        if (name) fnEnv.vars.set(name, { value: c, constant: true })
        return c
      }
      case 'UnaryExpression': {
        const v = this.eval(n(node.argument), env)
        if (node.operator === '!') return !this.truthy(v)
        const x = this.arith(v, n(node.argument))
        return node.operator === '-' ? -x : x
      }
      case 'UpdateExpression': {
        const target = n(node.argument)
        const old = this.arith(this.eval(target, env), target)
        const next = node.operator === '++' ? old + 1 : old - 1
        // counters (i++) are not recorded as line values
        this.assign(target, next, env)
        return node.prefix ? next : old
      }
      case 'BinaryExpression':
        return this.binary(String(node.operator), this.eval(n(node.left), env), this.eval(n(node.right), env), node)
      case 'LogicalExpression': {
        const l = this.eval(n(node.left), env)
        if (node.operator === '&&') return this.truthy(l) ? this.eval(n(node.right), env) : l
        if (node.operator === '||') return this.truthy(l) ? l : this.eval(n(node.right), env)
        return l === null || l === undefined ? this.eval(n(node.right), env) : l
      }
      case 'ConditionalExpression':
        return this.truthy(this.eval(n(node.test), env)) ? this.eval(n(node.consequent), env) : this.eval(n(node.alternate), env)
      case 'AssignmentExpression': {
        const target = n(node.left)
        const op = String(node.operator)
        let v = this.eval(n(node.right), env)
        if (op !== '=') v = this.binary(op.slice(0, -1), this.eval(target, env), v, node)
        this.assign(target, v, env)
        this.record(node.loc.start.line, v)
        return v
      }
      case 'MemberExpression': {
        const obj = this.eval(n(node.object), env)
        const prop = n(node.property)
        const key = node.computed ? this.key(this.eval(prop, env), prop) : String(prop.name)
        return this.get(obj, key, node)
      }
      case 'CallExpression':
        return this.call(node, env)
      default:
        return fail(node, `Конструкцію «${node.type}» не підтримано`)
    }
  }

  checkString(s: string, node: Node): string {
    if (s.length > this.limits.stringLength) fail(node, `Рядок довший за ${this.limits.stringLength.toLocaleString('uk-UA')} символів`)
    return s
  }

  str(v: Value, node: Node, depth = 0): string {
    if (typeof v === 'number') return String(Math.round(v * 1e9) / 1e9)
    if (Array.isArray(v)) {
      if (depth > 4) return '[…]'
      let s = ''
      v.forEach((x, i) => {
        s = this.checkString(s + (i ? ', ' : '') + this.str(x, node, depth + 1), node)
      })
      return s
    }
    if (isObj(v)) return '[обʼєкт]'
    if (isFn(v)) return '[функція]'
    return String(v)
  }

  key(v: Value, node: Node): string {
    if (typeof v !== 'string' && typeof v !== 'number') fail(node, `Ключ має бути рядком або числом, а не ${typeName(v)}`)
    const k = String(v)
    if (BLOCKED_KEYS.has(k)) fail(node, `Доступ до «${k}» заборонено`)
    return k
  }

  arith(v: Value, node: Node): number {
    if (typeof v === 'number') return v
    if (typeof v === 'boolean') return v ? 1 : 0
    return fail(node, `${this.text(node)} — ${typeName(v)}, а потрібне число`)
  }

  binary(op: string, l: Value, r: Value, node: Node): Value {
    switch (op) {
      case '===':
      case '==':
        return l === r
      case '!==':
      case '!=':
        return l !== r
      case '+':
        if (typeof l === 'string' || typeof r === 'string') return this.checkString(this.str(l, node) + this.str(r, node), node)
        return this.arith(l, n(node.left)) + this.arith(r, n(node.right ?? node.left))
    }
    if (['<', '>', '<=', '>='].includes(op) && typeof l === 'string' && typeof r === 'string') {
      return op === '<' ? l < r : op === '>' ? l > r : op === '<=' ? l <= r : l >= r
    }
    const a = this.arith(l, n(node.left))
    const b = this.arith(r, n(node.right ?? node.left))
    switch (op) {
      case '-':
        return a - b
      case '*':
        return a * b
      case '/':
        return a / b
      case '%':
        return a % b
      case '**':
        return a ** b
      case '<':
        return a < b
      case '>':
        return a > b
      case '<=':
        return a <= b
      case '>=':
        return a >= b
    }
    return fail(node, `Оператор ${op} заборонено`)
  }

  get(obj: Value, key: string, node: Node): Value {
    const where = this.text(n(node.object))
    if (BLOCKED_KEYS.has(key)) fail(node, `Доступ до «${key}» заборонено`)
    if (obj === null || obj === undefined) fail(node, `Не можна прочитати ${key}: ${where} — ${typeName(obj)}`)
    if (Array.isArray(obj)) {
      if (key === 'length') return obj.length
      if (/^\d+$/.test(key)) {
        const i = Number(key)
        if (i >= obj.length) fail(node, `Індекс ${i} поза межами масиву ${where} (довжина ${obj.length})`)
        return obj[i]
      }
      if (ARRAY_METHODS.has(key)) fail(node, `${where}.${key} можна лише викликати`)
      return fail(node, `Невідоме поле ${where}.${key}${maybe(suggest(key, ['length', ...ARRAY_METHODS]), `${where}.`)}`)
    }
    if (typeof obj === 'string') {
      if (key === 'length') return obj.length
      return fail(node, `Невідоме поле ${where}.${key}`)
    }
    if (isObj(obj)) {
      if (Object.hasOwn(obj, key)) return obj[key]
      return fail(node, `Невідоме поле ${where}.${key}${maybe(suggest(key, Object.keys(obj)), `${where}.`)}`)
    }
    return fail(node, `Не можна прочитати ${key}: ${where} — ${typeName(obj)}`)
  }

  /** `result.x…` → top-level field name */
  resultField(target: Node, env: Env): string | null {
    let t = target
    while (t.type === 'MemberExpression' && n(t.object).type === 'MemberExpression') t = n(t.object)
    if (t.type !== 'MemberExpression' || n(t.object).type !== 'Identifier' || n(t.object).name !== 'result') return null
    if (!this.resultObj || env.find('result')?.value !== this.resultObj) return null
    const prop = n(t.property)
    return t.computed ? (prop.type === 'Literal' ? String(prop.value) : null) : String(prop.name)
  }

  assign(target: Node, v: Value, env: Env) {
    if (target.type === 'Identifier') {
      const name = String(target.name)
      const b = env.find(name)
      if (!b) fail(target, `Невідома змінна ${name}${maybe(suggest(name, env.names()))}`)
      if (b!.input) fail(target, `«${name}» — вхідне значення, змінювати не можна`)
      if (b!.constant) fail(target, `Константу «${name}» не можна змінити`)
      b!.value = v
      return
    }
    // MemberExpression
    const obj = this.eval(n(target.object), env)
    const prop = n(target.property)
    const key = target.computed ? this.key(this.eval(prop, env), prop) : String(prop.name)
    const where = this.text(n(target.object))
    if (BLOCKED_KEYS.has(key)) fail(target, `Доступ до «${key}» заборонено`)
    if ((Array.isArray(obj) || isObj(obj)) && this.readonly.has(obj)) fail(target, `Вхідні значення змінювати не можна: ${where}.${key}`)
    if (Array.isArray(obj)) {
      if (!/^\d+$/.test(key)) fail(target, `У масив ${where} можна записувати лише за індексом`)
      const i = Number(key)
      if (i > obj.length) fail(target, `Індекс ${i} поза межами масиву ${where}`)
      obj[i] = v
      this.checkArray(obj, target)
    } else if (isObj(obj)) {
      obj[key] = v
    } else fail(target, `Не можна записати ${key}: ${where} — ${typeName(obj)}`)
    const field = this.resultField(target, env)
    if (field) this.fieldLines[field] = target.loc.start.line
  }

  call(node: Node, env: Env): Value {
    const callee = n(node.callee)
    const args = () => list(node.arguments).map((a) => this.eval(a, env))
    if (callee.type === 'MemberExpression') {
      const obj = this.eval(n(callee.object), env)
      const prop = n(callee.property)
      const key = callee.computed ? this.key(this.eval(prop, env), prop) : String(prop.name)
      if (Array.isArray(obj) && ARRAY_METHODS.has(key)) return this.arrayMethod(obj, key, args(), node)
      const f = this.get(obj, key, callee)
      if (!isFn(f)) fail(node, `${this.text(callee)} — не функція`)
      return this.invoke(f as Closure | Native, args(), node)
    }
    const f = this.eval(callee, env)
    if (!isFn(f)) fail(node, `${this.text(callee)} — не функція`)
    return this.invoke(f as Closure | Native, args(), node)
  }

  arrayMethod(arr: Value[], key: string, args: Value[], node: Node): Value {
    const cb = args[0]
    if (key === 'push') {
      if (this.readonly.has(arr)) fail(node, `Вхідні значення змінювати не можна: ${this.text(n(n(node.callee).object))}`)
      arr.push(...args)
      this.checkArray(arr, node)
      return arr.length
    }
    if (!isFn(cb)) fail(node, `${key}: потрібна функція`)
    const f = cb as Closure | Native
    const items = [...arr]
    switch (key) {
      case 'map': {
        const out = items.map((x, i) => this.invoke(f, [x, i], node))
        this.checkArray(out, node)
        return out
      }
      case 'forEach':
        items.forEach((x, i) => this.invoke(f, [x, i], node))
        return undefined
      case 'filter':
        return items.filter((x, i) => this.truthy(this.invoke(f, [x, i], node)))
      case 'reduce': {
        let acc: Value
        let start = 0
        if (args.length > 1) acc = args[1]
        else {
          if (!items.length) fail(node, 'reduce порожнього масиву без початкового значення')
          acc = items[0]
          start = 1
        }
        for (let i = start; i < items.length; i++) acc = this.invoke(f, [acc, items[i], i], node)
        return acc
      }
    }
    return fail(node, `Метод ${key} заборонено`)
  }

  invoke(f: Closure | Native, args: Value[], node: Node): Value {
    if (++this.depth > this.limits.depth) fail(node, `Перевищено глибину викликів: ${this.limits.depth}`)
    try {
      if (f instanceof Native) {
        try {
          return f.fn(...args)
        } catch (e) {
          if (e instanceof CalcError && e.line === 0) throw new CalcError(e.message, node.loc.start.line, node.loc.start.column)
          throw e
        }
      }
      const fn = f.node
      const env = new Env(f.env)
      list(fn.params).forEach((p, i) => env.vars.set(String(p.name), { value: args[i], constant: false }))
      const body = n(fn.body)
      if (body.type !== 'BlockStatement') return this.eval(body, env)
      const c = this.block(list(body.body), env)
      return c.returned ? c.value : undefined
    } finally {
      this.depth--
    }
  }

  run(program: Node): Obj {
    this.program = new Env(this.globals)
    this.block(list(program.body), this.program)
    const result = this.program.vars.get('result')?.value
    if (!isObj(result)) throw new CalcError('Немає обʼєкта result: оголосіть на початку коду const result = { … }', 1, 0)
    return result
  }
}

/** The result goes into the price rows and the order: a plain tree of a sane size, no value nested into itself. */
function checkShape(result: Obj, fieldLines: Record<string, number>) {
  let nodes = 0
  const walk = (v: Value, field: string, depth: number) => {
    if (++nodes > 10_000) throw new CalcError(`result.${field}: забагато значень`, fieldLines[field] ?? 1)
    if (!Array.isArray(v) && !isObj(v)) return
    if (depth > 8) throw new CalcError(`result.${field}: завелика вкладеність або обʼєкт містить сам себе`, fieldLines[field] ?? 1)
    for (const x of Array.isArray(v) ? v : Object.values(v)) walk(x, field, depth + 1)
  }
  for (const k of Object.keys(result)) walk(result[k], k, 1)
}

/** Code nested deeper than the stack allows is a problem of the code, not a crash. */
function guard<T>(f: () => T): T {
  try {
    return f()
  } catch (e) {
    if (e instanceof RangeError) throw new CalcError('Код занадто складний: завелика вкладеність', 1, 0)
    throw e
  }
}

/** Static checks only (syntax, forbidden constructs and names) — null when the code is fine. */
export function checkCode(code: string, opts: RunOptions): CalcError | null {
  try {
    guard(() => checkProgram(parseCode(code), opts))
    return null
  } catch (e) {
    if (e instanceof CalcError) return e
    throw e
  }
}

/** Checks and runs the code. Throws CalcError. */
export function runCode(code: string, opts: RunOptions): RunResult {
  return guard(() => {
    const program = parseCode(code)
    checkProgram(program, opts)
    const it = new Interpreter(code, opts)
    const result = it.run(program)
    checkShape(result, it.fieldLines)
    return { result, lines: it.lines, fieldLines: it.fieldLines }
  })
}

export { isObj }
