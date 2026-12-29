"""One calculation: run the code (quantities), check the numbers, price the result (system)."""
from dataclasses import dataclass, field
from typing import Any, Optional

from app.calculation.interpreter import RunOptions, plain, run_code
from app.calculation.pricing import PriceMap, Row, check_numbers, price_result
from app.calculation.values import CalcError, js_round


@dataclass
class CalcOutput:
    #: JSON-safe copy of `result`, fields in the order of the declaration
    result: Optional[dict[str, Any]] = None
    lines: dict[int, Any] = field(default_factory=dict)
    rows: list[Row] = field(default_factory=list)
    total: float = 0
    per_item: float = 0
    error: Optional[CalcError] = None


def calculate(code: str, options: RunOptions, prices: PriceMap, divisor: float) -> CalcOutput:
    """`divisor`: quantity × sets; a booklet: sets; T-shirts: the sum of the size table.

    Problems of the code are not raised: they come back as `error` with a line number."""
    lines: dict[int, Any] = {}
    try:
        run = run_code(code, options)
        lines = run.lines
        check_numbers(run.result, run.field_lines)
        rows, total = price_result(run.result, prices, run.field_lines)
    except CalcError as e:
        return CalcOutput(lines=lines, error=CalcError(e.message, e.line or 1, e.column))
    per_item = js_round(total / divisor * 100) / 100 if divisor > 0 else 0
    return CalcOutput(result=plain(run.result), lines=lines, rows=rows, total=total, per_item=per_item)
