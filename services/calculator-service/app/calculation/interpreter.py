"""Runs the calculation code of a product (docs/admin-design/specs/16-cnst-formulas.md).

Port of admin-v2 src/lib/calculation/interpreter.ts: the tree of `parser` is walked here, nothing is
executed natively. Steps, call depth and sizes are limited, the inputs are read-only.
`==` and `!=` compare strictly, like `===` and `!==`.
"""
import math
import sys
from dataclasses import dataclass, field
from typing import Any, Callable, Iterable, NoReturn, Optional

from app.calculation.parser import Node, parse_code, refuse
from app.calculation.values import (
    UNDEFINED,
    CalcError,
    Native,
    Obj,
    drop_noise,
    is_number,
    js_ceil,
    js_div,
    js_floor,
    js_keys,
    js_max,
    js_min,
    js_mod,
    js_pow,
    js_round,
    json_number,
    number_text,
    to_js,
)

# The walkers call themselves for every nested expression; the depth of the code is limited by this number
sys.setrecursionlimit(max(sys.getrecursionlimit(), 10_000))

_BLOCKED_KEYS = frozenset(["__proto__", "prototype", "constructor"])
_ARRAY_METHODS = ("map", "forEach", "filter", "reduce", "push")
_GLOBALS = frozenset(
    "window globalThis self document eval Function Object Array JSON Number String Boolean Date RegExp Promise Symbol Reflect Proxy console process "
    "require module exports fetch XMLHttpRequest setTimeout setInterval localStorage sessionStorage navigator location Intl Map Set WeakMap WeakSet "
    "Error parseInt parseFloat isNaN isFinite NaN Infinity BigInt Atomics WebAssembly arguments".split()
)


@dataclass(frozen=True)
class Limits:
    steps: int = 100_000
    depth: int = 50
    array_length: int = 10_000
    string_length: int = 10_000


@dataclass
class RunOptions:
    #: read-only variables: parameters, tech requirements, extra nomenclature
    inputs: dict[str, Any]
    #: host functions: name → (function, number of arguments)
    methods: dict[str, tuple[Callable[..., Any], int]]
    #: more names that cannot be declared (parameters the product does not have)
    reserved: Iterable[str] = ()
    #: name → message: a reference to the name is an error (removed parameter, disabled field)
    forbidden: dict[str, str] = field(default_factory=dict)
    limits: Limits = Limits()
    #: keep the last value of every line for the editor of the code
    trace: bool = False


@dataclass
class RunResult:
    result: Obj
    #: source line → the last value assigned on it
    lines: dict[int, Any]
    #: top-level field of `result` → line of its last assignment
    field_lines: dict[str, int]


class Closure:
    """A function declared in the code"""

    __slots__ = ("node", "env")

    def __init__(self, node: Node, env: "Env"):
        self.node = node
        self.env = env


def _number_uk(x: int) -> str:
    return f"{x:,}".replace(",", "\u00a0")


# ---------------------------------------------------------------- suggestions


def _distance(a: str, b: str, limit: int) -> int:
    if abs(len(a) - len(b)) > limit:
        return limit + 1
    prev = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        cur = [i]
        for j, y in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (x != y)))
        prev = cur
    return prev[-1]


