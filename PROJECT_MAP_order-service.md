# PROJECT MAP — order-service
_Last updated: 2027-01-02 («Розподіл коштів»; «Склад»; ТТН of Nova Poshta; online payment; «Банк»; «Каса»; schedule of the workshop; orders; products of the constructor)_

## Service overview
| Item | Value |
|---|---|
| Location | services/order-service/ |
| Runtime | Python 3.12 (CI) / FastAPI 0.115.6 / SQLAlchemy 2.0.36 async + asyncpg |
| Database | PostgreSQL 16 — `order_db` (container postgres-order) |
| Cache | Redis 7 — OTP codes, Google OAuth state |
| API prefix | /api/v1 |
| Dev port | 8000 (host) → 8000 (container) |
| Health | GET /health → {"status": "ok", "service": "order-service"} |
| Docs | /docs, /redoc |
| Status | Working: sign-in, employees, branches, own companies, rights, nomenclature, equipment, rates, dictionaries, clients, modules, settings, orders with payments marked by hand, ТТН of Nova Poshta, schedule of the workshop and the ready time, stock of every branch |

## File index
| File | Responsibility |
|---|---|
| src/config.py | Pydantic settings (env vars below); env_file `.env.dev` |
| src/main.py | App factory, lifespan (Redis, OTP/SMS/Google services, seeding), CORS, routers under /api/v1 |
| src/database.py | Async engine, session factory, DeclarativeBase |
| src/dependencies.py | get_db, get_current_user, get_current_user_optional, require_role(*roles), app-state accessors |
| src/seeds.py | Startup seed: roles, teams, reasons, programs for files, the first branch, employee cards, link of the first admin |
| src/admin_link.py | A link for an admin who lost the password |
| src/models/staff.py, src/schemas/staff.py | Branches, employees, schedules, shifts, sessions |
| src/services/access.py | Sessions, lock, password link |
| src/services/staff.py | Rules of employees and branches |
| src/services/people.py | One card with several roles: links of employees and suppliers with contacts and companies, who may change what, roles on and off, `make_missing_cards` at the start |
| tests/test_people.py | Several rights, cards of employees and suppliers, merging, skills, handing work over |
| src/services/rights.py, src/services/own_companies.py, src/routes/system.py | «Права доступу», «Компанії» |
| src/services/work_hours.py | Working time, even distribution of shifts |
| src/routes/employees.py, src/routes/branches.py | «Працівники», «Філії» |
| src/models,schemas/{nomenclature,equipment,office}.py | Tables and camelCase JSON of «Номенклатура», «Обладнання», «Курси валют», «Довідники» |
| src/routes/nomenclature.py, src/services/nomenclature.py | Tree, groups, positions; versions of tiers, history of prices, cleaning of references |
| src/routes/equipment.py, src/services/equipment.py | Equipment, folders, breakdowns, uploads |
| src/routes/office.py, src/services/office.py | Rates and the National Bank, dictionaries, files |
| src/services/pricing.py | Prices by 11 tiers: material and equipment option |
| src/services/files.py | Uploaded files in FILES_DIR |
| tests/conftest.py | API over SQLite in memory (or PostgreSQL by TEST_DB_URL) and fakeredis |
| tests/test_catalog.py, tests/data/prices.json | The new sections; prices counted by the code of admin-v2 |
| src/models/base.py | TimestampMixin — createdAt / updatedAt |
| src/models/user.py | Users |
| src/models/client.py, src/schemas/clients.py | Contacts, companies of clients, links, history, tabs |
| src/routes/clients.py, src/services/clients.py | «Клієнти»: search, duplicates, links, merging, history |
| src/models,schemas/constructor.py | `constructor_products`, `constructor_events`; JSON of «Конструктор виробів» and `CalculatedLine` of an order |
| src/routes/constructor.py | Templates, categories, sources, products, history, check, calculation |
| src/services/constructor.py | Templates (src/product_templates.json, written by admin-v2 `constructor/serverTemplates.test.ts`), where machine options are used, `follow_options` |
| src/services/product_history.py | «Хронологія змін»: port of admin-v2 `model/history.ts` |
| src/services/calculator.py | Client of calculator-service: 503 when it is away |
| src/services/calculation.py | `answer` for the panel, **`calculate_line` for a line of an order** |
| src/services/sources.py | `build_sources`: nomenclature and equipment with sale prices |
| tests/test_constructor.py, test_product_history.py | Products and prices through the real application of ../calculator-service |
| src/models/order.py | OrderCounters, Orders, OrderItems, OrderEvents, OrderComments, OrderPayments, IssuedForms, OrderViews |
| src/schemas/order.py | Orders in snake_case; insides of an item, money and forms in camelCase, as admin-v2 has them |
| src/routes/orders.py, src/routes/print_forms.py | «Замовлення», the document of an order, its files, money and printed forms |
| src/services/orders.py | Create, change, items (`sell` — the only place where a price enters an order), repeat, reprint |
| src/services/order_states.py | States and allowed moves, the same as admin-v2 lib/status.ts |
| src/services/order_base.py | Numbers, visibility by branches, history, the seller of an order |
| src/services/order_money.py | Payments marked by hand, cancelling, who may start without money |
| src/routes/cash.py, src/schemas/money.py | «Каса»: receipts, shifts, «Оплата» (`/pos`), connections of the companies |
| src/services/kasa.py | Client of Вчасно.Каса API v3: requests and what an answer means. Never run with a real register |
| src/services/receipts.py | Issuing, repeating and sending receipts, shifts, the drawer; a row with a unique tag is saved before every request |
| src/services/returns.py | Return by items: what may be returned, refunds, receipts of a return |
| src/services/cash.py | What «Каса» shows: journals, one receipt, shifts, orders of the cashier |
| src/services/money_settings.py | Keys and checks of the services of every company, rules of «Каса» and «Банк» |
| src/services/money_worker.py | Every minute: repeats receipts without an answer, closes the shifts of the day, asks LiqPay and monopay about the links, asks the banks |
| src/services/gateways.py | Requests to LiqPay (v7) and monopay. Never run with a real key |
| src/services/acquiring.py, src/models/acquiring.py | Links of payment, the money found by them, refunds asked from the services |
| src/routes/acquiring.py | Notifications of LiqPay and monopay: they only make the server ask the service itself |
| src/models/bank.py, src/schemas/bank.py, src/routes/bank.py | «Банк»: operations and their allocations to orders |
| src/services/banks.py | Requests to «Автоклієнт» of ПриватБанк and the personal API of monobank. Never run with a real token |
| src/services/bank_feed.py | When a statement is asked for and what is done with new operations; the place it has stopped at is in `money_connections.info` |
| src/services/bank.py | Allocation, hints, refunds, payouts of LiqPay and monopay, the journal and the accounts |
| src/services/bank_rules.py | Numbers of orders, fees and days in the purpose of a payment |
| src/services/order_journal.py | Filters (also `paid_from`, `paid_to`, `seller` for reports), tabs, facets, counters, «Потребують уваги» |
| src/models/baf.py, src/schemas/baf.py | `baf_imports`, `baf_import_rows`, `baf_links`, `baf_orders`, `baf_refunds`; JSON of the import wizard |
| src/routes/baf.py | Import from BAF and old orders: `/baf/*` |
| src/services/baf_import.py, src/services/baf_undo.py | Writing the lists of the wizard (preview is the same code without commit); cancelling the last import |
| src/services/baf_jobs.py | Preview or import in the background: one at a time, in memory of the process, progress by rows |
| src/services/baf.py | Old orders: lists, views, turning one into a usual order |
| src/services/search.py, src/routes/search.py | Global search: clients, orders (old ones too), ТТН, products |
| tests/test_baf.py | Import and cancelling beside hand-entered records, money of old orders, search, rights |
| src/services/analytics.py, src/routes/analytics.py | Reports and widgets counted from orders, payments, refunds, chats; revenue plan |
| src/services/dashboard.py | Layout of the dashboard of an employee |
| tests/test_analytics.py | Every report against an independent count over 400 random orders; rights. Also run it with `TEST_DB_URL` |
| src/services/distribution.py | «Розподіл коштів»: pure calculation in kopecks, twin of admin-v2 `features/distribution/calc.ts` |
| src/services/finance.py, src/routes/finance.py, src/models/distribution.py, src/schemas/distribution.py | Setup, obligations, journal of distributions, sending to Telegram |
| tests/test_distribution.py, tests/data/distribution_vectors.json | The cases of the spec and random ones, shared with the TS twin; routes and rights |
| src/services/order_docs.py, src/services/order_messages.py | Which forms an order has; the text for the client |
| src/models,schemas,routes/production.py | Norms, rules of the plan, moves by hand, the saved plan; /production/*, /work-ops |
| src/services/plan.py | The planner without a database: port of admin-v2 `production/model/plan.ts`; `settle` keeps what has begun |
| src/services/production.py | `load_shop` (people, machines, orders, norms), `ready_by_schedule`, `advance` (the plan of this minute), `follow_clock` |
| tests/test_plan.py, tests/data/plan_vectors.json, tests/test_production.py | The planner against the answers of the TS code; queue, deadline, clock, rights |
| src/models,schemas,routes/stock.py | «Склад»: balances, rolls, documents and their lines, what a supplier calls an item |
| src/services/stock_model.py | Rules without a database: port of admin-v2 `mocks/stockStore.ts` and `features/stock/model.ts` |
| src/services/stock.py | `lock`, `Shelves` (the only place that changes a balance), reserve and «У роботі», `follow_order` (write-off at «Готово»), balances for the calculator |
| src/services/stock_docs.py | Receipts, write-offs, closing of a roll, counts, transfers, cancelling, the journal |
| src/services/designs.py | Settings, fonts, files and designs of Product Designer; `hold` keeps the designs of an order |
| src/services/pictures.py | What is inside a picture, PDF, SVG or font; previews; the simple removal of a background. Slow: run in a thread |
| src/services/programs.py | The bridge to the programs connected by an address: `process`, `Refused`, `Silent` |
| src/models/prepress.py, src/schemas/prepress.py, src/routes/prepress.py | «Префлайт» and «Імпозинг»: two tables, the journals, reports and actions |
| src/services/prepress.py | Which lines are checked and laid out (`touch`), the worker `follow_prepress`, `unprepared` (what stops printing), journals and reports |
| GET /files/{id}/pages/{n} (src/routes/office.py) | A page of an uploaded PDF or picture as WebP for the preflight report; by the address alone, like the file |
| src/services/preflight.py, src/services/imposition.py | The built-in checks of a file and the bridge to a preflight program; the layout on a sheet without a database |
| src/services/garments.py | «Лекала»: the rules of admin-v2 `model/template.ts` |
| src/services/stock_scan.py, src/services/invoice_reader.py | Draft of a receipt from a photo or PDF; the model is Claude Haiku through the official SDK. Never run with a real key |
| src/models,schemas/contract.py, src/routes/contracts.py | «Договори», addenda, templates, the public offer |
| src/contract_texts.json, src/services/contract_text.py | First texts and the rules without a database: port of admin-v2 `features/contracts`; both JSON files are renewed by its `serverTexts.test.ts` (WRITE=1) |
| src/services/contracts.py, offer.py, pdf.py | A contract from a draft to its end, letters with a PDF (fpdf2, src/fonts); versions of the offer |
| src/services/terms.py | What the contract of a buyer lets today: `valid`, `debts`, `start_blocks` |
| src/models,schemas,routes,services/merged.py | «Зведені замовлення»: composition, invoice, payments; the order of locks is in the docstring |
| tests/test_contracts.py, test_merged.py, test_contract_text.py | Contracts and work without prepayment; super-orders with the bank; texts against the answers of the TS code |
| tests/test_stock.py | Documents, orders, two branches, counts, rights; the reader is played by a function. Also run it with `TEST_DB_URL` |
| src/models/reference.py | Roles, Teams |
| src/repository/*.py | BaseRepository[T] and the repository of users |
| src/routes/*.py | HTTP layer, one file per prefix (see Endpoints) |
| src/schemas/*.py | Pydantic models |
| src/services/auth.py | bcrypt hashing, JWT access/refresh create + verify |
| src/services/user.py | create_user, update_user |
| src/services/otp.py | OTP generate/store/verify in Redis (cooldown, attempts) |
| src/models/shipment.py, src/schemas/shipment.py, src/routes/shipments.py | ТТН, its settings and the directories of Nova Poshta |
| src/services/novaposhta.py | Client of Nova Poshta API 2.0. Directories, price, day of arrival and tracking were run live without a key; everything that needs a key never was |
| src/services/delivery.py | Module `np`: a key, a contact person and the places of dispatch per own company, defaults of a new ТТН |
| src/services/shipments.py | Create, change, delete, marking PDF, `follow_parcels` every 30 min |
| src/services/sms.py | TurboSMS send_otp (never raises) |
| src/services/google_auth.py | Google OAuth code exchange + userinfo (raw httpx) |
| src/utils/phone.py | Phone normalisation for SMS login |
| tests/test_orders.py | From placing an order to «Готово», payments, rights, numbers, merging of clients |
| tests/test_acquiring.py | Online payment with both services played by `Pay` |
| tests/test_shipments.py | ТТН with Nova Poshta played by `NovaPoshta` |
| tests/test_bank.py | «Банк» with both banks played by `Banks` |
| tests/test_cash.py | «Каса» with a register played by `Kasa`; `TEST_DB_URL` adds the test of simultaneous requests |
| FULL_SNAPSHOT.md, SUMMARY.md | Older generated snapshots (07.05.2026) — superseded by this map |

## Models
Column names are the real DB names (camelCase); API JSON uses snake_case attribute names. All UUID PKs default to uuid4.

### Roles
Table: `roles`
| Column | Type | Constraint |
|---|---|---|
| id | UUID | PK · NOT NULL · default=uuid.uuid4 |
| role | String | UNIQUE · NOT NULL |
| createdAt | DateTime(tz) | NOT NULL · default=_utcnow (Python) |
| updatedAt | DateTime(tz) | NOT NULL · default/onupdate=_utcnow (Python) |

### Teams
Table: `teams`
| Column | Type | Constraint |
|---|---|---|
| id | UUID | PK · NOT NULL · default=uuid.uuid4 |
| name | String | NOT NULL |
| description | Text | NULL |
| createdAt | DateTime(tz) | NOT NULL · default=_utcnow (Python) |
| updatedAt | DateTime(tz) | NOT NULL · default/onupdate=_utcnow (Python) |

### Users
Table: `users`
| Column | Type | Constraint |
|---|---|---|
| id | UUID | PK · NOT NULL · default=uuid.uuid4 |
| name | String | NOT NULL |
| middlename | String | NULL |
| lastname | String | NULL |
| phone1 | String | NULL |
| phone2 | String | NULL |
| email | String | UNIQUE · NOT NULL |
| telegram | String | NULL |
| roleId | UUID | FK → roles.id · NOT NULL; the highest right of an employee |
| extraRoles | JSON | the other rights, [] by default |
| teamId | UUID | FK → teams.id · NULL |
| novaPostUserId | UUID | NULL |
| hashed_password | Text | NULL |
| phoneVerified | Boolean | NOT NULL · default=False · server_default="false" |
| googleId | String(128) | UNIQUE · NULL |
| authProvider | String(32) | NOT NULL · default="email" · server_default="email" |
| createdAt | DateTime(tz) | NOT NULL · default=_utcnow (Python) |
| updatedAt | DateTime(tz) | NOT NULL · default/onupdate=_utcnow (Python) |

Relationships: `role` → Roles

### Branches, WorkSchedules, Employees, Shifts, UserSessions (`src/models/staff.py`)
| Table | Columns |
|---|---|
| branches | id · name, city, address, sign, map, phone, messengerPhone, shelf (String) · pickup, workshop (Boolean) · hours (JSON: days, start, end, lunchStart, lunchMinutes) · transferHours · createdAt, updatedAt |
| work_schedules | id · name (UNIQUE) · rule (JSON: weekly / cycle) · createdAt, updatedAt |
| employees | id PK = FK → users.id · title · plan (main, reserve, none) · scheduleId FK NULL · otherJob JSON NULL · absences JSON · branchId FK · extraBranchIds JSON · linkNonce, linkUntil NULL · accessChangedAt, accessChangedBy NULL · contactId FK contacts UNIQUE NULL · createdAt, updatedAt |
| shifts | (employeeId, day) PK · start, end NULL (NULL — day off) · branchId FK NULL |
| own_companies | id · form · name · code UNIQUE NULL · vatCode, address, director · tax · vat, retail, isDefault · otherIncome JSON {year, amount} · accounts JSON [{id, iban, currency UAH/EUR/USD, isMain — main of its currency}] · createdAt, updatedAt |
| role_rights | (role, key) PK · allowed; only what differs from src/rights_default.json |
| user_sessions | id · userId FK, index · device · createdAt · seenAt |

`users` also has isActive, lastLoginAt, passwordChangedAt; email may be NULL.

### Clients (`src/models/client.py`)
| Table | Columns |
|---|---|
| contacts | id · name · nameKey, search (for comparison and search) · addresses JSON [{id, label, type, isDefault}] · managerId FK users NULL · duplicateOfId, mergedIntoId FK self NULL · isClient (false — only an employee or a supplier) · createdAt, updatedAt |
| contact_points | (contactId, kind, value) PK · position; kind: phone, email, telegram, viber, whatsapp, instagram |
| client_companies | as contacts, and fullName · code NULL, not unique · address · email, phone, iban NULL · vat Boolean NULL · tax · edo · source |
| company_members | (contactId, companyId) PK · role · isMain, isMainContact · since, until NULL · createdAt |
| client_events | id · clientId (contact or company) · at · authorId, author · text, details |
| client_tabs | userId PK · tabs JSON |

A row with `mergedIntoId` is hidden everywhere and stays for the history.

### Nomenclature, equipment, rates (`src/models/nomenclature.py`, `equipment.py`, `office.py`)
| Table | What is in it |
|---|---|
| nom_nodes | folders and groups of the tree: parentId, kind, name, position |
| nom_groups | id = FK → nom_nodes.id; unit, tierVersions JSON [{from, tiers}], finishing, roll, dryHours, options, attributes, swatches, sides, service |
| nom_items | integer id; groupId, supplierId, description, cost + currency, tiers NULL (NULL — the tiers of the group), finishing, roll, dryHours, sizes, rollWidths, thickness, attributes, cup, customerOwned |
| nom_prices | history: itemId, the day it works from, cost in ₴, 11 prices; a row in the future is a planned price |
| equipment, equipment_folders, equipment_events | machines of a branch with options JSON; folders; breakdowns, repairs, moves |
| stored_files | name, type, size of a file in FILES_DIR |
| exchange_rates, rate_rules | history of rates; mode (daily, manual), reserve, the last answer of the National Bank |
| dictionary_rows | suppliers and four lists of reasons; contactId, companyId FK UNIQUE NULL — the card of a supplier |

### Products of the constructor (`src/models/constructor.py`)
- `constructor_products`: id UUID, name + nameKey (UNIQUE with categoryId), categoryId and templateKey (keys of product_templates.json), description, status draft/enabled/disabled, imageId → stored_files, icon, JSON params, calculation, tech, view, updatedBy, createdAt, updatedAt.
- `constructor_events`: id, productId, at, author, text, changes JSON `[{label, from, to}]`.

### Modules (`src/models/module.py`)
| Table | What |
|---|---|
| modules | what the admin has changed in a service: `enabled`, `settings` JSON (sms, google: `name`; ai: AiSettings), `checkedAt`, `error` |
| module_keys | PK (`moduleId`, `scope`); scope "" \| company id \| `company:branch`; `secret` encrypted, `keyEnd` |
| file_programs | built-in and connected programs: place, params, values, source, `answers`, `secret` |
| panel_settings | key → JSON: `messages`, `discounts`, `print:{branchId}`, `finance` (partners, accounts, payees, step, chat) |

### Orders (`src/models/order.py`)
| Table | What is in it |
|---|---|
| order_counters | key (W, O, НР, ЗВ, РФ) PK · last; the row is locked while a number is taken, so numbers have no gaps or repeats |
| orders | source + numberId UNIQUE, number (W-0001, O-0001) UNIQUE · contactId, payerId NULL and their names on the day of the order · companyId FK own_companies · branchId, productionBranchId · managerId · status, paymentStatus, paymentMethod · total, discount · channel, urgent, delivery JSON, summary · deadline, readyAt · canceledFrom, originId, reprint JSON |
| order_items | position, name, params, qty, unit, price of the whole line, discount, minutes · layoutOk, preflightOk, imposeOk, ready · productId · materials, consumption, work, files, config JSON |
| order_events | history: at, author, role, group, text, data |
| order_comments | comments with a file; `system` — written by the program |
| order_payments | number (НР-…), method, amount, posting JSON, canceled JSON; key — against a double click; operationId, confirmedAt — proven by the bank or the service. Never deleted |
| payment_refunds | number (ПП-…), paymentId, amount, at, posting: money given back |
| payment_links | id is the number of the order for the service, externalId (invoiceId of monopay), url, amount, state open/paid/closed, nextAt, paymentId, details of the card |
| gateway_refunds | saved before the request; state asked/done/failed, recorded, form of the return |
| bank_operations | externalId (unique in a company; `manual-…` until the statement has it), currency + foreignAmount (an account in a currency: `amount` is the hryvnia equivalent; put to orders by hand only), kind income/payout/expense/refund, state and left follow from the allocations, refunds JSON |
| bank_allocations | operation → order and its payment, or a super-order and its payment |
| money_connections | (companyId, service, branch): name, test, account, since, error, info, drawer; the key is in module_keys with the scope `company` or `company:branch` |
| cash_shifts | number of the register, openedAt, closedAt, closed JSON, drawer; one open shift per company and branch |
| receipts | tag (unique, sent to the register), number (fiscal), kind sale/return/cashIn/cashOut, state done/error, lines, returned, posting, attempts, uncertain, retryAt |
| issued_forms | number and day of a printed form; the file itself is not stored |
| super_orders | number ЗВ-0001 PK, payerId or contactId, title, rule (empty — of the contract), invoiceNumber РФ-…, invoice JSON; `orders.superOrder` refers to it |
| super_order_payments, super_order_events | one transfer for the document; its parts are rows of order_payments «НР-00012/1» with `superPaymentId`; history |
| order_views | saved tabs and columns of a person |
| shipments | one live ТТН of an order: ttn, ref, company, sender, data JSON of the form, cost, eta, state, the last words of tracking |

### Contracts (`src/models/contract.py`)
| Table | What is in it |
|---|---|
| contracts | number «22/2026» UNIQUE, date, payerId or contactId, sellerId, templateId, terms JSON {pay, limit, until}, prolong, sections (own text), state draft/sent/signed, frozen (the text as sent), signedAt, scan, end, files |
| contract_addenda, contract_events | new terms from a day; history |
| contract_templates | «sale», «addendum» from the seeds, copies of the admin |
| offer_versions | published texts, never change; the draft and the settings are in panel_settings |
| design_files | originalId, previewId → stored_files; sourceId, `madeBy` {module, version, values} for the result of a module; format, size, `facts` |
| designs | id of the editor, sides (`front`, `back`, `sleeveLeft`, `sleeveRight`, `wrap`, `face`, `sheetFront`, `sheetBack`), edges, `sold` |
| garment_templates | name, groupId → nom_groups, attributes, neck, fit, sizes, photos, points |
| order_item_checks | one per line with a stored file: `key` of what was checked, state, checks, log, approval; a line sold before has none |
| order_item_layouts | one per line printed on sheets: hand-set params, layout, files of a program, state |

### Schedule of the workshop (`src/models/production.py`)
| Table | What is in it |
|---|---|
| work_norms | key PK (`eq:machine/option`, `nom:group`, `pack`) · setupMin, perHour · people JSON {employeeId: main / backup} · machineId (only for `nom:`) |
| plan_settings | branchId PK · payment until, ready at, reserve, backup gain, work of the reserve |
| work_pins | a move by hand: task id · employeeId, start · author, movedAt, was (whose it was) |
| work_tasks | (id, branchId) PK: the last plan, so that begun operations stay in place |

### Analytics (`src/models/analytics.py`)
| Table | Contents |
|---|---|
| revenue_plans | plan of a month for a branch or for all, spread, history |
| dashboard_views | layout of widgets of an employee |

### Fund distribution (`src/models/distribution.py`)
| Table | Notes |
|---|---|
| fund_distributions | date, version, input JSON (own copy of partners and accounts), result JSON as counted on save, author, sentAt |
| fund_obligations | what is paid regularly; progress is counted from the saved distributions, not stored |

### Stock (`src/models/stock.py`)
| Table | What is in it |
|---|---|
| stock_balances | PK (itemId, sizeId, branchId) · qty; sheets and pieces, may be below zero |
| stock_rolls | number R-0001 UNIQUE, itemId, sizeId (row of rollWidths), branchId, lengthM, restMp, status new/open/closed, openedAt, inTransit |
| stock_docs | type receipt/writeoff/order/close/count/transfer, number (ПН-, СП-, ПО-, ПМ-, the order or the roll), branchId, toBranchId, state draft/counting/transit/posted/canceled, supplier, invoice, `data` JSON of the form |
| stock_lines | the movements: docId, itemId, sizeId, branchId, roll, qty, cost of a unit on that day, at |
| stock_aliases, stock_packs | what a supplier calls an item and how many are in a pack; remembered when a receipt is posted |

A balance is changed only with documents, under one lock. `stock` and `reserved` in the JSON of nom_items are not read any more.

### BAF (30.12.2026)
| Table | Contents |
|---|---|
| baf_imports | journal of imports: unique key of the wizard, files, result, undoneAt |
| baf_import_rows | every record an import created or changed (`before`, `after`) — what cancelling works from |
| baf_links | (kind, code of BAF) → record here; `data` is what BAF gave last time |
| baf_orders | old orders, unique (number, day); `orderId` — the usual order made from it |
| baf_refunds | money paid in BAF and given back here |

Added columns: `orders.baf`, `orders.bafPaid` (0), `receipts.baf`.

## Enums
States of an order are strings, see `src/services/order_states.py`. No enum types in the database.

## Endpoints
Auth column: No = public, Optional = token used if present, Yes = Bearer JWT required. Roles from `require_role(...)`.

### Staff (29.12.2026, camelCase)
| Method | Path | Who | Notes |
|---|---|---|---|
| POST | /auth/link/check, /auth/link/accept | anyone with the link | 410 when it is used, expired, replaced or the sign-in is off |
| GET | /employees | staff | {employees, branches, schedules, shifts} of the branch in `X-Branch-Id`; `access` only for the admin |
| GET · PUT | /employees/{id}/skills | right `employees` | {key: main, backup, none} |
| DELETE | /employees/{id} | admin | takes the role away, the card stays; 409 when there is a history |
| PUT | /employees/{id\|new} | right `employees` | profile, `contactId` of an existing card; roles, `access.enabled` and contacts of a person who signs in — only the admin |
| POST | /employees/{id}/link, /reset | admin | {token, employee}; the panel builds `/set-password#token` |
| PUT · DELETE | /work-schedules/{id\|new} | right `employees` | 409 while somebody works by it |
| PUT | /shifts/{employeeId}/{day} | right `employees` | hours, null — day off, not sent — by the schedule |
| POST | /shifts/distribute | right `employees` | `apply` saves; up to 63 days |
| GET | /branches/mine, /references/branches | staff | |
| GET · PUT | /branches, /branches/{id\|new} | right `branches` | `equipment` is the number of machines; 409 when the workshop with machines is switched off |
| GET · PUT | /own-companies, /own-companies/{id\|new} | right `companies` | income is only `otherIncome` of this year until «Каса» and «Банк» |
| GET · PUT | /system/permissions | admin | {`section:role`: bool}, only the changes; {} — back to the defaults |
| PUT | /users/me | self | name, phone, e-mail, telegram |
| GET · POST · DELETE | /users/me/access, /password, /sessions/{id} | self | |

### Nomenclature, equipment, rates (30.12.2026, camelCase)
Reads need the right of the section; writes are the admin's. Costs, multipliers and amortisation are null without `fin:finance`.
| Method | Path | Notes |
|---|---|---|
| GET · POST · PATCH | /nomenclature/tree, /nodes, /nodes/{id} | a group lives only in a folder |
| GET · PUT | /nomenclature/groups/{id} | `priceFrom` in the future keeps today's prices until that day |
| GET · POST · PUT | /nomenclature/items, /items/{id}, /items/{id}/duplicate, /items/bulk-assign | filters and `next_cursor`; the balance is set only on creation |
| GET | /nomenclature/items/{id}/rolls, /movements, /nomenclature/mode-usage | rolls and movements come from «Склад»; POST …/rolls/{roll}/close writes off the rest |
| GET | /nomenclature/sources | right `products`; the body `sources` of calculator-service |
| GET · POST · PUT | /equipment, /equipment/items…, /folders…, /usage | of the branches the employee sees |
| GET · POST | /equipment/items/{id}/events | breakdown and repair: everyone with the right `equipment` |
| POST | /equipment/files | 200 MB for the admin, 10 MB for others |
| GET | /files/{id} | no sign-in: the random id is the key; not a picture or PDF — a download |
| GET · PUT | /exchange-rates, /exchange-rates/preview, /settings/fx | `nbu` is null until the National Bank has answered |
| GET · PUT | /dictionaries, /suppliers | 409 when a used supplier is removed |

### Modules and settings (30.12.2026, camelCase, admin only except where said)
| Method | Path | Notes |
|---|---|---|
| POST | /help/ask | staff: `{question, page}` → `{kind: answer/none/data, steps, lines, sources}`; 409 without the AI key, 502 when the model fails |
| GET/POST/PUT/DELETE | /help/processes[/{id}] | staff read published, only the admin writes and sees drafts |
| GET/DELETE | /help/questions[/{id}] | admin: questions without an answer |
| GET | /modules/active | no sign-in: ids of what is on and connected, `ai.invoices`, `ai.help` |
| GET · PUT | /modules, /modules/{id} | list with states; `{enabled}`; 409 when it is not connected |
| GET · POST | /modules/{id}/impact, /check | what goes away; asks the service and keeps the answer (`checkedAt`, `error`) |
| GET · PUT · DELETE | /modules/keys, /modules/{id}/key | sms, google, ai, edo (`companyId`); answers hold only the last 4 characters |
| GET · PUT | /modules/ai/settings | provider, functions, automatic answers |
| POST · PUT · DELETE | /modules/programs/check, /programs, /programs/{id} | programs for files; the program answers `GET {address}/manifest` = {name, version, place, params} with `Authorization: Bearer key` |
| GET · PUT | /print-settings?branchId= | printers and forms of a branch; read — staff |
| GET · PUT | /message-settings | |
| GET · PUT | /discount-settings | read — staff |

### /api/v1/auth
| Method | Path | Handler | Auth | Roles |
|---|---|---|---|---|
| POST | /api/v1/auth/register | register | No | — |
| POST | /api/v1/auth/login | login | No | — |
| POST | /api/v1/auth/refresh | refresh | No | — |
| POST | /api/v1/auth/logout | logout | No | — |
| POST | /api/v1/auth/sms/send-code | sms_send_code | No | — |
| POST | /api/v1/auth/sms/verify | sms_verify | No | — |
| GET | /api/v1/auth/google | google_auth_init | No | — |
| GET | /api/v1/auth/google/callback | google_auth_callback · query: code, state | No | — |

### Clients (30.12.2026, camelCase, right `clients`)
| Method | Path | Notes |
|---|---|---|
| GET | /contacts, /companies, /clients/count | `tab`, `q`, `balance`, `companies`, `cursor`, `limit` → `{total, items, nextCursor}`; the newest first |
| GET | /clients/search | 6 contacts and 6 companies for a picker |
| POST | /clients | `{contact?, company?, linkContactId?, linkCompanyId?, role?, supplier?, client?}`; a company needs a contact, a supplier does not |
| PUT | /contacts/{id}/roles, /companies/{id}/roles | `{client?, supplier?}`; 409 while the role has data |
| GET | /clients/suppliers, /clients/{kind}/{id}/supplies | suppliers with the number of items and the last receipt; receipts of one |
| GET · PUT | /contacts/{id}, /companies/{id} | PUT writes only what is sent; a merged id answers GET with the kept record, PUT with 409 |
| GET | /contacts/duplicates, /companies/duplicates | `exact` — the same phone, e-mail, Telegram or code: saving gives 409 without `ignoreDuplicates` |
| POST | /contacts/merge, /companies/merge | `{keepId, mergeId, fields}`; `fields` — values taken from the merged record |
| PUT | /members | link, role, `isMain` (company of a contact), `isMainContact` (contact of a company), `until` — the end |
| GET | /clients/{kind}/{id}/history, /orders | history and orders, with those of the merged records |
| GET · PUT | /users/me/client-tabs | saved filters of a person |

### /api/v1/products and the constructor (30.12.2026, camelCase; the old goods routes and their CSV import are gone)
| Method | Path | Notes |
|---|---|---|
| GET | /product-templates | admin; templates without groups and default options |
| GET | /catalog/categories, /products/sources | rights `products` or `orders`; without `fin:prices` the prices are 0 |
| GET | /products | q, template, category, status, calculator, from, to, sort, cursor, limit; not an admin sees only the enabled ones; `calculator=on` adds `fromPrice` |
| GET | /products/facets | admin |
| POST | /products/files | admin; JPG, PNG, WebP up to 5 MB |
| POST · PUT | /products, /products/{id} | admin; → `{product, validation}`; a new one is a draft; 409 the same name in the category; with errors the changes are saved, the product is not switched on |
| GET | /products/{id}, /{id}/history | history: admin |
| POST · PUT | /products/{id}/duplicate, /{id}/status | admin; 422 with `errors` when it cannot be switched on |
| POST | /products/{id or new}/calculate, /validate, /calculation/preview | an unsaved product comes in the body (admin); 503 when calculator-service is away |

### Orders (30.12.2026, snake_case, right `orders`)
| Method | Path | Notes |
|---|---|---|
| GET | /orders, /orders/count, /orders/facets, /orders/transitions, /orders/ready-for-pickup, /orders/participants/search | journal with a cursor; filters of the panel; a worker gets no prices |
| POST | /orders | every line is counted by calculator-service (without it — 503) |
| GET · PUT | /orders/{id or number} | document; requisites |
| PUT | /orders/{ref}/status, POST /orders/bulk-status | allowed moves only; the work starts after the payment |
| PUT · PATCH | /orders/{ref}/items, /orders/{ref}/items/{id} | items before the work starts; marks of layout and readiness |
| POST | /orders/{ref}/accept, /repeat, /reprint, /comments, /orders/comments (many) | |
| GET | /orders/{ref}/history, /related, /documents, /message, /confirmation | POST /confirmation and /notify answer 409: the channels come with «Чати» |
| POST | /orders/files | layouts and files of comments, up to 200 MB |
| GET · POST | /orders/{ref}/money, /payments, /payments/check, /returnable; /payments/{id}/cancel | by hand; `receipt: true` also issues a receipt |
| POST | /orders/{ref}/return | chosen items or all; several receipts when it was paid in several ways |
| GET | /fiscal/receipts, /fiscal/receipts/errors/count, /fiscal/receipts/{id}, /fiscal/orders, /fiscal/lookup | right `cash`, admin and manager |
| POST | /fiscal/receipts, /fiscal/receipts/outside, /fiscal/receipts/{id}/retry, /{id}/send | a receipt that the register refuses stays with state `error` |
| GET · POST | /fiscal/shifts, /fiscal/shifts/closed, /fiscal/shifts/{company}/{branch}/cash, /close | |
| GET | /pos/orders, /pos/orders/{ref} | «Каса» → «Оплата» |
| GET | /bank/operations, /bank/operations/new/count, /bank/operations/{id}, /bank/targets, /bank/accounts | right `bank`, admin and manager; the sums of the accounts only for the admin |
| POST | /bank/operations, /bank/sync, /bank/operations/{id}/allocate, /unallocate, /refund | a refund is only prepared, a person signs it in the bank |
| POST | /orders/{ref}/pay-link | {method} → url for the client, lives 3 days; the same one is given again |
| POST | /payments/notify/liqpay, /payments/notify/monopay | without sign-in |
| GET · PUT | /payment-settings; /payment-settings/{company}/{service}[/check]?branchId=; POST …/{bank}/accounts — what the token opens; `accounts` of the connection body chooses them (`money_connections.info.accounts`, each with its own till/part) | admin; a key is checked with the service before it is saved and never comes back |
| GET | /print-forms/receipts/{id} | 58 mm copy |
| GET · POST | /print-forms/documents, /print-forms/issued | |
| GET | /dashboard/attention, /references/organizations, /references/delivery-types, /references/payment-types | |
| GET · PUT | /users/me/order-tabs, /users/me/table-settings/orders | |

### ТТН of Nova Poshta (30.12.2026, camelCase)
| Method | Path | Who | Notes |
|---|---|---|---|
| GET · POST · PUT · DELETE | /orders/{ref}/shipment | right `orders`, office | the window «ТТН»: draft from the order, why it is blocked; changes only before the dispatch |
| PUT | /orders/{ref}/shipment/number | the same | a ТТН made outside; it is not followed |
| POST | /shipments/quote | the same | cost and day of arrival |
| GET | /shipments/marking?orders=&copies= | the same | one PDF 100 × 100 for several orders |
| GET · PUT | /delivery-settings; PUT · DELETE /delivery-settings/{company}; POST …/check | admin | the key never comes back |
| GET | /references/np-cities?q=\|text=, np-warehouses?city=&kind=&q=, np-streets?city=&q= | staff | the server searches, answers are kept for 6 hours |

### Analytics (30.12.2026; right `fin:finance`, `from`, `to`, `compare_from`, `compare_to`, branch filter)
| Method | Path | Note |
|---|---|---|
| GET | /analytics/finance, /finance/monthly | revenue = received minus returned by the day of the money; an order counts on the day of its first payment |
| GET | /analytics/revenue/daily | points by hour, day or month, each with its plan |
| GET · PUT | /analytics/plan | month, amount, spread even/workdays, history; own plan for each branch and for all together |
| GET | /analytics/categories/top, /categories/{id}/products/top | money of an order split between lines by price |
| GET | /analytics/channels, /channels/weekly | offline, new clients, conversion of enquiries |
| GET · PUT · DELETE | /users/me/dashboard | layout; no right to finance needed |

### Fund distribution (02.01.2027, camelCase, admin only)
| Method | Path | Notes |
|---|---|---|
| GET · PUT | /finance/setup | partners with shares (100 % together) and accounts, payees, step, chat |
| GET | /finance/chats | Telegram groups the bot has seen; a group appears after the bot is added or a message it can read |
| GET | /finance/obligations | with the last payment of each |
| PUT · DELETE | /finance/obligations/{id} | id is made by the client |
| GET | /finance/distributions, /latest, /{id} | the journal is paged by cursor |
| PUT · DELETE | /finance/distributions/{id} | {version, input}; 409 another version, 422 deficit or a failed check |
| POST | /finance/distributions/{id}/send | {text} to the chosen group; 502 if nobody knows whether it has gone |

### Stock (30.12.2026, camelCase, right `stock`; `branchId` as in GET /branches)
| Method | Path | Who | Notes |
|---|---|---|---|
| GET | /stock/balances, /groups, /documents, /documents/{id} | staff | cost only with the right to see finance |
| POST · DELETE | /stock/documents/{id}/cancel; DELETE /stock/documents/{id} | admin for receipts and counts | a canceled document returns everything; DELETE only for a draft |
| GET · POST · PUT | /stock/receipts[/{id}], /receipts/duplicate | staff; posting — admin | a draft may be unfinished |
| POST | /stock/receipts/scan, /receipts/{id}/merge | staff | files up to 20 MB, up to 10; only a draft is made |
| POST | /stock/writeoffs | staff | never more than there is |
| GET · POST · PUT | /stock/counts…, /counts/open, /counts/{id}/lines/{line}, /post, /cancel | staff; posting — admin | the difference is added to the balance; what was not counted stays |
| GET · POST · PUT | /stock/transfers…, /accept, /cancel | staff | between two branches |
| GET | /stock/orders/{ref}/materials | staff | what an order on the press may have used; goes back as `writeOff` of its cancelling |

### Contracts and the offer (30.12.2026, camelCase, right `clients` and prices; texts and settings — admin)
| Method | Path | Notes |
|---|---|---|
| GET · POST · PATCH · DELETE | /contracts[/{id}], /contracts/{count,managers,buyers} | one contract per buyer that has not ended; only a draft changes |
| POST | /contracts/{id}/{send,recall,sign,end,files}, /addenda | send: email (PDF from the mailbox of «Чати») or paper; `edo` → 409 |
| GET · POST | /contracts/{id}/{text,text/preview,history}, /contract-files | — |
| GET · PUT · POST | /contract-settings, /contract-templates…, /offer, /offer/{versions,draft,publish} | words of services are refused |
| GET | /contacts/{id}/offer-acceptances, /print-forms/reconciliation | — |

### Product Designer and «Лекала» (30.12.2026, camelCase; right `products` or `orders`, settings and templates are changed by the admin)
| Method | Path | Notes |
|---|---|---|
| GET · PUT | /designs/settings | fonts, colours, limits; the halftone and the effects come from the programs of «Модулі» |
| POST | /designs/fonts | TTF, OTF, WOFF, WOFF2 up to 20 MB; the name, weight and letters are read from the file |
| GET · POST | /designs/files | own recent files; `url` is a preview up to 1600 px |
| GET | /designs/files/{id}/original | the file of the client, only for the staff |
| POST | /designs/files/{id}/{preflight,remove-background}, /modules/{id}/run | a connected program works on the original |
| GET · PUT | /designs/{id} | the id is given by the editor; a design of an order does not change (409) |
| GET · POST · PUT · DELETE | /garment-templates[/{id}], /import (all or nothing), /photos | — |
| GET | /preflight, /preflight/{count,profiles,{O-0001-1}} | journals: right `preflight`; a report: right `orders` |
| PUT · POST | /preflight/profiles/base (admin), /preflight/{ref}/{check,approve,file} | prepress and admin, until the order is being printed |
| GET | /imposition, /imposition/{ref}, /{ref}/setup | journal and setup: right `imposition` |
| POST · PUT | /imposition/{ref}/{preview,run}, /imposition/{ref}/params | prepress and admin |

### Super-orders (30.12.2026, camelCase, right `super_orders` and prices)
| Method | Path | Notes |
|---|---|---|
| GET · POST · PATCH · DELETE | /super-orders[/{number}], /{count,facets,payers,candidates}, /{number}/{orders,history} | composition changes only before the invoice |
| POST · PUT · DELETE | /super-orders/{number}/invoice, /invoice/send | a failed letter leaves the invoice, the reason is in `problem` |
| POST | /super-orders/{number}/payments, /payments/{id}/cancel | parts close the oldest orders first |

### Schedule of the workshop (30.12.2026, camelCase)
| Method | Path | Who | Notes |
|---|---|---|---|
| GET | /production/plan | right `schedule` | from, to; plans by branches, queue, what cannot be planned |
| POST | /production/ready | staff | items with `work`, optional order and branches → readyAt, workEnd, standardAt, blocked |
| PUT | /production/tasks/{id} | staff | employeeId, start; {} — back to the automatic plan; 409 when it has begun |
| GET · PUT | /production/settings | who may see the schedule · admin | rules and working day of a branch |
| GET · PUT | /work-ops | right `employees` | norms, people and `machineId`; the list comes from nomenclature and equipment |

### /api/v1/users
| Method | Path | Handler | Auth | Roles |
|---|---|---|---|---|
| GET | /api/v1/users/me | get_me | Yes | any |
| GET | /api/v1/users/ | list_users · query: skip, limit | Yes | manager, admin |
| GET | /api/v1/users/{user_id} | get_user | Yes | any |
| PUT | /api/v1/users/{user_id} | update_user_route | Yes | any |

### Import from BAF and search (30.12.2026, camelCase)
| Method | Path | Who | Notes |
|---|---|---|---|
| POST | /baf/preview, /baf/import | admin, right `orders` | the lists of the wizard; preview writes nothing; the same key is written once |
| POST | /baf/jobs `{write, body}` | admin | the same in the background, 202; 409 while another one runs |
| GET, DELETE | /baf/jobs/current, /baf/jobs/{id} | admin, own job | state, rows done and total, result; DELETE dismisses an ended one |
| GET | /baf/index, /baf/imports | admin | codes, phones and groups for the check; past imports |
| POST | /baf/imports/{id}/undo | admin | only the last one and only while its records are untouched (409) |
| GET | /baf/orders?open=1, /baf/orders/{id} | admin, manager with prices | old orders |
| GET | /search?q&limit | staff, by rights and branches | from 4 characters |

`POST /orders` takes `baf_order_id`: a second order from the same old one is 409.

## Business logic summary
- **BAF (`services/{baf_import,baf_undo,baf}.py`):** what a person changed here is not overwritten by a later import. Money paid in BAF (`orders.bafPaid`) counts as received, but is not a payment or a receipt and is not in the cash desk, the bank or the income; its refunds lower the income of the year. No relationship() between the models: flush before a row that needs a foreign key.
- **Sign-in (`services/access.py`):** every login ends in `sign_in`: a row in user_sessions, its id is `sid` of the tokens. `get_current_user` checks the session and `isActive` on each request, so access closes at once (design-service reads only the token: up to 30 min). 5 wrong passwords → 15 min (Redis `login_fail:<email>`).
- **Link:** JWT type `link` with a nonce stored in employees; one use, 7 days.
- **First admin (`seeds.py`):** while no admin has a password, the start prints a one-time link (ADMIN_EMAIL, ADMIN_URL); later `python -m src.admin_link EMAIL`. The old password of admin@xprnt.com is removed by the migration.
- **Branches (`services/staff.py`):** `scope_of` — «Філії, які видно» (`branches_all`): admin and manager see all by default, others their own.
- **Several rights:** `users.roleId` is the highest one, `users.extraRoles` — the rest; anything is allowed when one of them allows it (`services/access.py::roles_of`).
- **Rights (`services/rights.py`):** `require_right("section")` on every endpoint of a new section; defaults in src/rights_default.json. 
- **Prices (`services/pricing.py`):** material `ceil(cost × mult / round) × round`, option `ceil((cost × mult + amortisation) / round) × round`. Counted on the server on every change of a cost, tiers or rates (`reprice`), today's and planned rows.
- **Products (`services/constructor.py`):** they know machine options by names: a renamed option is renamed in them, a removed one leaves them, author «Система».
- **Order line:** `calculate_line(db, product_id, values)` → price, qty, materials, consumption, work, `calc`; `orders.sell` calls it and the order keeps all of it as a snapshot; the price and the quantity of the form are not used. A line is calculated again only when its parameters or its price differ from the saved ones; «Повторити» copies the prices. 404, 409 switched off, 422 no price, 503.
- **References (`services/nomenclature.py`):** finishing keeps ids of machines, options and films; a removed option or a wrong id is dropped on save.
- **Rates (`services/office.py`):** `follow_nbu` asks the National Bank every hour; in the mode «daily» the rate is the bank's plus the reserve.
- **Help (`services/help.py`, `help_bot.py`):** Claude Haiku answers from src/help_topics.json (copy of admin-v2 help, kept equal by serverHelp.test.ts) and the published processes; processes and open questions are rows `help.processes` / `help.questions` of panel_settings, no tables of their own.
- **Modules (`services/modules.py`):** descriptions are in src/panel_default.json (compared with admin-v2 by bridge.test.ts). A section asks `is_on` and takes a key with `secret_of`; a new service adds its description, a branch in `_has_connection` and `_ask`, its request in `services/connections.py`, and its id in SERVER_MODULES of admin-v2 mocks/bridge.ts. «Не відповідає» does not switch a module off.
- **Chats (`routes/chats.py`, `services/{chats,channels,telegram,mail,chat_worker,rooms,bell,chat_settings}.py`, `models/chat.py`):** one conversation per client over all channels. Telegram (bot, also a bot connected to a business number) and one mailbox (IMAP + SMTP over TLS) are read by `chat_worker`; the place in the queue is in panel_settings `channel:<name>`. Letters that came before the connection are not read. `channels.deliver` sends: `NotSent` — surely not gone, state `unknown` — nobody knows, never sent again. Internal rooms: «Загальний», «Цех», direct, and the comments of an order. `bell.ring` puts a notification without commit.
- **Messages about orders (`services/{order_messages,queue,outbox}.py`):** `queue.message` puts an automatic message into `outbox` in the same commit as its cause; `follow_outbox` holds it 30 s, waits for the allowed hours, sends. Nothing is queued while no channel is on; SMS only when chosen in «Повідомлення» and saved with the mark `sends`. Documents to print are offered from the same table. `order_sends` keeps what was sent for confirmation, to warn when the order has changed.
- **Contracts (`services/terms.py`):** only a signed contract in force gives its terms, else the offer: 100 % before the work. Deferral, invoice per period or sum: an order starts unpaid while the debt is within the limit (above it only the admin lets it go); parts: after the advance. Orders of a contract with an invoice per period or sum join the open super-order by themselves (`merged.collect`).
- **Super-orders:** an order inside takes no money of its own; the bank finds the document by РФ-, ЗВ- or the number of an order inside.
- **Keys (`services/vault.py`):** Fernet with MODULE_KEYS_SECRET, else JWT_SECRET; both are tried when a key is opened. If the secret is lost, the keys are entered again.
- **Sign-in by SMS and Google** works only through the modules (409 when off). SMS goes only to a phone of an existing user. `GET /auth/google?panel=true` — for employees: returns to ADMIN_URL/auth/google/callback, an unknown e-mail gets 403 and no account.
- **Shifts (`services/work_hours.py`):** port of admin-v2 `production/model/shifts.ts`, compared by tests/data/distribute_vectors.json.
- **Plan (`services/production.py`):** counted on request from orders in work; `follow_clock` saves the plan every minute. The state of an order is stronger than the clock: print that is not marked «Друк» is planned again, a marked one trims what is past.
- **Deadline:** `start_paid` (async) sets the exact ready time after the payment; a later day chosen by the manager stays; without norms or people the deadline does not change. Before the payment the text says «за оплати протягом години», for bank transfer and long orders — N working days.
| Area | Logic |
|---|---|
| Auth | Email + password (bcrypt), SMS OTP (TurboSMS, Redis TTL, cooldown, max attempts → 429), Google OAuth. Access JWT 30 min (type=access, sub, role), refresh JWT 30 days in HttpOnly cookie `refresh_token` |
| Orders | the state goes only by `order_states.NEXT`, an admin may set any; every change writes an event; «Оплачено» follows the sum of live payments; a paid order starts by itself when its layouts are checked |
| Receipts | no second receipt for the same money: the row is saved first, an unanswered request is only repeated with the same tag, a refused one may change its content; the drawer and the number of the shift are those of the register |
| ТТН | made with the key of one company for all orders; limits of a branch or a locker come from the directory; tracking moves «Готово» → «Відправлено» → «Успішно», a refusal is only a comment; after a timeout of «save» the person is told to look into the cabinet first |
| Order numbers | `order_counters`; O- for the panel, W- for the site |

## Config / Env vars
| Var | Default | Purpose |
|---|---|---|
| ENV | dev | dev → SQL echo, OTP dev_code in response |
| ORDER_DB_URL | postgresql+asyncpg://postgres:postgres@localhost:5432/order_db | DB URL |
| REDIS_URL | redis://localhost:6379 | Redis |
| LOGIN_MAX_ATTEMPTS / LOGIN_LOCK_MINUTES / ACCESS_LINK_DAYS | 5 / 15 / 7 | sign-in |
| ADMIN_EMAIL / ADMIN_URL | "" / http://localhost:3002 | first admin |
| CALCULATOR_SERVICE_URL | http://calculator-service:8002 | prices and the check of products |
| JWT_SECRET | change_me_in_production | the service does not start with it when ENV is not dev; HMAC key; must equal design-service JWT_SECRET |
| JWT_ALGORITHM | HS256 | |
| JWT_ACCESS_TOKEN_EXPIRE_MINUTES | 30 | |
| JWT_REFRESH_TOKEN_EXPIRE_DAYS | 30 | |
| MODULE_KEYS_SECRET | "" | encrypts the keys of «Модулі»; empty — JWT_SECRET does |
| GOOGLE_REDIRECT_URI | http://localhost:8000/api/v1/auth/google/callback | return address of the site; the panel uses ADMIN_URL. TURBOSMS_*, GOOGLE_CLIENT_* are not read any more |
| OTP_CODE_LENGTH / OTP_EXPIRE_MINUTES / OTP_MAX_ATTEMPTS / OTP_RESEND_COOLDOWN_SECONDS | 6 / 5 / 3 / 60 | OTP |
| DESIGN_SERVICE_URL | http://design-service:8000 | not read any more |
| FILES_DIR | files | Uploaded files; needs a volume in Docker |
| PUBLIC_API_URL | empty | https address of this service for the notifications of LiqPay and monopay; empty: only the worker asks them |
| EUR_UAH_RATE | 43.50 | Rate until the National Bank answers |
| USD_UAH_RATE | 41.50 | The same for the dollar |

## External services
| Service | Used for | Files | Status |
|---|---|---|---|
| TurboSMS (api.turbosms.ua) | SMS OTP, check of the key | src/services/sms.py | with a key in «Модулі»; always answers 200, the result is `response_code` |
| Google OAuth | Social login, check of the key | src/services/google_auth.py, src/routes/auth.py | with a key in «Модулі» |
| vchasno.ua, api.anthropic.com | the check of the key; Claude also reads invoices for «Склад» | src/services/connections.py, invoice_reader.py | with a key in «Модулі»; never run with a real key |
| api.novaposhta.ua, my.novaposhta.ua | ТТН, directories, tracking, marking | src/services/novaposhta.py | with a key in «Модулі»; never run with a real key |
| bank.gov.ua | Rates of EUR and USD, hourly | src/services/office.py | Active; failure non-fatal |
| Redis | OTP, OAuth state | src/services/otp.py | Active |

## Migrations (alembic/versions)
| Revision | Down | Description |
|---|---|---|
| c684d3bf05cb | — | Initial schema, all tables |
| 8cc7dccf0ddd | c684d3bf05cb | VARCHAR → DateTime(tz); deferred FKs for circular refs; payments.orderId |
| f12346e4fe8d | 8cc7dccf0ddd | users.phoneVerified, googleId (unique), authProvider |
| a88b21717708 | f12346e4fe8d | cart_item_products.shortName |
| 2a85eeaaf683 | a88b21717708 | products.article (sequence product_article_seq from 1000), products.sku; order_numbers.source |
| e1361449d10b | 2a85eeaaf683 | Drop prices.priceMultiplierId |
| b7d21f0c5a10 | e1361449d10b | branches, employees, work_schedules, shifts, user_sessions; users.isActive, lastLoginAt, passwordChangedAt, companyId and email nullable |
| c41e9a7b2d63 | b7d21f0c5a10 | own_companies, role_rights |
| d52b8c3e7f14 | c41e9a7b2d63 | nomenclature, equipment, files, rates, dictionaries |
| d5a83c1e4f07 | d52b8c3e7f14 | contacts, contact_points, client_companies, company_members, client_events, client_tabs |
| e63f0b9a2c18 | d5a83c1e4f07 | modules, module_keys, file_programs, panel_settings |
| f27c4a9d6b10 | e63f0b9a2c18 | 27 old tables and 7 enum types are dropped (it stops if they hold orders, payments, products or companies); orders, order_items and their tables. No way back except a backup |
| e7f0a2c95b18 | f27c4a9d6b10 | constructor_products, constructor_events |
| a9d3e5f71c26 | e7f0a2c95b18 | work_norms, plan_settings, work_pins, work_tasks; only new tables, checked on a filled database |
| a3d81f6c2e47 | a9d3e5f71c26 | cash_shifts, money_connections, receipts, payment_refunds; only new tables, checked on a filled base |
| b5f1d27a94c3 | a7d4c9e15b32 | bank_operations: currency (UAH), foreignAmount; checked on PostgreSQL up, down, up |
| b7c2e9f04d15 | a3d81f6c2e47 | bank_operations, bank_allocations, two empty columns of order_payments; checked on a filled base |
| c4d8a1b36e27 | b7c2e9f04d15 | payment_links, gateway_refunds; only new tables, checked on a filled base |
| b4e8d2a61f35 | c4d8a1b36e27 | shipments; only a new table, checked on a filled base from b812cee |
| f1b6d3a80c94 | e6fa1c4d8b59 | the stock_* tables; balances entered in nomenclature move to the first branch, metres are split into rolls; checked on a filled base both ways |
| a4c7e2b95d38 | f1b6d3a80c94 | revenue_plans, dashboard_views; only two new tables |
| a7e4c2f19d63 | a4c7e2b95d38 | contracts, addenda, templates, offer versions, super_orders and their tables; empty columns of orders, order_payments, bank_allocations, issued_forms; checked on bases filled at b812cee; going back stops while there are contracts or super-orders |
| 616405452556 | a7e4c2f19d63 | design_files, designs, garment_templates; only new tables |
| a6122537576c | 616405452556 | order_item_checks, order_item_layouts; only new tables; checked on a filled base of 7409ed7 |
| c3f8a5d16e42 | a6122537576c | baf_* tables; empty columns of orders and receipts; checked on a filled base |
| d4b9e2a7c513 | c3f8a5d16e42 | nom_items.description (head) |
| b2f6c81d4a97 | b5f1d27a94c3 | fund_distributions, fund_obligations; new tables only |

## Requirements (pinned)
fastapi 0.115.6 · uvicorn[standard] 0.32.1 · pydantic 2.10.3 · pydantic-settings 2.7.0 · email-validator ≥2.1 · sqlalchemy 2.0.36 · asyncpg 0.30.0 · alembic 1.14.0 · redis 5.2.1 · python-jose[cryptography] 3.3.0 · passlib[bcrypt] 1.7.4 · bcrypt 4.0.1 · python-multipart ≥0.0.9 · httpx 0.28.1 · anthropic 2.25.0 · pypdf 7.4.2 · fpdf2 2.9.0 · authlib 1.3.1 (unused) · itsdangerous 2.2.0 · pytest 8.3.4 · pytest-asyncio 0.24.0

## Known issues and TODOs
| Location | Note |
|---|---|
| src/routes/auth.py | POST /register does not check that phone1 is free; only employees and profiles do |
| src/models/user.py | novaPostUserId UUID without FK or code |
| requirements.txt | authlib listed but unused |

## What is NOT implemented
| Feature | Status |
|---|---|
| BAF: import in the background, a new group of nomenclature from the import, OData | not made; column names of the real BAF are not checked |
| Sending through Вчасно.ЕДО, contracts and invoices too | refused with a reason |
| Nova Poshta: changes after the dispatch, contract payment, cash on delivery | not made; cash on delivery is refused by the owner |
| Email notifications | only «Чати» and messages about orders, from the mailbox of «Модулі» |
| Sending of messages, use of the discount limit | the settings are stored; orders use them in their step |
| Modules: WhatsApp, Viber, Instagram | not supported yet; AI in the chats answers nothing |
| Search in ЄДР | no source of data yet |
| Marks of start and end of an operation in the workshop | taken from the state of the order |
| Stock: barcodes, reasons in «Довідники», the company that owns the stock | not decided |
| Deleting positions, groups and folders of nomenclature | not in the panel either |
