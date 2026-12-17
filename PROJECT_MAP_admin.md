# PROJECT MAP — admin (v1, заморожена)
_Last updated: 2026-12-17 · scanned from develop (14c6d86); code unchanged since 15.05.2026_

> Нова адмінка — **admin-v2** (`services/admin-v2/`), карта: [PROJECT_MAP_admin-v2.md](PROJECT_MAP_admin-v2.md). Дизайн v2 — тільки `docs/admin-design/`.
> v1 заморожена: працює на SVR (admin.xprnt.top), нові фічі не розробляються.

## Статус переходу
| Версія | Стек | Папка | Стан |
|---|---|---|---|
| v1 | react-admin 5 + MUI 9, JS | `services/admin/` | Заморожена, задеплоєна на SVR |
| v2 | React 19 + Vite 8 + TS, Tailwind 4, shadcn/ui, TanStack Query/Table, MSW | `services/admin-v2/` | Клікабельний прототип на моках, у develop; у prod-compose ще немає |

## Service overview (v1)
| Item | Value |
|---|---|
| Location | services/admin/ |
| Dev port | 3001 (container xprnt-admin) |
| Prod | https://admin.xprnt.top — 127.0.0.1:3001 за nginx; той самий Vite dev server (Dockerfile.dev), src/ змонтовано read-only з /opt/xprnt/repo |
| API | Vite proxy `/api` → VITE_API_TARGET (dev compose: http://order-service:8000) |
| Docker | Dockerfile.dev — node:20-alpine, npm install, EXPOSE 3001 |
| CI | не тестується в ci.yml |

## Stack (v1)
react ^19.2.6 · react-admin ^5.14.6 · @mui/material ^9.0.1 · @mui/icons-material ^9.0.1 · @emotion/react, @emotion/styled · ra-data-json-server ^5.14.6 (не використовується) · vite ^8.0.12 · eslint 10.

## File index (v1)
| File | Responsibility |
|---|---|
| package.json, vite.config.js | Скрипти; dev server :3001, allowedHosts admin.xprnt.top, proxy /api |
| src/main.jsx | React root |
| src/App.jsx | `<Admin>` з усіма Resource |
| src/authProvider.js | Login / logout, token + role у localStorage, identity, permissions |
| src/dataProvider.js | Кастомний provider поверх /api/v1 |
| src/resources/users/ | UserList, UserShow |
| src/resources/companies/ | CompanyList, CompanyEdit |
| src/resources/categories/ | CategoryList, CategoryEdit, CategoryCreate |
| src/resources/products/ | ProductList (+ кнопка «Import CSV» → POST /api/v1/products/import, звіт у toast), ProductEdit, ProductCreate |
| src/resources/prices/ | PriceList, PriceCreate |
| src/resources/priceMultipliers/ | MultiplierList, MultiplierEdit, MultiplierCreate |
| src/resources/orders/ | OrderList, OrderShow (лише перегляд) |
| src/resources/sizes/ | SizeList, SizeEdit, SizeCreate |
| src/resources/measurementUnits/ | UnitList, UnitCreate |

## Auth flow
- POST /api/v1/auth/login {email, password} → access token; `token` і `role` у localStorage; роль декодується з JWT через atob() без перевірки підпису.
- Identity: GET /api/v1/users/me. Logout: POST /api/v1/auth/logout + очищення localStorage.
- Auto-refresh немає: через 30 хв потрібен повторний вхід.

## Config / Env vars
| Var | Default | Призначення |
|---|---|---|
| VITE_API_TARGET | http://localhost:8000 | Proxy target для /api |

## Known issues
| Location | Note |
|---|---|
| src/authProvider.js | Немає refresh; роль з JWT без перевірки підпису |
| src/dataProvider.js | getList повертає total = list.length — пагінація некоректна |
| src/resources/products/ | Показує categoryId замість назви |
| src/resources/orders/ | Показує companyId замість назви |
| src/resources/prices/ | PriceCreate б'є в POST /api/v1/prices/, який зараз падає з 500 (див. order-service Known issues) |
| docker-compose.prod.yml | У prod працює Vite dev server — потрібен build + nginx |

## What is NOT implemented (v1, і не буде — усе це в v2)
Super orders, payments, deliveries, довідники (типи доставки/оплати, продавці, команди, ролі), зміна статусу замовлення, створення користувачів і ролі, оновлення токена, дизайн-файли, формат номерів W-/O-.
