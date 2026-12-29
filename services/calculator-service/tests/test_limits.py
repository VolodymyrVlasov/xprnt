"""Code that never ends, grows or nests without end is an error of the code, not of the service."""
import pytest

from app.calculation.interpreter import Limits, RunOptions, check_code, run_code
from app.calculation.roll_layout import RollParams, roll_layout
from app.calculation.values import CalcError

HEAD = "const result = { a: 0 };\n"


def _error(code, limits=Limits()):
    with pytest.raises(CalcError) as e:
        run_code(HEAD + code, RunOptions(inputs={"post": [1]}, methods={}, limits=limits))
    return e.value.message


def test_steps():
    assert "ліміт обчислень: 100\u00a0000 кроків" in _error("for (let i = 0; ; i++) {}")
    assert "ліміт обчислень" in _error("for (let i = 0; i < 50; i++) {}", Limits(steps=100))


def test_host_functions_over_long_arrays_are_steps_too():
    code = "const a = [];\nfor (let i = 0; i < 5000; i++) { a.push(i); }\nfor (let i = 0; i < 1000; i++) { a.map(Math.abs); }"
    assert "ліміт обчислень" in _error(code)


def test_array_and_string_length():
    assert "10\u00a0000 елементів" in _error("const a = [];\nfor (let i = 0; i < 20000; i++) { a.push(i); }", Limits(steps=1_000_000))
    assert "Рядок довший" in _error("let s = 'ab';\nfor (let i = 0; i < 60; i++) { s = `${s}${s}`; }")


def test_nesting():
    deep = f"result.a = {'(' * 20_000}1{')' * 20_000};"
    assert "Код занадто складний" in _error(deep)
    assert "Код занадто складний" in check_code(HEAD + deep, RunOptions(inputs={}, methods={})).message
    assert "вкладеність" in _error("let a = [];\nfor (let i = 0; i < 9000; i++) { a = [a]; }\nresult.a = a;")
    assert "забагато значень" in _error("let a = [1];\nfor (let k = 0; k < 5; k++) {\n  const b = [];\n  for (let i = 0; i < 100; i++) { b.push(a); }\n  a = b;\n}\nresult.a = a;")


def test_calls_up_to_the_limit_run():
    code = HEAD + "function f(x) { if (x > 0) { return 1 + (1 * f(x - 1)); } return 0; }\nresult.a = f(48);"
    assert run_code(code, RunOptions(inputs={}, methods={})).result["a"] == 48
    assert "глибину викликів: 50" in _error("function f(x) { return f(x + 1); }\nf(0);")


def test_number_with_a_leading_zero_is_refused():
    # JavaScript reads 010 as 8; nobody means that in a price
    assert "число починається з нуля" in _error("result.a = 010;")


def test_huge_quantity_on_a_roll():
    with pytest.raises(CalcError, match="Завелика кількість"):
        roll_layout(1000, RollParams(), 600, 900, 1e12)
