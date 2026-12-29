"""Values of the calculation code: JavaScript numbers, objects and `undefined` in Python.

The code of a product is a small subset of JavaScript, so its arithmetic must be the JavaScript one:
every number is a float, 1 / 0 is Infinity, Math.round rounds halves up. The same code then gives the
same price in the browser and here.
"""
import math
from decimal import Decimal
from typing import Any, Callable, Iterable, Optional


class CalcError(Exception):
    """A problem of the code or of the values, with a message for the user. Line 0: not known yet."""

    def __init__(self, message: str, line: int = 0, column: int = 0):
        super().__init__(message)
        self.message = message
        self.line = line
        self.column = column


class _Undefined:
    def __repr__(self) -> str:
        return "undefined"

    def __bool__(self) -> bool:
        return False


UNDEFINED = _Undefined()


class Obj(dict):
    """An object of the code. `meta` is what the methods need and the code must not see (prices, roll waste…)."""

    __slots__ = ("meta",)

    def __init__(self, *args: Any, meta: Any = None, **kwargs: Any):
        super().__init__(*args, **kwargs)
        self.meta = meta


class Native:
    """A function given by the host. `arity` None: any number of arguments."""

    __slots__ = ("name", "fn", "arity")

    def __init__(self, name: str, fn: Callable[..., Any], arity: Optional[int]):
        self.name = name
        self.fn = fn
        self.arity = arity

    def __call__(self, args: list) -> Any:
        if self.arity is None:
            return self.fn(*args)
        return self.fn(*(args + [UNDEFINED] * self.arity)[: self.arity])


def is_number(v: Any) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def to_js(v: Any, memo: Optional[dict[int, Any]] = None) -> Any:
    """Host value → value of the code. An object used twice stays one object."""
    memo = {} if memo is None else memo
    if is_number(v):
        return float(v)
    if isinstance(v, (list, tuple, dict)):
        if id(v) in memo:
            return memo[id(v)]
        out: Any = v if isinstance(v, Obj) else Obj() if isinstance(v, dict) else []
        memo[id(v)] = out
        if isinstance(v, dict):
            for k in list(v):
                out[str(k)] = to_js(v[k], memo)
        else:
            out.extend(to_js(x, memo) for x in v)
        return out
    return v


def js_keys(o: dict) -> list[str]:
    """Object.keys(): integer keys first, ascending, then the others as they were added."""
    ints = [k for k in o if isinstance(k, str) and k.isascii() and k.isdigit() and (k == "0" or k[0] != "0")]
    if not ints:
        return list(o)
    return sorted(ints, key=int) + [k for k in o if k not in set(ints)]


# ---------------------------------------------------------------- numbers


def js_round(x: float) -> float:
    """Math.round: halves go up"""
    if not math.isfinite(x):
        return x
    f = math.floor(x)
    return float(f + 1 if x - f >= 0.5 else f)


def js_ceil(x: float) -> float:
    return float(math.ceil(x)) if math.isfinite(x) else x


def js_floor(x: float) -> float:
    return float(math.floor(x)) if math.isfinite(x) else x


def js_max(xs: Iterable[float]) -> float:
    out = -math.inf
    for x in xs:
        if math.isnan(x):
            return math.nan
        out = max(out, x)
    return out


def js_min(xs: Iterable[float]) -> float:
    return -js_max(-x for x in xs)


def js_sum(xs: Iterable[float]) -> float:
    """one by one: the built-in sum() corrects the float error and may differ from JavaScript"""
    out = 0.0
    for x in xs:
        out += x
    return out


def js_div(a: float, b: float) -> float:
    if b:
        return a / b
    if not a or math.isnan(a) or math.isnan(b):
        return math.nan
    return math.copysign(math.inf, a) * math.copysign(1.0, b)


def js_mod(a: float, b: float) -> float:
    return math.nan if not b or math.isinf(a) or math.isnan(a) or math.isnan(b) else math.fmod(a, b)


def js_pow(a: float, b: float) -> float:
    if math.isnan(b) or (abs(a) == 1 and math.isinf(b)):
        return math.nan
    odd = b.is_integer() and b % 2 == 1
    try:
        return math.pow(a, b)
    except OverflowError:
        return -math.inf if a < 0 and odd else math.inf
    except ValueError:
        # 0 to a negative power, or a root of a negative number
        if a == 0:
            return -math.inf if math.copysign(1.0, a) < 0 and odd else math.inf
        return math.nan


def number_text(x: float) -> str:
    """String(x)"""
    x = float(x)
    if math.isnan(x):
        return "NaN"
    if math.isinf(x):
        return "Infinity" if x > 0 else "-Infinity"
    if x.is_integer() and abs(x) < 1e21:
        return str(int(x))
    if 1e-6 <= abs(x) < 1e21:
        return format(Decimal(repr(x)), "f")
    mantissa, _, exponent = repr(x).partition("e")
    return f"{mantissa}e{int(exponent):+d}"


def round2(x: float) -> float:
    """to kopecks"""
    return js_round((x + 2.220446049250313e-16) * 100) / 100


def drop_noise(x: float) -> float:
    """12.000000000000002 → 12"""
    return js_round(x * 1e9) / 1e9


def json_number(x: float) -> float | int:
    """13.0 → 13, as JSON.stringify writes it"""
    return int(x) if isinstance(x, float) and x.is_integer() and abs(x) < 2**53 else x
