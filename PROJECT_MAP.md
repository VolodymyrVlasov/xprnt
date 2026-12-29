# PROJECT MAP — xprnt monorepo
_Last updated: 2026-12-17 · scanned from develop (14c6d86)_
_Scope: full — order-service, design-service, calculator-service, sync-service, admin (v1), admin-v2_

## Detailed service maps
| Service | Map file | State |
|---|---|---|
| order-service | [PROJECT_MAP_order-service.md](PROJECT_MAP_order-service.md) | Working API |
| design-service | [PROJECT_MAP_design-service.md](PROJECT_MAP_design-service.md) | Upload, previews, claim |
| calculator-service | [PROJECT_MAP_calculator-service.md](PROJECT_MAP_calculator-service.md) | Calculates every product of the constructor; data comes in the request of order-service |
| sync-service | [PROJECT_MAP_sync-service.md](PROJECT_MAP_sync-service.md) | Stub (/health only) |
| admin (v1) | [PROJECT_MAP_admin.md](PROJECT_MAP_admin.md) | Frozen, in prod |
| admin-v2 | [PROJECT_MAP_admin-v2.md](PROJECT_MAP_admin-v2.md) | Prototype on MSW mocks, dev only; product constructor and one calculator for constructor, orders and site, T-shirt design editor, client contracts and public offer — map 2026-12-28 |

## Repository structure
```
xprnt/
├── .github/workflows/
│   ├── ci.yml                 ← tests + docker build + admin-v2 on push/PR to main and develop
│   ├── deploy-office.yml      ← deploy to SVR on push to main (self-hosted runner)
│   └── release.yml            ← version tag + GitHub Release on push to main
├── docker-compose.dev.yml     ← all services + infra + pgadmin, admin, admin-v2
├── docker-compose.prod.yml    ← SVR: order, design, sync-office, admin + infra (127.0.0.1 ports)
├── infra/postgres/init.sql    ← uuid-ossp, pg_trgm for order_db
├── docs/admin-design/         ← ЄДИНИЙ дизайн-пакет admin-v2 (README, screens/, specs/, xprnt.css v63, CHANGELOG, IMPLEMENTATION_STATUS)
├── services/
│   ├── order-service/         ← FastAPI, src/ (models, repository, routes, schemas, services, utils), alembic
│   ├── design-service/        ← FastAPI, app/ (models, repository, routes, schemas, services, utils), alembic (2 migrations)
│   ├── calculator-service/    ← FastAPI, formulas and prices
│   ├── sync-service/          ← FastAPI stub, src/main.py
│   ├── admin/                 ← v1: react-admin 5 + MUI (JS), frozen
│   └── admin-v2/              ← v2: React 19 + TS + Vite 8 + Tailwind 4 + shadcn/ui + TanStack + MSW
├── DEPLOY.md
├── README.md
└── PROJECT_MAP*.md
```
Gitignored: `.env*` (крім `.env.example`), `.claude/`, `OFFICE_SERVER.md`, `/admin-design/`, `*.zip`, `.DS_Store`, node_modules, dist.

## Services table
| Service | Type | Dev port (host) | Stack | DB | Container |
|---|---|---|---|---|---|
| order-service | Python API | 8000 | FastAPI 0.115.6 / SQLAlchemy 2 / asyncpg | PostgreSQL order_db | order-service |
| design-service | Python API | 8001 | FastAPI 0.115.6 / SQLAlchemy 2 / MinIO | PostgreSQL design_db | design-service |
| sync-service (vps) | Python stub | 8002 | FastAPI 0.115.6 | — | sync-service-vps |
| sync-service (office) | Python stub | 8003 | FastAPI 0.115.6 | — | sync-service-office |
| calculator-service | Product calculation | 8002 (inside the network) | FastAPI (unpinned) | — | — |
| admin (v1) | React SPA | 3001 | React 19 / react-admin 5 / Vite 8 | — | xprnt-admin |
| admin-v2 | React SPA (prototype) | 3002 | React 19 / TS / Vite 8 / Tailwind 4 / shadcn/ui / MSW | — (mocks) | xprnt-admin-v2 |
| postgres-order | PostgreSQL | 5432 | postgres:16 | order_db | postgres-order |
| postgres-design | PostgreSQL | 5433 | postgres:16 | design_db | postgres-design |
| minio | Object storage | 9000 / 9001 | minio/minio:latest | — | minio |
| redis | Cache / queue | 6379 | redis:7-alpine | — | redis |
| pgadmin | DB UI (dev only) | 5050 | dpage/pgadmin4 | — | pgadmin |

## Infrastructure (docker-compose.dev.yml)

### order-service
- Build: ./services/order-service
- Ports: 8000:8000
- env_file: .env.dev
- depends_on: postgres-order (healthy), redis (healthy)
- Network: xprnt-network
- restart: unless-stopped

