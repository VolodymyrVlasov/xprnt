import { describe, expect, it } from 'vitest'

import { CalcError, checkCode, runCode, type RunOptions } from '../interpreter'

const base = (extra: Partial<RunOptions> = {}): RunOptions => ({
  inputs: { width: 100, height: 50, quantity: 10, material: { id: 'm', width: 320, height: 450 }, post: [{ count: 1, per: 'item' }] },
  methods: { twice: (x) => (x as number) * 2 },
  ...extra,
})

const run = (code: string, extra?: Partial<RunOptions>) => runCode(code, base(extra))

/** the error a code produces (static or at run time) */
function errorOf(code: string, extra?: Partial<RunOptions>): CalcError {
  try {
    run(code, extra)
  } catch (e) {
    if (e instanceof CalcError) return e
    throw e
  }
  throw new Error('no error')
}

describe('interpreter: language subset', () => {
  it('runs let, const, functions, arrows, if/else, for, for…of, templates, objects and arrays', () => {
    const r = run(`
const result = { a: 0, b: [], c: '', d: 0, e: 0 };
function sq(x) { return x * x; }
const half = (x) => x / 2;
let s = 0;
for (let i = 1; i <= 4; i++) { s += i; }
for (const p of post) { s = s + p.count; }
if (width > height) { result.a = sq(3) + half(width); } else { result.a = -1; }
result.b = [1, 2, 3].map(function (x) { return x * 2; }).filter((x) => x > 2);
result.c = \`\${quantity} шт\`;
result.d = [1, 2, 3].reduce((acc, x) => acc + x, 0) + s;
result.e = Math.max(Math.ceil(1.2), Math.floor(4.9), Math.round(2.5), Math.abs(-1), Math.min(9, 8)) + (quantity > 5 ? 1 : 0) + Math.PI * 0;
const list = [];
list.push(1, 2);
result.d = result.d + list.length + twice(2);
`)
    expect(r.result).toEqual({ a: 59, b: [4, 6], c: '10 шт', d: 6 + 11 + 2 + 4, e: 9 })
  })

  it('records the last value assigned on each line', () => {
    const r = run('const result = { x: 0 };\nconst w = width + 2;\nresult.x = w * 2;\nfor (let i = 0; i < 3; i++) { result.x = i; }')
    expect(r.lines[2]).toBe(102)
    expect(r.lines[3]).toBe(204)
    expect(r.lines[4]).toBe(2)
    expect(r.fieldLines.x).toBe(4)
  })

  it('keeps the field order of the declaration and allows own fields', () => {
    const r = run('const result = { b: 0, a: 0 };\nresult.a = 1;\nresult.extra = 2;')
    expect(Object.keys(r.result)).toEqual(['b', 'a', 'extra'])
  })
})

