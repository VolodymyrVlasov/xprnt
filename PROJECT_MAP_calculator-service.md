# PROJECT MAP — calculator-service
_Last updated: 2026-12-17 · scanned from develop (14c6d86); code unchanged since 09.05.2026_

## Service overview
| Item | Value |
|---|---|
| Location | services/calculator-service/ |
| Runtime | Python / FastAPI (requirements unpinned) |
| Database / cache | none |
| API prefix | /calculate |
| Dev port | none — not in docker-compose.dev.yml or prod; run standalone (`uvicorn app.main:app`) |
| Health | GET /health → {"status": "ok", "service": "calculator-service"} |
| CI | not in ci.yml (no job, not a required check) |
| Status | **Stub** — always returns totalPrice "0.00" |

## File index
| File | Responsibility |
|---|---|
| app/config.py | ALLOWED_ORIGINS, ORDER_SERVICE_URL (env_file `.env`) |
| app/main.py | App, CORS, router, /health |
| app/routes/calculator.py | POST /calculate |
| app/schemas/calculator.py | SizeInput, CalculatorRequest, CartItemDraft, CalculateResponse |
| app/services/calculator.py | calculate(): names from order_client, builds CartItemDraft, price 0.00 |
| app/services/order_client.py | get_product(): hardcoded stub (no HTTP call) |
| tests/ | test_health (1), test_calculate (2) |

## Endpoints
| Method | Path | Description | Auth |
|---|---|---|---|
| POST | /calculate | Body `{size{diameter,radius,width,height}, materialProductId, coatingProductId, cutTypeId, quantity}` → `{cartItemDraft{categoryId (zero UUID), cartItemType "configured", name "ЗАГЛУШКА…", shortName, amount, totalPrice "0.00", pricedAt}}` | No |
| GET | /health | Health check | No |

## Config / Env vars
| Var | Default | Purpose |
|---|---|---|
| ALLOWED_ORIGINS | ["http://localhost:3000", "http://localhost:5173"] | CORS |
| ORDER_SERVICE_URL | http://localhost:8000 | Intended product source (unused) |

## Requirements
fastapi, uvicorn[standard], pydantic, pydantic-settings, httpx, pytest, pytest-asyncio — all unpinned.

## Target contract (from admin-v2 mocks and the nomenclature design)
The admin-v2 prototype already calls a richer API (mocked, not implemented here):
- `GET /api/v1/calculator/products`, `GET /api/v1/calculator/products/{id}` — products enabled in the calculator;
- `POST /api/v1/calculator/calculate` — productId, size, material, print technology, chromaticity, coating, cut type, post operations, quantity, sets, pages, VDP, manual impose qty, discount → cartItemDraft with `products[]`, subtotal, discounts, totalPrice, unitPrice, breakdown, minutes, bleedSize;
- `POST /api/v1/calculator/preflight`.
Pricing rules to move here from admin-v2 (`src/features/nomenclature/pricing.ts`, `rollLayout.ts`, `drying.ts`): 11 tiers (1, 5, 10, 20, 40, 50, 100, 200, 400, 500, 1000), price = ceil(costUah × mult / round) × round (round 5 ₴ at tier 1, 1 ₴ from 5+), print prices from equipment modes, roll layout with orientations A/B and kRoll = L/(L−waste), drying pause = max over material and coatings. Details: docs/admin-design/specs/25-nomenclature.md, 26-equipment.md.

## Known issues and TODOs
| Location | Note |
|---|---|
| app/services/calculator.py | totalPrice hardcoded 0.00; categoryId zero UUID |
| app/services/order_client.py | No HTTP call to order-service |
| app/config.py | ORDER_SERVICE_URL unused |
| requirements.txt | Unpinned |
| docker-compose*, ci.yml | Service not deployed and not tested in CI |

## What is NOT implemented
Real pricing, product data fetch, area/roll layout, auth, compose service, CI job, the admin-v2 contract above.