### design-service
- Build: ./services/design-service
- Ports: 8001:8000
- env_file: .env.dev
- depends_on: postgres-design (healthy), minio (healthy), redis (healthy)
- Network: xprnt-network
- restart: unless-stopped

### sync-service-vps
- Build: ./services/sync-service
- Ports: 8002:8000
- env_file: .env.dev + ROLE=vps
- Network: xprnt-network
- restart: unless-stopped

### sync-service-office
- Build: ./services/sync-service
- Ports: 8003:8002
- env_file: .env.dev + ROLE=office
- Network: xprnt-network
- restart: unless-stopped
- Note: port mapping 8003:8002 but app listens on 8000 — likely bug (fixed in prod)

### postgres-order
- Image: postgres:16
- Ports: 5432:5432
- POSTGRES_DB=order_db, POSTGRES_USER=postgres, POSTGRES_PASSWORD=postgres
- Volume: postgres_order_data + ./infra/postgres/init.sql
- Healthcheck: pg_isready -U postgres -d order_db (interval 10s, timeout 5s, retries 5)

### postgres-design
- Image: postgres:16
- Ports: 5433:5432
- POSTGRES_DB=design_db, POSTGRES_USER=postgres, POSTGRES_PASSWORD=postgres
- Volume: postgres_design_data
- Healthcheck: pg_isready -U postgres -d design_db

### minio
- Image: minio/minio:latest
- Ports: 9000:9000, 9001:9001
- MINIO_ROOT_USER=minioadmin, MINIO_ROOT_PASSWORD=minioadmin
- Volume: minio_data
- Command: server /data --console-address ":9001"
- Healthcheck: curl -f http://localhost:9000/minio/health/live

### redis
- Image: redis:7-alpine
- Ports: 6379:6379
- Volume: redis_data
- Healthcheck: redis-cli ping

### pgadmin
- Image: dpage/pgadmin4
- Ports: 5050:80
- PGADMIN_DEFAULT_EMAIL=admin@xprnt.dev, PGADMIN_DEFAULT_PASSWORD=admin
- depends_on: postgres-order, postgres-design

### admin (v1)
- Build: ./services/admin Dockerfile.dev
- Container name: xprnt-admin
- Ports: 3001:3001
- Volumes (hot reload): src/, public/, index.html, vite.config.js
- Environment: VITE_API_TARGET=http://order-service:8000
- depends_on: order-service

### admin-v2
- Build: ./services/admin-v2 Dockerfile.dev (node:22-alpine)
- Container name: xprnt-admin-v2
- Ports: 3002:3002
- Volumes (hot reload): src/, public/
- Environment: VITE_USE_MOCKS=true, VITE_IDLE_MINUTES=15, VITE_API_TARGET=http://order-service:8000
- No depends_on: всі API відповідає MSW у браузері

## Infrastructure (docker-compose.prod.yml)
Деталі — DEPLOY.md.
- Включено: order-service, calculator-service, design-service, sync-service-office, admin (v1), postgres-order, postgres-design, minio, redis.
- Виключено: sync-service-vps (лише на VPS), pgadmin, admin-v2.
- Порти прив'язані до 127.0.0.1 (назовні через nginx); `restart: always`; `env_file: .env.prod` (на сервері, не в git).
- admin (v1) у проді — той самий Vite dev server (Dockerfile.dev), src/ змонтовано read-only з /opt/xprnt/repo.
- sync-service-office: порт 127.0.0.1:8002:8000 (у dev-compose досі 8003:8002 — баг).

## CI/CD
| Workflow | Файл | Тригер | Runner | Що робить |
|---|---|---|---|---|
| CI | `.github/workflows/ci.yml` | push/PR → main, develop | ubuntu-latest | Test order-service, Test design-service, Test sync-service, Test calculator-service (pytest, Python 3.12); Docker build check (після чотирьох тестів: збірка order/design/sync/calculator); Test admin-v2 (Node 22: npm ci, lint, `tsc -b`, `npm run test --if-present`, build) |
| Deploy → Office Server | `.github/workflows/deploy-office.yml` | push → main | self-hosted [office] (SVR) | git reset на origin/main → .env.prod → compose down → infra → alembic upgrade (order, design) → compose up --build → curl /health 8000/8001/8002 |
| Release | `.github/workflows/release.yml` | push → main | ubuntu-latest | Перша версія з `services/admin-v2/src/features/about/releases.json` → позначка `vX.Y.Z` і GitHub Release зі списком змін; якщо позначка вже є, нічого не робить |

### Гілки, перевірки й автомердж (з 17.12.2026)
- `develop` — інтеграційна гілка, захищена: зміни лише через PR (0 approvals), обов'язкові перевірки — Test order-service, Test design-service, Test sync-service, Docker build check, Test admin-v2; strict = false; `enforce_admins` = false (адмін репо технічно може змерджити в обхід перевірок).
- У репо ввімкнено Allow auto-merge і видалення гілок після мерджу. Агент відкриває PR у develop і вмикає автомердж; GitHub зливає, коли всі обов'язкові перевірки зелені.
- `main` — прод. develop → main мерджить тільки Володимир вручну; push у main запускає деплой на SVR.
- admin (v1) у CI не перевіряється.