describe('interpreter: forbidden constructs', () => {
  const cases: [string, string, RegExp][] = [
    ['while', 'let i = 0;\nwhile (i < 3) { i++; }', /while заборонено/],
    ['do…while', 'let i = 0;\ndo { i++; } while (i < 3);', /do…while заборонено/],
    ['class', 'class A {}', /Класи заборонено/],
    ['new', 'const d = new Date();', /new заборонено/],
    ['this', 'const t = this;', /this заборонено/],
    ['async', 'async function f() {}', /async/],
    ['await', 'async function f() { await 1; }', /async/],
    ['generator', 'function* g() {}', /Генератори/],
    ['try', 'try { } catch (e) { }', /try/],
    ['throw', 'throw 1;', /throw заборонено/],
    ['regex', 'const r = /a+/;', /Регулярні вирази/],
    ['global object', 'const w = window;', /Глобальний обʼєкт «window»/],
    ['global function', 'const x = parseInt("1");', /Глобальний обʼєкт «parseInt»/],
    ['var', 'var x = 1;', /var заборонено/],
    ['for…in', 'const o = {};\nfor (const k in o) {}', /for…in/],
    ['switch', 'switch (1) { default: }', /switch/],
    ['break', 'for (;;) { break; }', /break/],
    ['spread', 'const a = [...[1]];', /…/],
    ['destructuring', 'const { a } = { a: 1 };', /Деструктуризацію/],
    ['getter', 'const o = { get a() { return 1; } };', /get і set/],
    ['typeof', 'const t = typeof width;', /typeof/],
    ['delete', 'const o = { a: 1 };\ndelete o.a;', /delete/],
    ['optional chaining', 'const x = material?.width;', /\?\./],
    ['comma', 'let a = 1;\na = (1, 2);', /кома/],
  ]
  for (const [name, code, msg] of cases) {
    it(`rejects ${name}`, () => {
      const e = checkCode(`const result = {};\n${code}`, base())
      expect(e, name).toBeInstanceOf(CalcError)
      expect(e!.message).toMatch(msg)
      expect(e!.line).toBeGreaterThanOrEqual(2)
    })
  }

  it('rejects import (a syntax error in a script)', () => {
    const e = checkCode('import x from "y";\nconst result = {};', base())
    expect(e?.message).toMatch(/Синтаксична помилка/)
    expect(e?.line).toBe(1)
  })

  it('rejects code in a branch that never runs', () => {
    const e = checkCode('const result = {};\nif (false) {\n  const x = new Date();\n}', base())
    expect(e?.message).toMatch(/new/)
    expect(e?.line).toBe(3)
  })

  it('blocks __proto__, prototype and constructor', () => {
    expect(errorOf('const result = {};\nconst p = material.__proto__;').message).toMatch(/__proto__/)
    expect(errorOf('const result = {};\nconst p = material["constructor"];').message).toMatch(/constructor/)
    expect(errorOf('const result = {};\nconst k = "proto" + "type";\nconst p = material[k];').message).toMatch(/prototype/)
    expect(errorOf('const result = { __proto__: 1 };').message).toMatch(/__proto__/)
  })
})

describe('interpreter: names', () => {
  it('reserved names cannot be redeclared', () => {
    expect(errorOf('const result = {};\nconst width = 1;').message).toMatch(/«width» зарезервоване/)
    expect(errorOf('const result = {};\nfunction f(material) { return 1; }').message).toMatch(/«material» зарезервоване/)
    expect(errorOf('const result = {};\nfunction twice() {}').message).toMatch(/«twice» зарезервоване/)
    expect(errorOf('const result = {};\nconst Math = 1;').message).toMatch(/«Math» зарезервоване/)
    expect(errorOf('const result = {};\nconst coatingFront = 1;', { reserved: ['coatingFront'] }).message).toMatch(/зарезервоване/)
  })

  it('a forbidden name (disabled field, removed parameter) is an error with its message and line', () => {
    const e = errorOf('const result = {};\nif (false) {\n  result.x = diameter;\n}', { forbidden: { diameter: 'Поле «Діаметр» (diameter) вимкнено в параметрі «Розмір»' } })
    expect(e.message).toBe('Поле «Діаметр» (diameter) вимкнено в параметрі «Розмір»')
    expect(e.line).toBe(3)
  })

  it('unknown variable with a suggestion', () => {
    const e = errorOf('const result = {};\nconst a = quantty * 2;')
    expect(e.message).toBe('Невідома змінна quantty. Можливо, quantity?')
    expect(e.line).toBe(2)
  })

  it('unknown field with a suggestion (Cnst-Formula-Error)', () => {
    const e = errorOf('const result = {\n  sheets: 19\n};\nresult.print = result.sheetss * 2;')
    expect(e.message).toBe('Невідоме поле result.sheetss. Можливо, result.sheets?')
    expect(e.line).toBe(4)
  })

  it('inputs are read-only', () => {
    expect(errorOf('const result = {};\nmaterial.width = 1;').message).toMatch(/Вхідні значення змінювати не можна/)
    expect(errorOf('const result = {};\npost.push(1);').message).toMatch(/Вхідні значення змінювати не можна/)
    expect(errorOf('const result = {};\npost[0].count = 2;').message).toMatch(/Вхідні значення змінювати не можна/)
    expect(errorOf('const result = {};\nwidth = 2;').message).toMatch(/вхідне значення/)
  })

  it('a const cannot be reassigned', () => {
    expect(errorOf('const result = {};\nconst a = 1;\na = 2;').message).toMatch(/Константу «a»/)
  })

  it('needs a top-level result', () => {
    const e = errorOf('const x = 1;')
    expect(e.message).toMatch(/Немає обʼєкта result/)
    expect(e.line).toBe(1)
    expect(errorOf('function f() { const result = {}; }').message).toMatch(/Немає обʼєкта result/)
  })
})

