# PROJECT MAP — calculator-service
_Last updated: 2026-12-30 · order-service calculates every product here_

## Service overview
| Item | Value |
|---|---|
| Location | services/calculator-service/ |
| Runtime | Python 3.12 / FastAPI (requirements unpinned) |
| Database / cache | none: everything a calculation needs comes in the request |
| API prefix | /calculate |
| Dev port | 8002 in the Dockerfile; not in docker-compose.dev.yml or prod |
| Health | GET /health → {"status": "ok", "service": "calculator-service"} |
| CI | not in ci.yml: run `pytest` by hand |
| Status | Calculates every product of the constructor for order-service (CALCULATOR_SERVICE_URL); its compose service waits for a merge by Володимир |

## File index
| File | Responsibility |
|---|---|
| app/config.py | ALLOWED_ORIGINS, ORDER_SERVICE_URL (env_file `.env`) |
| app/main.py | App, CORS, router, /health |
| app/routes/calculator.py | POST /calculate, /calculate/preview, /calculate/validate, /calculate/from-prices |
| app/schemas/calculator.py | Bodies of the four requests |
| **app/calculation/** | **The engine: knows nothing about products** |
| values.py | JavaScript numbers, objects, `undefined`; CalcError |
| parser.py | Text of the code → tree; refuses everything outside the subset |
| interpreter.py | Static checks and execution with limits (100 000 steps, 50 calls, 10 000 items) |
| methods.py | itemsPerSheet, gridPerSheet, clicksPerSheet, contourLength, rollLength, rollLengthMixed, getPrice |
| prices.py | 11 tiers, sale prices of items and options, amortisation, roll waste, sheet units, drying |
| roll_layout.py | Rows on a roll in two orientations |
| pricing.py | Quantities of `result` → tier, price, cost, total |
| run.py | One calculation: code → numbers → prices |
| templates/*.js | Default code of the 7 templates, word for word from specs/16-cnst-formulas.md |
| **app/products/** | **From a product and the picked values to a calculation** |
| models.py | Pydantic models: Product, CalcValues, Sources (camelCase JSON) |
| params.py | Names of parameters and their variables |
| sources.py | Print, cut and coating options of a material from its finishing |
| defaults.py | Values a calculator opens with |
| inputs.py | Variables of the code, price map, forbidden names |
| plan.py | The answer: price, sheet and roll layouts, wrong values |
| check.py | Errors and warnings of a product, control examples, preview of the code, «від … ₴/шт» |
| tools/golden.test.ts | Writes tests/golden/*.json from the code of admin-v2 (command inside) |
| tests/ | test_vectors (21 control cases), test_golden and test_check (same answers as admin-v2), test_limits, test_calculate, test_health |

## Endpoints
| Method | Path | Description | Auth |
|---|---|---|---|
| POST | /calculate | `{product{templateKey, params, calculation{code, extras}, tech}, values, sources{groups, items, machines}, audience}` → `{total, perItem, quantity, issues, sheets, roll, rows, result}` | No |
| POST | /calculate/preview | `{product, values, sources}` → `{result, lines, rows, total, perItem, errors, examples, units}` | No |
| POST | /calculate/validate | `{product, sources}` → `{errors, warnings}` | No |
| POST | /calculate/from-prices | `{products: {id: product}, sources}` → `{id: price or null}` at the largest run | No |
| GET | /health | Health check | No |

- `product`, `values` and `sources` have the fields of admin-v2 `features/constructor/types.ts`; unknown fields are ignored. Prices in `sources` are ready 11-tier sale prices in ₴.
- `values` may be empty: what is not sent takes the default of the product, `null` means «not selected».
- `audience` is `site` by default: no `rows` and no `result`. `admin` gets them.
- Wrong values and errors of the code are not HTTP errors: `total` is null, `issues` says why.
- The answer has no `minutes` and `work`: the planning counts them from `rows` (`op`, `qty`).

## Config / Env vars
| Var | Default | Purpose |
|---|---|---|
| ALLOWED_ORIGINS | ["http://localhost:3000", "http://localhost:5173"] | CORS |
| ORDER_SERVICE_URL | http://localhost:8000 | Unused |

## Rules
- The code of a product is JavaScript for its author, but it is never executed: the service parses and walks it itself.
- While the browser calculates too, a change of a formula goes to both places: admin-v2, then `tools/golden.test.ts`, then here until the tests pass.
- Differences from admin-v2, on purpose: `010` is refused (JavaScript reads it as 8); over 200 000 rows on a roll is an error; a host function called by `map` and the like is one step; numbers over 1 000 000 000 are refused with 422.

## What is NOT implemented
| What | Where it is now |
|---|---|
| Nomenclature, equipment and products from the database | order-service reads them and sends in the request |
| Production time, layout requirements, preflight | admin-v2 |
| Auth, compose service, CI job | — |