## Cross-service dependencies
| Dependency | From | To | Mechanism |
|---|---|---|---|
| design_id у cart items | order-service | design-service | cart_items.designId UUID, без FK (cross-DB) |
| productId у FPD designs | design-service | order-service | fpd_designs.productId UUID, без FK |
| user_id у customer designs | design-service | order-service | customer_designs.user_id UUID, без FK |
| Cart claim → design claim | order-service | design-service | HTTP POST {DESIGN_SERVICE_URL}/designs/claim з JWT; помилка не фатальна (дефолтний URL :8001 не збігається з внутрішнім портом 8000) |
| JWT | design-service | order-service | Спільний JWT_SECRET; design-service лише декодує |
| "sync:designs" | design-service | sync-service | Redis lpush; споживача немає |
| Product data | calculator-service | — | Приходить у запиті POST /calculate, поки номенклатури й обладнання немає в БД |
| Admin UI | admin (v1) | order-service | Vite proxy /api → order-service:8000 |
| Admin UI | admin-v2 | (майбутні) order-service, calculator-service, design-service та нові сервіси | Зараз MSW-моки в браузері; після VITE_USE_MOCKS=false — Vite proxy /api → order-service |

## Shared env vars
| Var | Services | Notes |
|---|---|---|
| JWT_SECRET, JWT_ALGORITHM | order-service, design-service | Мають збігатися |
| REDIS_URL | order-service, design-service | Один Redis |
| MINIO_ACCESS_KEY / MINIO_SECRET_KEY | design-service, minio | = MINIO_ROOT_USER / PASSWORD |
| VITE_API_TARGET | admin, admin-v2 | Ціль Vite proxy |

## Authentication model
order-service видає JWT HS256: access (30 хв, `{sub, role, type: "access"}`) у тілі відповіді, refresh (30 днів) — HttpOnly cookie `refresh_token`. Входи: email + пароль, SMS OTP (TurboSMS), Google OAuth. design-service перевіряє той самий токен без запиту до БД. admin v1 тримає token і role у localStorage, роль декодує через atob(); auto-refresh немає. admin-v2 поки має фейкову авторизацію в моках (ті самі шляхи /auth/*).

## Roles
| Role | Key permissions (order-service) |
|---|---|
| admin | Усі ендпоінти, будь-які переходи станів |
| manager | Більшість керування; повний ланцюг станів замовлення |
| prepress | Стани execution→printing→printed; order paths |
| postpress | Стани printed→postprint→done/waiting_delivery |
| client | Свої замовлення, своя компанія, кошик |
Ролі й команди (Препрес, Постпрес, Менеджери) засіваються на старті. admin-v2 використовує ролі admin, manager, prepress, postpress.

## External services
| Service | Used by | Status |
|---|---|---|
| TurboSMS | order-service — SMS OTP | Active |
| Google OAuth | order-service | Active |
| MinIO | design-service | Active |
| Redis | order-service (OTP, OAuth state), design-service (sync queue) | Active |
| Nova Post API | order-service (поле), admin-v2 (моки ТТН, міста, відділення) | Not implemented |
| ЄДР (реєстр компаній) | admin-v2 мок `/edr/:code` | Not implemented |

## Design package (admin-v2)
`docs/admin-design/` — єдине місце: README.md (індекс розділів 01–26, «Пакет від 27.12.2026, xprnt.css v49»), screens/<Board>.html|png (SPEC у <head>), specs/NN-<розділ>.md (25 — номенклатура, 26 — обладнання), xprnt.css, CHANGELOG.md, IMPLEMENTATION_STATUS.md. Інших копій у репо немає; `/admin-design/` і `*.zip` у .gitignore.

## What is NOT implemented (global)
| Feature | Where | Status |
|---|---|---|
| Real price calculation | calculator-service | Ready, same prices as admin-v2; not deployed and not connected to the admin |
| Nomenclature / equipment backend (equipment events, option prices with amortisation) | order-service / calculator-service | Designed + mocked in admin-v2 only |
| Admin-v2 backend contracts (journal tabs/facets/cursor, clients model, notifications, analytics, production schedule, purge, permissions) | various | Mocked only |
| File sync VPS ↔ office | sync-service | Stub |
| Paginated lists with totals | order-service | Not wired |
| Nova Post, fiscal receipts, invoices, email | order-service | Not implemented |
| W-/O- order number formatting | order-service | DB field only |
| Token auto-refresh | admin v1, admin-v2 | Not implemented |
| Prod build for admin (v1) and admin-v2 | compose | v1 runs Vite dev server; v2 not deployed |
| `POST /api/v1/prices/` | order-service | Broken (500) — see order-service map |