describe('interpreter: errors and limits', () => {
  it('syntax errors carry their line', () => {
    const e = errorOf('const result = {};\nconst a = 1;\nconst b = (2;')
    expect(e.message).toMatch(/^Синтаксична помилка/)
    expect(e.line).toBe(3)
  })

  it('runtime errors carry their line', () => {
    const e = errorOf('const result = {};\nconst a = [1];\n\nconst b = a[5];')
    expect(e.message).toMatch(/Індекс 5 поза межами/)
    expect(e.line).toBe(4)
    expect(errorOf('const result = {};\nconst n = null;\nconst x = n.width;').line).toBe(3)
    expect(errorOf('const result = {};\nconst s = "a" * 2;').message).toMatch(/потрібне число/)
  })

  it('stops after 100 000 steps', () => {
    const e = errorOf('const result = {};\nfor (let i = 0; ; i++) {\n}')
    expect(e.message).toMatch(/ліміт обчислень/)
  })

  it('stops at call depth 50', () => {
    const e = errorOf('const result = {};\nfunction f(x) { return f(x + 1); }\nf(0);')
    expect(e.message).toMatch(/глибину викликів: 50/)
    expect(e.line).toBe(2)
  })

  it('stops at array length 10 000', () => {
    const e = errorOf('const result = {};\nconst a = [];\nfor (let i = 0; i < 20000; i++) { a.push(i); }', { limits: { steps: 1_000_000 } })
    expect(e.message).toMatch(/10[\s\u00a0]000/)
  })

  it('limits can be lowered', () => {
    expect(errorOf('const result = {};\nfor (let i = 0; i < 50; i++) {}', { limits: { steps: 100 } }).message).toMatch(/ліміт обчислень/)
  })
})

describe('interpreter: values that grow without end', () => {
  it('stops a string that doubles', () => {
    const e = errorOf("const result = { a: 0 };\nlet s = 'ab';\nfor (let i = 0; i < 60; i++) {\n  s = s + s;\n}")
    expect(e.message).toMatch(/Рядок довший/)
    expect(e.line).toBe(4)
  })
  it('stops a template that doubles', () => {
    expect(errorOf("const result = { a: 0 };\nlet s = 'ab';\nfor (let i = 0; i < 60; i++) { s = `${s}${s}`; }").message).toMatch(/Рядок довший/)
  })
  it('rejects a result that contains itself', () => {
    const e = errorOf('const result = { a: 0 };\nresult.a = result;')
    expect(e.message).toMatch(/result\.a.*сам себе/)
    expect(e.line).toBe(2)
  })
  it('rejects a deeply nested result', () => {
    expect(errorOf('const result = { a: 0 };\nlet a = [];\nfor (let i = 0; i < 9000; i++) { a = [a]; }\nresult.a = a;').message).toMatch(/вкладеність/)
  })
  it('rejects a result of shared arrays that unfolds into millions of values', () => {
    const code = `const result = { a: 0 };
let a = [1];
for (let k = 0; k < 5; k++) {
  const next = [];
  for (let i = 0; i < 100; i++) { next.push(a); }
  a = next;
}
result.a = a;`
    expect(errorOf(code).message).toMatch(/забагато значень/)
  })
  it('reports code nested deeper than the stack', () => {
    const code = `const result = { a: ${'('.repeat(20000)}1${')'.repeat(20000)} };`
    expect(errorOf(code).message).toMatch(/Код занадто складний/)
    expect(checkCode(code, base())?.message).toMatch(/Код занадто складний/)
  })
})