def suggest(name: str, candidates: Iterable[str]) -> Optional[str]:
    """the closest name, for «Можливо, …?»"""
    limit = max(1, len(name) // 3)
    best, best_d = None, limit + 1
    for c in candidates:
        d = _distance(name.lower(), c.lower(), limit)
        if d < best_d:
            best, best_d = c, d
    return best


def _maybe(name: Optional[str], prefix: str = "") -> str:
    return f". Можливо, {prefix}{name}?" if name else ""


# ---------------------------------------------------------------- static checks


class _Checker:
    """The whole program, executed or not: no reserved names declared, no forbidden or unknown names used."""

    def __init__(self, opts: RunOptions):
        self.reserved = dict.fromkeys([*opts.inputs, *opts.methods, "Math", "undefined", *opts.reserved, *opts.forbidden])
        self.forbidden = opts.forbidden
        self.declared: dict[str, None] = {}
        self.refs: list[Node] = []

    def declare(self, id: Node) -> None:
        if id.name in self.reserved or id.name in _GLOBALS:
            refuse(id, f"Імʼя «{id.name}» зарезервоване — виберіть інше")
        self.declared[id.name] = None

    def walk(self, node: Optional[Node]) -> None:
        if node is None:
            return
        t = node.type
        if t == "Identifier":
            self.refs.append(node)
        elif t == "Literal":
            return
        elif t == "MemberExpression":
            self.walk(node.object)
            if node.computed:
                self.walk(node.property)
            elif node.property.name in _BLOCKED_KEYS:
                refuse(node.property, f"Доступ до «{node.property.name}» заборонено")
        elif t in ("FunctionDeclaration", "FunctionExpression", "ArrowFunctionExpression"):
            if node.id:
                self.declare(node.id)
            for x in node.params:
                self.declare(x)
            self.walk(node.body)
        elif t == "VariableDeclaration":
            for d in node.declarations:
                self.declare(d.id)
                self.walk(d.init)
        elif t == "ObjectExpression":
            for p in node.properties:
                if p.computed:
                    self.walk(p.key)
                elif p.key.value in _BLOCKED_KEYS:
                    refuse(p.key, f"Доступ до «{p.key.value}» заборонено")
                self.walk(p.value)
        else:
            for x in list(vars(node).values()):
                if isinstance(x, Node):
                    self.walk(x)
                elif isinstance(x, list):
                    for y in x:
                        if isinstance(y, Node):
                            self.walk(y)

    def run(self, program: Node) -> None:
        for s in program.body:
            self.walk(s)
        known = {**self.declared, **self.reserved}
        for ref in self.refs:
            name = ref.name
            if self.forbidden.get(name):
                refuse(ref, self.forbidden[name])
            if name in _GLOBALS:
                refuse(ref, f"Глобальний обʼєкт «{name}» недоступний")
            if name not in known:
                refuse(ref, f"Невідома змінна {name}{_maybe(suggest(name, known))}")
        if not any(s.type == "VariableDeclaration" and any(d.id.name == "result" for d in s.declarations) for s in program.body):
            raise _no_result()


def _no_result() -> CalcError:
    return CalcError("Немає обʼєкта result: оголосіть на початку коду const result = { … }", 1, 0)


# ---------------------------------------------------------------- runtime


class _Binding:
    __slots__ = ("value", "constant", "input")

    def __init__(self, value: Any, constant: bool, input: bool = False):
        self.value = value
        self.constant = constant
        self.input = input


class Env:
    __slots__ = ("vars", "parent")

    def __init__(self, parent: Optional["Env"]):
        self.vars: dict[str, _Binding] = {}
        self.parent = parent

    def find(self, name: str) -> Optional[_Binding]:
        env: Optional[Env] = self
        while env:
            b = env.vars.get(name)
            if b:
                return b
            env = env.parent
        return None

    def names(self) -> list[str]:
        out: list[str] = []
        env: Optional[Env] = self
        while env:
            out.extend(env.vars)
            env = env.parent
        return out


def is_fn(v: Any) -> bool:
    return isinstance(v, (Closure, Native))


def type_name(v: Any) -> str:
    if v is None:
        return "null"
    if v is UNDEFINED:
        return "undefined"
    if isinstance(v, list):
        return "масив"
    if is_fn(v):
        return "функція"
    if isinstance(v, Obj):
        return "обʼєкт"
    return "логічне значення" if isinstance(v, bool) else "рядок" if isinstance(v, str) else "число"


def plain(v: Any, depth: int = 0, budget: Optional[list[int]] = None) -> Any:
    """JSON-safe copy; the budget bounds the size of shared or nested values"""
    budget = budget or [20_000]
    if is_fn(v):
        return "ƒ"
    budget[0] -= 1
    if budget[0] < 0:
        return "…"
    if isinstance(v, list):
        return "[…]" if depth > 4 else [plain(x, depth + 1, budget) for x in v[:200]]
    if isinstance(v, Obj):
        return "{…}" if depth > 4 else {k: plain(v[k], depth + 1, budget) for k in js_keys(v)}
    if v is UNDEFINED:
        return None
    return json_number(v) if is_number(v) else v


def _strict_equal(a: Any, b: Any) -> bool:
    if is_number(a) and is_number(b):
        return a == b
    if isinstance(a, str) and isinstance(b, str):
        return a == b
    return a is b


class _Return:
    __slots__ = ("value",)

    def __init__(self, value: Any):
        self.value = value


class _Interpreter:
    def __init__(self, src: str, opts: RunOptions):
        self.src = src
        self.limits = opts.limits
        self.trace = opts.trace
        self.steps = 0
        self.depth = 0
        self.lines: dict[int, Any] = {}
        self.field_lines: dict[str, int] = {}
        self.result: Optional[Obj] = None
        self.globals = Env(None)
        #: ids of the inputs; the objects live as long as `globals`
        self.readonly: set[int] = set()
        memo: dict[int, Any] = {}
        for k, v in opts.inputs.items():
            v = to_js(v, memo)
            self.freeze(v)
            self.globals.vars[k] = _Binding(v, True, True)
        for k, (fn, arity) in opts.methods.items():
            self.globals.vars[k] = _Binding(Native(k, fn, arity), True, True)
        one = {"ceil": js_ceil, "floor": js_floor, "round": js_round, "abs": abs}
        many = {"max": js_max, "min": js_min}
        members = {
            **{k: Native(f"Math.{k}", lambda x, k=k, f=f: f(self.number(x, f"Math.{k}")), 1) for k, f in one.items()},
            **{k: Native(f"Math.{k}", lambda *xs, k=k, f=f: f([self.number(x, f"Math.{k}") for x in xs]), None) for k, f in many.items()},
        }
        m = Obj(members, PI=math.pi)
        self.readonly.add(id(m))
        self.globals.vars["Math"] = _Binding(m, True, True)
        self.globals.vars["undefined"] = _Binding(UNDEFINED, True, True)
        self.program = Env(self.globals)

        self.statements: dict[str, Callable[[Node, Env], Optional[_Return]]] = {
            "EmptyStatement": lambda node, env: None,
            "FunctionDeclaration": lambda node, env: None,
            "ExpressionStatement": self.do_expression,
            "VariableDeclaration": self.do_variables,
            "ReturnStatement": self.do_return,
            "IfStatement": self.do_if,
            "BlockStatement": self.do_block,
            "ForStatement": self.do_for,
            "ForOfStatement": self.do_for_of,
        }
        self.expressions: dict[str, Callable[[Node, Env], Any]] = {
            "Identifier": self.on_identifier,
            "Literal": lambda node, env: node.value,
            "TemplateLiteral": self.on_template,
            "ArrayExpression": self.on_array,
            "ObjectExpression": self.on_object,
            "FunctionExpression": self.on_function,
            "ArrowFunctionExpression": self.on_function,
            "UnaryExpression": self.on_unary,
            "UpdateExpression": self.on_update,
            "BinaryExpression": self.on_binary,
            "LogicalExpression": self.on_logical,
            "ConditionalExpression": self.on_conditional,
            "AssignmentExpression": self.on_assignment,
            "MemberExpression": self.on_member,
            "CallExpression": self.on_call,
        }

    # ---- helpers

    def number(self, x: Any, where: str) -> float:
        if not is_number(x):
            raise CalcError(f"{where}: очікується число, а не {type_name(x)}")
        return x

    def freeze(self, v: Any) -> None:
        if isinstance(v, (list, Obj)) and id(v) not in self.readonly:
            self.readonly.add(id(v))
            for x in v.values() if isinstance(v, Obj) else v:
                self.freeze(x)

    def tick(self, node: Node) -> None:
        self.steps += 1
        if self.steps > self.limits.steps:
            refuse(node, f"Перевищено ліміт обчислень: {_number_uk(self.limits.steps)} кроків")

    def text(self, node: Node) -> str:
        return self.src[node.start : node.end]

    def check_array(self, arr: list, node: Node) -> None:
        if len(arr) > self.limits.array_length:
            refuse(node, f"Масив довший за {_number_uk(self.limits.array_length)} елементів")

    def check_string(self, s: str, node: Node) -> str:
        if len(s) > self.limits.string_length:
            refuse(node, f"Рядок довший за {_number_uk(self.limits.string_length)} символів")
        return s

    def record(self, line: int, v: Any) -> None:
        if self.trace:
            self.lines[line] = plain(v, 0, [500])

    def truthy(self, v: Any) -> bool:
        if isinstance(v, (list, Obj)) or is_fn(v):
            return True
        return bool(v) and v == v

    def str(self, v: Any, node: Node, depth: int = 0) -> str:
        if v is None:
            return "null"
        if isinstance(v, bool):
            return "true" if v else "false"
        if is_number(v):
            return number_text(drop_noise(v))
        if isinstance(v, list):
            if depth > 4:
                return "[…]"
            s = ""
            for i, x in enumerate(v):
                s = self.check_string(s + (", " if i else "") + self.str(x, node, depth + 1), node)
            return s
        if isinstance(v, Obj):
            return "[обʼєкт]"
        if is_fn(v):
            return "[функція]"
        return str(v)

    def key(self, v: Any, node: Node) -> str:
        if not isinstance(v, str) and not is_number(v):
            refuse(node, f"Ключ має бути рядком або числом, а не {type_name(v)}")
        k = v if isinstance(v, str) else number_text(v)
        if k in _BLOCKED_KEYS:
            refuse(node, f"Доступ до «{k}» заборонено")
        return k

    def member_key(self, node: Node, env: Env) -> str:
        return self.key(self.eval(node.property, env), node.property) if node.computed else node.property.name

    def arith(self, v: Any, node: Node) -> float:
        if isinstance(v, bool):
            return 1.0 if v else 0.0
        if is_number(v):
            return v
        refuse(node, f"{self.text(node)} — {type_name(v)}, а потрібне число")

    # ---- statements

    def block(self, body: list[Node], env: Env) -> Optional[_Return]:
        for s in body:
            if s.type == "FunctionDeclaration":
                env.vars[s.id.name] = _Binding(Closure(s, env), False)
        for s in body:
            done = self.exec(s, env)
            if done:
                return done
        return None

    def exec(self, node: Node, env: Env) -> Optional[_Return]:
        self.tick(node)
        return self.statements[node.type](node, env)

    def do_expression(self, node: Node, env: Env) -> None:
        self.eval(node.expression, env)

    def do_variables(self, node: Node, env: Env) -> None:
        for d in node.declarations:
            name = d.id.name
            if name in env.vars:
                refuse(d.id, f"Імʼя «{name}» вже оголошено")
            v = self.eval(d.init, env) if d.init else UNDEFINED
            env.vars[name] = _Binding(v, node.kind == "const")
            if d.init:
                self.record(d.id.line, v)
            if name == "result" and env is self.program and isinstance(v, Obj):
                self.result = v
                for p in getattr(d.init, "properties", ()):
                    if not p.computed:
                        self.field_lines[p.key.value] = p.key.line

    def do_return(self, node: Node, env: Env) -> _Return:
        return _Return(self.eval(node.argument, env) if node.argument else UNDEFINED)

    def do_if(self, node: Node, env: Env) -> Optional[_Return]:
        if self.truthy(self.eval(node.test, env)):
            return self.exec(node.consequent, Env(env))
        return self.exec(node.alternate, Env(env)) if node.alternate else None

    def do_block(self, node: Node, env: Env) -> Optional[_Return]:
        return self.block(node.body, Env(env))

    def do_for(self, node: Node, env: Env) -> Optional[_Return]:
        loop = Env(env)
        if node.init:
            if node.init.type == "VariableDeclaration":
                self.exec(node.init, loop)
            else:
                self.eval(node.init, loop)
        while not node.test or self.truthy(self.eval(node.test, loop)):
            self.tick(node)
            done = self.exec(node.body, Env(loop))
            if done:
                return done
            if node.update:
                self.eval(node.update, loop)
        return None

    def do_for_of(self, node: Node, env: Env) -> Optional[_Return]:
        arr = self.eval(node.right, env)
        if not isinstance(arr, list):
            refuse(node.right, f"for…of: {self.text(node.right)} — не масив")
        for item in list(arr):
            self.tick(node)
            it = Env(env)
            if node.init.type == "VariableDeclaration":
                it.vars[node.init.declarations[0].id.name] = _Binding(item, node.init.kind == "const")
            else:
                self.assign(node.init, item, env)
            done = self.exec(node.body, it)
            if done:
                return done
        return None

    # ---- expressions

    def eval(self, node: Node, env: Env) -> Any:
        self.tick(node)
        return self.expressions[node.type](node, env)

    def on_identifier(self, node: Node, env: Env) -> Any:
        b = env.find(node.name)
        if not b:
            self.unknown(node, env)
        return b.value

    def unknown(self, node: Node, env: Env) -> NoReturn:
        refuse(node, f"Невідома змінна {node.name}{_maybe(suggest(node.name, env.names()))}")

    def on_template(self, node: Node, env: Env) -> str:
        s = ""
        for i, text in enumerate(node.texts):
            s += text
            if i < len(node.expressions):
                s += self.str(self.eval(node.expressions[i], env), node)
            self.check_string(s, node)
        return s

    def on_array(self, node: Node, env: Env) -> list:
        arr = [self.eval(x, env) for x in node.elements]
        self.check_array(arr, node)
        return arr

    def on_object(self, node: Node, env: Env) -> Obj:
        o = Obj()
        for p in node.properties:
            k = self.key(self.eval(p.key, env), p.key) if p.computed else p.key.value
            o[k] = self.eval(p.value, env)
        return o

    def on_function(self, node: Node, env: Env) -> Closure:
        if not node.id:
            return Closure(node, env)
        own = Env(env)
        c = Closure(node, own)
        own.vars[node.id.name] = _Binding(c, True)
        return c

    def on_unary(self, node: Node, env: Env) -> Any:
        v = self.eval(node.argument, env)
        if node.operator == "!":
            return not self.truthy(v)
        x = self.arith(v, node.argument)
        return -x if node.operator == "-" else x

    def on_update(self, node: Node, env: Env) -> float:
        old = self.arith(self.eval(node.argument, env), node.argument)
        new = old + 1 if node.operator == "++" else old - 1
        # counters (i++) are not recorded as line values
        self.assign(node.argument, new, env)
        return new if node.prefix else old

    def on_binary(self, node: Node, env: Env) -> Any:
        left = self.eval(node.left, env)
        return self.binary(node.operator, left, self.eval(node.right, env), node)

    def on_logical(self, node: Node, env: Env) -> Any:
        left = self.eval(node.left, env)
        if node.operator == "&&":
            stop = not self.truthy(left)
        elif node.operator == "||":
            stop = self.truthy(left)
        else:
            stop = left is not None and left is not UNDEFINED
        return left if stop else self.eval(node.right, env)

    def on_conditional(self, node: Node, env: Env) -> Any:
        return self.eval(node.consequent if self.truthy(self.eval(node.test, env)) else node.alternate, env)

    def on_assignment(self, node: Node, env: Env) -> Any:
        v = self.eval(node.right, env)
        if node.operator != "=":
            v = self.binary(node.operator[:-1], self.eval(node.left, env), v, node)
        self.assign(node.left, v, env)
        self.record(node.line, v)
        return v

    def on_member(self, node: Node, env: Env) -> Any:
        obj = self.eval(node.object, env)
        return self.get(obj, self.member_key(node, env), node)

    def binary(self, op: str, left: Any, right: Any, node: Node) -> Any:
        if op in ("===", "=="):
            return _strict_equal(left, right)
        if op in ("!==", "!="):
            return not _strict_equal(left, right)
        if op == "+" and (isinstance(left, str) or isinstance(right, str)):
            return self.check_string(self.str(left, node) + self.str(right, node), node)
        if not (op in ("<", ">", "<=", ">=") and isinstance(left, str) and isinstance(right, str)):
            left = self.arith(left, node.left)
            right = self.arith(right, node.right)
        if op == "+":
            return left + right
        if op == "-":
            return left - right
        if op == "*":
            return left * right
        if op == "/":
            return js_div(left, right)
        if op == "%":
            return js_mod(left, right)
        if op == "**":
            return js_pow(left, right)
        if op == "<":
            return left < right
        if op == ">":
            return left > right
        return left <= right if op == "<=" else left >= right

    def get(self, obj: Any, key: str, node: Node) -> Any:
        where = self.text(node.object)
        if isinstance(obj, Obj):
            if key in obj:
                return obj[key]
            refuse(node, f"Невідоме поле {where}.{key}{_maybe(suggest(key, js_keys(obj)), f'{where}.')}")
        if isinstance(obj, (list, str)) and key == "length":
            return float(len(obj))
        if isinstance(obj, list):
            if key.isascii() and key.isdigit():
                if int(key) >= len(obj):
                    refuse(node, f"Індекс {int(key)} поза межами масиву {where} (довжина {len(obj)})")
                return obj[int(key)]
            if key in _ARRAY_METHODS:
                refuse(node, f"{where}.{key} можна лише викликати")
            refuse(node, f"Невідоме поле {where}.{key}{_maybe(suggest(key, ['length', *_ARRAY_METHODS]), f'{where}.')}")
        if isinstance(obj, str):
            refuse(node, f"Невідоме поле {where}.{key}")
        refuse(node, f"Не можна прочитати {key}: {where} — {type_name(obj)}")

    def result_field(self, target: Node, env: Env) -> Optional[str]:
        """`result.x…` → name of the top-level field"""
        while target.object.type == "MemberExpression":
            target = target.object
        if target.object.type != "Identifier" or target.object.name != "result":
            return None
        b = env.find("result")
        if self.result is None or not b or b.value is not self.result:
            return None
        if not target.computed:
            return target.property.name
        return self.key(target.property.value, target.property) if target.property.type == "Literal" else None

    def assign(self, target: Node, v: Any, env: Env) -> None:
        if target.type == "Identifier":
            b = env.find(target.name)
            if not b:
                self.unknown(target, env)
            if b.input:
                refuse(target, f"«{target.name}» — вхідне значення, змінювати не можна")
            if b.constant:
                refuse(target, f"Константу «{target.name}» не можна змінити")
            b.value = v
            return
        obj = self.eval(target.object, env)
        key = self.member_key(target, env)
        where = self.text(target.object)
        if id(obj) in self.readonly and isinstance(obj, (list, Obj)):
            refuse(target, f"Вхідні значення змінювати не можна: {where}.{key}")
        if isinstance(obj, list):
            if not (key.isascii() and key.isdigit()):
                refuse(target, f"У масив {where} можна записувати лише за індексом")
            i = int(key)
            if i > len(obj):
                refuse(target, f"Індекс {i} поза межами масиву {where}")
            if i == len(obj):
                obj.append(v)
            else:
                obj[i] = v
            self.check_array(obj, target)
        elif isinstance(obj, Obj):
            obj[key] = v
        else:
            refuse(target, f"Не можна записати {key}: {where} — {type_name(obj)}")
        name = self.result_field(target, env)
        if name:
            self.field_lines[name] = target.line

    # ---- calls

    def on_call(self, node: Node, env: Env) -> Any:
        callee = node.callee
        if callee.type == "MemberExpression":
            obj = self.eval(callee.object, env)
            key = self.member_key(callee, env)
            if isinstance(obj, list) and key in _ARRAY_METHODS:
                return self.array_method(obj, key, [self.eval(a, env) for a in node.arguments], node)
            f = self.get(obj, key, callee)
        else:
            f = self.eval(callee, env)
        if not is_fn(f):
            refuse(node, f"{self.text(callee)} — не функція")
        return self.invoke(f, [self.eval(a, env) for a in node.arguments], node)

    def array_method(self, arr: list, key: str, args: list, node: Node) -> Any:
        if key == "push":
            if id(arr) in self.readonly:
                refuse(node, f"Вхідні значення змінювати не можна: {self.text(node.callee.object)}")
            arr.extend(args)
            self.check_array(arr, node)
            return float(len(arr))
        f = args[0] if args else UNDEFINED
        if not is_fn(f):
            refuse(node, f"{key}: потрібна функція")
        items = list(arr)
        if key == "reduce":
            if len(args) > 1:
                acc, start = args[1], 0
            elif items:
                acc, start = items[0], 1
            else:
                refuse(node, "reduce порожнього масиву без початкового значення")
            for i in range(start, len(items)):
                acc = self.invoke(f, [acc, items[i], float(i)], node)
            return acc
        out = [self.invoke(f, [x, float(i)], node) for i, x in enumerate(items)]
        if key == "map":
            return out
        return [x for x, ok in zip(items, out) if self.truthy(ok)] if key == "filter" else UNDEFINED

    def invoke(self, f: Any, args: list, node: Node) -> Any:
        self.depth += 1
        if self.depth > self.limits.depth:
            refuse(node, f"Перевищено глибину викликів: {self.limits.depth}")
        if isinstance(f, Native):
            # a loop over a long array with a host function is work too
            self.tick(node)
            try:
                v = f(args)
            except CalcError as e:
                if e.line:
                    raise
                raise CalcError(e.message, node.line, node.column) from None
        else:
            env = Env(f.env)
            for i, p in enumerate(f.node.params):
                env.vars[p.name] = _Binding(args[i] if i < len(args) else UNDEFINED, False)
            body = f.node.body
            if body.type == "BlockStatement":
                done = self.block(body.body, env)
                v = done.value if done else UNDEFINED
            else:
                v = self.eval(body, env)
        self.depth -= 1
        return v

    def run(self, program: Node) -> Obj:
        self.block(program.body, self.program)
        b = self.program.vars.get("result")
        if not b or not isinstance(b.value, Obj):
            raise _no_result()
        return b.value


def _check_shape(result: Obj, field_lines: dict[str, int]) -> None:
    """The result goes into the price rows and the order: a plain tree of a sane size, no value nested into itself."""
    nodes = 0

    def walk(v: Any, name: str, depth: int) -> None:
        nonlocal nodes
        nodes += 1
        if nodes > 10_000:
            raise CalcError(f"result.{name}: забагато значень", field_lines.get(name, 1))
        if not isinstance(v, (list, Obj)):
            return
        if depth > 8:
            raise CalcError(f"result.{name}: завелика вкладеність або обʼєкт містить сам себе", field_lines.get(name, 1))
        for x in v if isinstance(v, list) else [v[k] for k in js_keys(v)]:
            walk(x, name, depth + 1)

    for k in js_keys(result):
        walk(result[k], k, 1)


def _too_deep() -> CalcError:
    return CalcError("Код занадто складний: завелика вкладеність", 1, 0)


def check_code(code: str, opts: RunOptions) -> Optional[CalcError]:
    """Static checks only (syntax, forbidden constructs and names); None: the code is fine."""
    try:
        _Checker(opts).run(parse_code(code))
        return None
    except CalcError as e:
        return e
    except RecursionError:
        return _too_deep()


def run_code(code: str, opts: RunOptions) -> RunResult:
    """Checks and runs the code. Raises CalcError."""
    try:
        program = parse_code(code)
        _Checker(opts).run(program)
        it = _Interpreter(code, opts)
        result = it.run(program)
        _check_shape(result, it.field_lines)
    except RecursionError:
        raise _too_deep() from None
    return RunResult(result=result, lines=it.lines, field_lines=it.field_lines)
