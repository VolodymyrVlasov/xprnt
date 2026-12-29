# PROJECT MAP — order-service
_Last updated: 2026-12-30 (products of the constructor and calculations, nomenclature, equipment, rates, dictionaries)_

## Service overview
| Item | Value |
|---|---|
| Location | services/order-service/ |
| Runtime | Python 3.12 (CI) / FastAPI 0.115.6 / SQLAlchemy 2.0.36 async + asyncpg |
| Database | PostgreSQL 16 — `order_db` (container postgres-order); 48 ORM tables + `alembic_version` |
| Cache | Redis 7 — OTP codes, Google OAuth state |
| API prefix | /api/v1 |
| Dev port | 8000 (host) → 8000 (container) |
| Health | GET /health → {"status": "ok", "service": "order-service"} |
| Docs | /docs, /redoc |
| Status | Working: auth, users, companies, catalog (categories, products, prices, CSV/XLSX import), cart, orders with role state machine, payments, deliveries, super-orders, comments, order paths |

## File index
| File | Responsibility |
|---|---|
| src/config.py | Pydantic settings (env vars below); env_file `.env.dev` |
| src/main.py | App factory, lifespan (Redis, OTP/SMS/Google services, seeding), CORS, 21 routers under /api/v1 |
| src/database.py | Async engine, session factory, DeclarativeBase |
| src/dependencies.py | get_db, get_current_user, get_current_user_optional, require_role(*roles), app-state accessors |
| src/seeds.py | Startup seed: roles, teams, company types, measurement units, delivery types, the first branch, employee cards, link of the first admin |
| src/admin_link.py | A link for an admin who lost the password |
| src/models/staff.py, src/schemas/staff.py | Branches, employees, schedules, shifts, sessions |
| src/services/access.py | Sessions, lock, password link |
| src/services/staff.py | Rules of employees and branches |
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
| src/models/user.py | Contracts, Users |
| src/models/company.py | Companies — only for the old orders, no routes |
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
| src/models/product.py | Categories, PriceMultipliers, Prices, Products, Gallery + sequence `product_article_seq` |
| src/models/cart.py | Cart, CartItems, CartItemProducts + CartStatus, CartItemType |
| src/models/order.py | OrderNumbers, Comments, SuperOrders, OrderPaths, Orders + OrderSource, OrderStatus, SuperOrderStatus, CommentEntityType |
| src/models/payment.py | Payments + PaymentStatus |
| src/models/delivery.py | Deliveries |
| src/models/reference.py | Roles, Teams, CompanyTypes, MeasurementUnits, DeliveryTypes, Addresses, Images, DocumentTemplates, Sellers, Sizes, BankRequisites, PaymentTypes |
| src/repository/*.py | BaseRepository[T] (get, get_all, count, create, update, delete) + one repository per aggregate (user, company, product, cart, order, price, payment, reference, comment, delivery, order_path, super_order) |
| src/routes/*.py | HTTP layer, one file per prefix (see Endpoints) |
| src/schemas/*.py | Pydantic request/response models (snake_case JSON); `import_products.py` — ImportProductRow, ImportRowResult, ImportReport |
| src/services/auth.py | bcrypt hashing, JWT access/refresh create + verify |
| src/services/user.py | create_user, update_user |
| src/services/cart.py | create_cart, add/update/remove item, lock_cart (recalculates totals) |
| src/services/order.py | create_order (from locked cart), change_status (role state machine `_STATUS_TRANSITIONS`) |
| src/services/product.py | create_product, update_product, deactivate_product (inStock=false) |
| src/services/import_service.py | ImportService — bulk upsert of products from CSV/XLSX rows |
| src/services/otp.py | OTP generate/store/verify in Redis (cooldown, attempts) |
| src/services/sms.py | TurboSMS send_otp (never raises) |
| src/services/google_auth.py | Google OAuth code exchange + userinfo (raw httpx) |
| src/utils/import_parser.py | parse_csv (`;` delimiter, UTF-8 with BOM) and parse_xlsx (openpyxl) → ImportProductRow |
| src/utils/pagination.py | PaginationParams / PaginatedResponse (not used by routes) |
| src/utils/phone.py | Phone normalisation for SMS login |
| tests/ | test_health.py (1), test_import_category_case.py (3) |
| FULL_SNAPSHOT.md, SUMMARY.md | Older generated snapshots (07.05.2026) — superseded by this map |

## Models
Column names are the real DB names (camelCase); API JSON uses snake_case attribute names. All UUID PKs default to uuid4.

### Cart
Table: `cart`
| Column | Type | Constraint |
|---|---|---|
| id | UUID | PK · NOT NULL · default=uuid.uuid4 |
| status | Enum(CartStatus, name="cart_status") | NOT NULL · default=CartStatus.active |
| totalPrice | Numeric(10, 2) | NOT NULL · default=0 |
| customerId | UUID | FK → users.id · NULL |
| currency | String(3) | NOT NULL · default="UAH" |
| createdAt | DateTime(tz) | NOT NULL · default=_utcnow (Python) |
| updatedAt | DateTime(tz) | NOT NULL · default/onupdate=_utcnow (Python) |

Relationships: `items` → CartItems

### CartItems
Table: `cart_items`
| Column | Type | Constraint |
|---|---|---|
| id | UUID | PK · NOT NULL · default=uuid.uuid4 |
| cartId | UUID | FK → cart.id · NOT NULL |
| categoryId | UUID | FK → categories.id · NOT NULL |
| cartItemType | Enum(CartItemType, name="cart_item_type") | NOT NULL |
| name | String | NOT NULL |
| shortName | String | NULL |
| amount | Numeric(10, 3) | NOT NULL |
| unitPrice | Numeric(10, 2) | NOT NULL |
| totalPrice | Numeric(10, 2) | NOT NULL |
| pricedAt | DateTime(tz) | NULL |
| designId | UUID | NULL |
| createdAt | DateTime(tz) | NOT NULL · default=_utcnow (Python) |
| updatedAt | DateTime(tz) | NOT NULL · default/onupdate=_utcnow (Python) |

Relationships: `cart` → Cart, `products` → CartItemProducts

### CartItemProducts
Table: `cart_item_products`
| Column | Type | Constraint |
|---|---|---|
| id | UUID | PK · NOT NULL · default=uuid.uuid4 |
| cartItemId | UUID | FK → cart_items.id · NOT NULL |
| productId | UUID | FK → products.id · NOT NULL |
| priceId | UUID | FK → prices.id · NULL |
| priceTierQty | Integer | NULL |
| pricedAt | DateTime(tz) | NULL |
| name | String | NOT NULL |
| shortName | Text | NULL |
| amount | Numeric(10, 3) | NOT NULL |
| price | Numeric(10, 2) | NOT NULL |
| priceTotal | Numeric(10, 2) | NOT NULL |
| createdAt | DateTime(tz) | NOT NULL · default=_utcnow (Python) |
| updatedAt | DateTime(tz) | NOT NULL · default/onupdate=_utcnow (Python) |

Relationships: `cart_item` → CartItems

### Companies
Table: `companies`
| Column | Type | Constraint |
|---|---|---|
| id | UUID | PK · NOT NULL · default=uuid.uuid4 |
| contactUserId | UUID | FK → users.id · NULL |
| edrpouCode | String | UNIQUE · NOT NULL |
| itnCode | String | UNIQUE · NULL |
| name | String | UNIQUE · NOT NULL |
| address1 | String | NULL |
| address2 | String | NULL |
| email | String | NULL |
| phone1 | String | NULL |
| phone2 | String | NULL |
| companyTypeId | UUID | FK → company_types.id · NULL |
| contractId | UUID | FK → contracts.id · NULL |
| headOfId | UUID | FK → users.id · NULL |
| createdAt | DateTime(tz) | NOT NULL · default=_utcnow (Python) |
| updatedAt | DateTime(tz) | NOT NULL · default/onupdate=_utcnow (Python) |

Relationships: `users` → Users

### Deliveries
Table: `deliveries`
| Column | Type | Constraint |
|---|---|---|
| id | UUID | PK · NOT NULL · default=uuid.uuid4 |
| deliveryUserId | UUID | FK → users.id · NOT NULL |
| deliveryTypeId | UUID | FK → delivery_types.id · NOT NULL |
| addressId | UUID | FK → addresses.id · NOT NULL |
| ttnNumber | String(32) | NULL |
| createdAt | DateTime(tz) | NOT NULL · default=_utcnow (Python) |
| updatedAt | DateTime(tz) | NOT NULL · default/onupdate=_utcnow (Python) |

### OrderNumbers
Table: `order_numbers`
| Column | Type | Constraint |
|---|---|---|
| id | BigInteger | PK · NOT NULL |
| createdAt | DateTime(tz) | NOT NULL · server_default=func.now() |
| createdBy | UUID | FK → users.id · NULL |
| source | Enum(OrderSource, name="order_source") | NOT NULL · server_default=OrderSource.office.value |

### Comments
Table: `comments`
| Column | Type | Constraint |
|---|---|---|
| id | UUID | PK · NOT NULL · default=uuid.uuid4 |
| entityType | Enum(CommentEntityType, name="comment_entity_type") | NOT NULL |
| entityId | UUID | NOT NULL |
| text | Text | NOT NULL |
| createdBy | UUID | FK → users.id · NOT NULL |
| createdAt | DateTime(tz) | NOT NULL · default=_utcnow (Python) |
| updatedAt | DateTime(tz) | NOT NULL · default/onupdate=_utcnow (Python) |

### SuperOrders
Table: `super_orders`
| Column | Type | Constraint |
|---|---|---|
| id | UUID | PK · NOT NULL · default=uuid.uuid4 |
| orderNumberId | BigInteger | FK → order_numbers.id · UNIQUE · NOT NULL |
| companyId | UUID | FK → companies.id · NOT NULL |
| contactUserId | UUID | FK → users.id · NULL |
| paymentTypeId | UUID | FK → payment_types.id · NOT NULL |
| currency | String(3) | NOT NULL · default="UAH" |
| billingPeriodStart | DateTime(tz) | NULL |
| billingPeriodEnd | DateTime(tz) | NULL |
| invoiceNumber | String | NULL |
| invoiceDate | DateTime(tz) | NULL |
| status | Enum(SuperOrderStatus, name="super_order_status") | NOT NULL · default=SuperOrderStatus.open |
| total | Numeric(12, 2) | NOT NULL · default=0 |
| createdAt | DateTime(tz) | NOT NULL · default=_utcnow (Python) |
| updatedAt | DateTime(tz) | NOT NULL · default/onupdate=_utcnow (Python) |

Relationships: `orders` → Orders

### OrderPaths
Table: `order_paths`
| Column | Type | Constraint |
|---|---|---|
| id | UUID | PK · NOT NULL · default=uuid.uuid4 |
| orderId | UUID | FK → orders.id · NOT NULL |
| path | String | NULL |
| docsPath | String | NULL |
| createdAt | DateTime(tz) | NOT NULL · default=_utcnow (Python) |
| updatedAt | DateTime(tz) | NOT NULL · default/onupdate=_utcnow (Python) |

### Orders
Table: `orders`
| Column | Type | Constraint |
|---|---|---|
| id | UUID | PK · NOT NULL · default=uuid.uuid4 |
| orderNumberId | BigInteger | FK → order_numbers.id · UNIQUE · NOT NULL |
| superOrderId | UUID | FK → super_orders.id · NULL |
| sellerId | UUID | FK → sellers.id · NOT NULL |
| customerId | UUID | FK → users.id · NOT NULL |
| paymentUserId | UUID | FK → users.id · NOT NULL |
| deliveryUserId | UUID | FK → users.id · NOT NULL |
| companyId | UUID | FK → companies.id · NOT NULL |
| managerId | UUID | FK → users.id · NULL |
| paymentId | UUID | FK → payments.id · NULL |
| deliveryId | UUID | FK → deliveries.id · NULL |
| totalPrice | Numeric(10, 2) | NOT NULL · default=0 |
| status | Enum(OrderStatus, name="order_status") | NOT NULL · default=OrderStatus.pending |
| orderPathId | UUID | FK → order_paths.id · NULL |
| cartId | UUID | FK → cart.id · UNIQUE · NOT NULL |
| finishAt | DateTime(tz) | NULL |
| doneAt | DateTime(tz) | NULL |
| createdAt | DateTime(tz) | NOT NULL · default=_utcnow (Python) |
| updatedAt | DateTime(tz) | NOT NULL · default/onupdate=_utcnow (Python) |

Relationships: `cart` → Cart

### Payments
Table: `payments`
| Column | Type | Constraint |
|---|---|---|
| id | UUID | PK · NOT NULL · default=uuid.uuid4 |
| paymentTypeId | UUID | FK → payment_types.id · NOT NULL |
| orderId | UUID | FK → orders.id · NULL |
| superOrderId | UUID | FK → super_orders.id · NULL |
| amount | Numeric(10, 2) | NOT NULL |
| currency | String(3) | NOT NULL · default="UAH" |
| fiscalReceiptNumber | String | NULL |
| status | Enum(PaymentStatus, name="payment_status") | NOT NULL · default=PaymentStatus.pending |
| createdAt | DateTime(tz) | NOT NULL · default=_utcnow (Python) |
| updatedAt | DateTime(tz) | NOT NULL · default/onupdate=_utcnow (Python) |

### Categories
Table: `categories`
| Column | Type | Constraint |
|---|---|---|
| id | UUID | PK · NOT NULL · default=uuid.uuid4 |
| name | String | NOT NULL |
| description | Text | NULL |
| imageId | UUID | FK → images.id · NULL |
| teamId | UUID | FK → teams.id · NULL |
| classifier | String | NULL |
| upsellsCategoryId | UUID | FK → categories.id · NULL |
| crossellsCategoryId | UUID | FK → categories.id · NULL |
| createdAt | DateTime(tz) | NOT NULL · default=_utcnow (Python) |
| updatedAt | DateTime(tz) | NOT NULL · default/onupdate=_utcnow (Python) |

Relationships: `products` → Products

### PriceMultipliers
Table: `price_multipliers`
| Column | Type | Constraint |
|---|---|---|
| id | UUID | PK · NOT NULL · default=uuid.uuid4 |
| values | JSON | NULL |
| createdAt | DateTime(tz) | NOT NULL · default=_utcnow (Python) |
| updatedAt | DateTime(tz) | NOT NULL · default/onupdate=_utcnow (Python) |

### Prices
Table: `prices`
| Column | Type | Constraint |
|---|---|---|
| id | UUID | PK · NOT NULL · default=uuid.uuid4 |
| productId | UUID | FK → products.id · NOT NULL |
| primeCostEUR | Numeric(10, 4) | NULL |
| fxRateUsed | Numeric(10, 6) | NULL |
| values | JSON | NULL |
| previousPriceId | UUID | FK → prices.id · NULL |
| nextPriceId | UUID | FK → prices.id · NULL |
| startAt | DateTime(tz) | NOT NULL · server_default=func.now() |
| finishAt | DateTime(tz) | NULL |
| createdAt | DateTime(tz) | NOT NULL · default=_utcnow (Python) |
| updatedAt | DateTime(tz) | NOT NULL · default/onupdate=_utcnow (Python) |

### Products
Table: `products`
| Column | Type | Constraint |
|---|---|---|
| id | UUID | PK · NOT NULL · default=uuid.uuid4 |
| name | String | NOT NULL |
| shortName | String | NULL |
| article | Integer | UNIQUE · NOT NULL · server_default=product_article_seq.next_value() |
| sku | String(64) | NULL |
| description | Text | NULL |
| categoryId | UUID | FK → categories.id · NOT NULL |
| imageId | UUID | FK → images.id · NULL |
| sizeId | UUID | FK → sizes.id · NULL |
| isDeliverable | Boolean | NOT NULL · default=True |
| inStock | Boolean | NOT NULL · default=True |
| packageSizeId | UUID | FK → sizes.id · NULL |
| measurementUnitId | UUID | FK → measurement_units.id · NOT NULL |
| activePriceId | UUID | FK → prices.id · NULL |
| createdAt | DateTime(tz) | NOT NULL · default=_utcnow (Python) |
| updatedAt | DateTime(tz) | NOT NULL · default/onupdate=_utcnow (Python) |

Relationships: `category` → Categories, `active_price` → Prices

### Gallery
Table: `gallery`
| Column | Type | Constraint |
|---|---|---|
| id | UUID | PK · NOT NULL · default=uuid.uuid4 |
| productId | UUID | FK → products.id · NOT NULL |
| categoryId | UUID | FK → categories.id · NULL |
| filePath | String | NOT NULL |
| createdAt | DateTime(tz) | NOT NULL · default=_utcnow (Python) |
| updatedAt | DateTime(tz) | NOT NULL · default/onupdate=_utcnow (Python) |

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

### CompanyTypes
Table: `company_types`
| Column | Type | Constraint |
|---|---|---|
| id | UUID | PK · NOT NULL · default=uuid.uuid4 |
| name | String | NOT NULL |
| shortName | String | NULL |
| createdAt | DateTime(tz) | NOT NULL · default=_utcnow (Python) |
| updatedAt | DateTime(tz) | NOT NULL · default/onupdate=_utcnow (Python) |

### MeasurementUnits
Table: `measurement_units`
| Column | Type | Constraint |
|---|---|---|
| id | UUID | PK · NOT NULL · default=uuid.uuid4 |
| measurementUnit | String | NOT NULL |
| classifier | String | NULL |
| createdAt | DateTime(tz) | NOT NULL · default=_utcnow (Python) |
| updatedAt | DateTime(tz) | NOT NULL · default/onupdate=_utcnow (Python) |

### DeliveryTypes
Table: `delivery_types`
| Column | Type | Constraint |
|---|---|---|
| id | UUID | PK · NOT NULL · default=uuid.uuid4 |
| name | String | NOT NULL |
| description | Text | NULL |
| data | JSON | NULL |
| createdAt | DateTime(tz) | NOT NULL · default=_utcnow (Python) |
| updatedAt | DateTime(tz) | NOT NULL · default/onupdate=_utcnow (Python) |

### Addresses
Table: `addresses`
| Column | Type | Constraint |
|---|---|---|
| id | UUID | PK · NOT NULL · default=uuid.uuid4 |
| country | String | NULL |
| district | String | NULL |
| city | String | NULL |
| street | String | NULL |
| building | String | NULL |
| apartment | String | NULL |
| warehouse | String | NULL |
| createdAt | DateTime(tz) | NOT NULL · default=_utcnow (Python) |
| updatedAt | DateTime(tz) | NOT NULL · default/onupdate=_utcnow (Python) |

### Images
Table: `images`
| Column | Type | Constraint |
|---|---|---|
| id | UUID | PK · NOT NULL · default=uuid.uuid4 |
| filePath | String | NOT NULL |
| description | Text | NULL |
| createdAt | DateTime(tz) | NOT NULL · default=_utcnow (Python) |
| updatedAt | DateTime(tz) | NOT NULL · default/onupdate=_utcnow (Python) |

### DocumentTemplates
Table: `document_templates`
| Column | Type | Constraint |
|---|---|---|
| id | UUID | PK · NOT NULL · default=uuid.uuid4 |
| document | Text | NOT NULL |
| createdAt | DateTime(tz) | NOT NULL · default=_utcnow (Python) |
| updatedAt | DateTime(tz) | NOT NULL · default/onupdate=_utcnow (Python) |

### Sellers
Table: `sellers`
| Column | Type | Constraint |
|---|---|---|
| id | UUID | PK · NOT NULL · default=uuid.uuid4 |
| companyTypeId | UUID | FK → company_types.id · NOT NULL |
| name | String | NOT NULL |
| shortName | String | NULL |
| createdAt | DateTime(tz) | NOT NULL · default=_utcnow (Python) |
| updatedAt | DateTime(tz) | NOT NULL · default/onupdate=_utcnow (Python) |

### Sizes
Table: `sizes`
| Column | Type | Constraint |
|---|---|---|
| id | UUID | PK · NOT NULL · default=uuid.uuid4 |
| unitId | UUID | FK → measurement_units.id · NOT NULL |
| width | Numeric(10, 3) | NULL |
| height | Numeric(10, 3) | NULL |
| diameter | Numeric(10, 3) | NULL |
| radius | Numeric(10, 3) | NULL |
| volume | Numeric(10, 3) | NULL |
| tShirtSize_EU | String | NULL |
| tShirtSize_age | String | NULL |
| rollWidth | Numeric(10, 3) | NULL |
| createdAt | DateTime(tz) | NOT NULL · default=_utcnow (Python) |
| updatedAt | DateTime(tz) | NOT NULL · default/onupdate=_utcnow (Python) |

### BankRequisites
Table: `bank_requisites`
| Column | Type | Constraint |
|---|---|---|
| id | UUID | PK · NOT NULL · default=uuid.uuid4 |
| name | String | NOT NULL |
| sellerId | UUID | FK → sellers.id · NOT NULL |
| isDefault | Boolean | NOT NULL · default=False |
| bankName | String | NULL |
| bankMFO | String | NULL |
| iban | String | NULL |
| swiftCode | String | NULL |
| currency | String(3) | NULL |
| bankAddressId | UUID | FK → addresses.id · NULL |
| accountName | String | NULL |
| edrpou | String | NULL |
| legalAddressId | UUID | FK → addresses.id · NULL |
| taxStatus | String | NULL |
| finishAt | DateTime(tz) | NULL |
| updateAuthorId | UUID | FK → users.id · NULL |
| createdAt | DateTime(tz) | NOT NULL · default=_utcnow (Python) |
| updatedAt | DateTime(tz) | NOT NULL · default/onupdate=_utcnow (Python) |

### PaymentTypes
Table: `payment_types`
| Column | Type | Constraint |
|---|---|---|
| id | UUID | PK · NOT NULL · default=uuid.uuid4 |
| name | String | NOT NULL |
| description | Text | NULL |
| data | JSON | NULL |
| bankRequisiteId | UUID | FK → bank_requisites.id · NULL |
| transactionFee | Numeric(5, 4) | NULL |
| createdAt | DateTime(tz) | NOT NULL · default=_utcnow (Python) |
| updatedAt | DateTime(tz) | NOT NULL · default/onupdate=_utcnow (Python) |

### Contracts
Table: `contracts`
| Column | Type | Constraint |
|---|---|---|
| id | UUID | PK · NOT NULL · default=uuid.uuid4 |
| documentTemplateId | UUID | FK → document_templates.id · NOT NULL |
| documentPath | String | NOT NULL |
| createdAt | DateTime(tz) | NOT NULL · default=_utcnow (Python) |
| updatedAt | DateTime(tz) | NOT NULL · default/onupdate=_utcnow (Python) |

### Users
Table: `users`
| Column | Type | Constraint |
|---|---|---|
| id | UUID | PK · NOT NULL · default=uuid.uuid4 |
| companyId | UUID | FK → companies.id · NOT NULL |
| name | String | NOT NULL |
| middlename | String | NULL |
| lastname | String | NULL |
| phone1 | String | NULL |
| phone2 | String | NULL |
| email | String | UNIQUE · NOT NULL |
| telegram | String | NULL |
| roleId | UUID | FK → roles.id · NOT NULL |
| teamId | UUID | FK → teams.id · NULL |
| novaPostUserId | UUID | NULL |
| commentId | UUID | FK → comments.id · NULL |
| contractId | UUID | FK → contracts.id · NULL |
| hashed_password | Text | NULL |
| phoneVerified | Boolean | NOT NULL · default=False · server_default="false" |
| googleId | String(128) | UNIQUE · NULL |
| authProvider | String(32) | NOT NULL · default="email" · server_default="email" |
| createdAt | DateTime(tz) | NOT NULL · default=_utcnow (Python) |
| updatedAt | DateTime(tz) | NOT NULL · default/onupdate=_utcnow (Python) |

Relationships: `role` → Roles, `company` → Companies


### Branches, WorkSchedules, Employees, Shifts, UserSessions (`src/models/staff.py`)
| Table | Columns |
|---|---|
| branches | id · name, city, address, sign, map, phone, messengerPhone, shelf (String) · pickup, workshop (Boolean) · hours (JSON: days, start, end, lunchStart, lunchMinutes) · transferHours · createdAt, updatedAt |
| work_schedules | id · name (UNIQUE) · rule (JSON: weekly / cycle) · createdAt, updatedAt |
| employees | id PK = FK → users.id · title · plan (main, reserve, none) · scheduleId FK NULL · otherJob JSON NULL · absences JSON · branchId FK · extraBranchIds JSON · linkNonce, linkUntil NULL · accessChangedAt, accessChangedBy NULL · createdAt, updatedAt |
| shifts | (employeeId, day) PK · start, end NULL (NULL — day off) · branchId FK NULL |
| own_companies | id · form · name · code UNIQUE NULL · vatCode, address, director · tax · vat, retail, isDefault · otherIncome JSON {year, amount} · accounts JSON [{id, iban, isMain}] · createdAt, updatedAt |
| role_rights | (role, key) PK · allowed; only what differs from src/rights_default.json |
| user_sessions | id · userId FK, index · device · createdAt · seenAt |

`users` also has isActive, lastLoginAt, passwordChangedAt; companyId and email may be NULL (an employee has no company).

### Clients (`src/models/client.py`)
| Table | Columns |
|---|---|
| contacts | id · name · nameKey, search (for comparison and search) · addresses JSON [{id, label, type, isDefault}] · managerId FK users NULL · duplicateOfId, mergedIntoId FK self NULL · createdAt, updatedAt |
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
| nom_items | integer id; groupId, supplierId, cost + currency, tiers NULL (NULL — the tiers of the group), finishing, roll, dryHours, sizes, rollWidths, thickness, attributes, cup, customerOwned |
| nom_prices | history: itemId, the day it works from, cost in ₴, 11 prices; a row in the future is a planned price |
| equipment, equipment_folders, equipment_events | machines of a branch with options JSON; folders; breakdowns, repairs, moves |
| stored_files | name, type, size of a file in FILES_DIR |
| exchange_rates, rate_rules | history of rates; mode (daily, manual), reserve, the last answer of the National Bank |
| dictionary_rows | suppliers and four lists of reasons |

### Products of the constructor (`src/models/constructor.py`)
- `constructor_products`: id UUID, name + nameKey (UNIQUE with categoryId), categoryId and templateKey (keys of product_templates.json), description, status draft/enabled/disabled, imageId → stored_files, icon, JSON params, calculation, tech, view, updatedBy, createdAt, updatedAt.
- `constructor_events`: id, productId, at, author, text, changes JSON `[{label, from, to}]`.

The old `categories`, `products`, `prices`, `price_multipliers` stay until carts and orders are rebuilt (step 4): both have foreign keys to them.

### Modules (`src/models/module.py`)
| Table | What |
|---|---|
| modules | what the admin has changed in a service: `enabled`, `settings` JSON (sms, google: `name`; ai: AiSettings), `checkedAt`, `error` |
| module_keys | PK (`moduleId`, `scope`); scope "" \| company id \| `company:branch`; `secret` encrypted, `keyEnd` |
| file_programs | built-in and connected programs: place, params, values, source, `answers`, `secret` |
| panel_settings | key → JSON: `messages`, `discounts`, `print:{branchId}` |

## Enums
| Enum | Values |
|---|---|
| OrderStatus | pending, paid, execution, printing, printed, postprint, done, waiting_delivery, shipped, successful, canceled, returned |
| OrderSource (order_numbers.source) | web, office (default office) |
| CartStatus | active, locked, ordered, abandoned |
| CartItemType | configured, simple |
| SuperOrderStatus | open, invoiced, paid, closed, cancelled |
| PaymentStatus | pending, paid, failed, refunded |
| CommentEntityType | order |

### Order status transitions (`src/services/order.py`)
| Role | Allowed |
|---|---|
| manager | pending→paid/canceled · paid→execution/canceled · execution→printing/canceled · printing→printed/canceled · printed→postprint/canceled · postprint→done/waiting_delivery/canceled · done→successful/waiting_delivery · waiting_delivery→shipped/canceled · shipped→successful/returned |
| prepress | execution→printing · printing→printed |
| postpress | printed→postprint · postprint→done/waiting_delivery |
| admin | any → any |

## Endpoints
Auth column: No = public, Optional = token used if present, Yes = Bearer JWT required. Roles from `require_role(...)`.

### Staff (29.12.2026, camelCase)
| Method | Path | Who | Notes |
|---|---|---|---|
| POST | /auth/link/check, /auth/link/accept | anyone with the link | 410 when it is used, expired, replaced or the sign-in is off |
| GET | /employees | staff | {employees, branches, schedules, shifts} of the branch in `X-Branch-Id`; `access` only for the admin |
| PUT | /employees/{id\|new} | right `employees` | profile; role, `access.enabled` and contacts of a person who signs in — only the admin |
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
| GET | /nomenclature/items/{id}/rolls, /movements, /nomenclature/mode-usage | empty until «Склад» and the constructor |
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

### /api/v1/cart
| Method | Path | Handler | Auth | Roles |
|---|---|---|---|---|
| POST | /api/v1/cart/ | create_cart_route | Optional | — |
| GET | /api/v1/cart/{cart_id} | get_cart_route | Optional | — |
| POST | /api/v1/cart/{cart_id}/items | add_item_route | Optional | — |
| PUT | /api/v1/cart/{cart_id}/items/{item_id} | update_item_route | Optional | — |
| DELETE | /api/v1/cart/{cart_id}/items/{item_id} | remove_item_route | Optional | — |
| POST | /api/v1/cart/{cart_id}/lock | lock_cart_route | Yes | any |
| POST | /api/v1/cart/{cart_id}/claim | claim_cart_route — Assign an anonymous cart to the authenticated user. | Yes | any |

### /api/v1/categories
| Method | Path | Handler | Auth | Roles |
|---|---|---|---|---|
| GET | /api/v1/categories/ | list_categories · query: skip, limit | No | — |
| POST | /api/v1/categories/ | create_category_route | Yes | manager, admin |
| GET | /api/v1/categories/{category_id} | get_category | No | — |
| PUT | /api/v1/categories/{category_id} | update_category_route | Yes | manager, admin |

### /api/v1/comments
| Method | Path | Handler | Auth | Roles |
|---|---|---|---|---|
| POST | /api/v1/comments/ | add_comment | Yes | any |
| GET | /api/v1/comments/ | list_comments · query: entity_type, entity_id | Yes | any |
| DELETE | /api/v1/comments/{id} | delete_comment | Yes | any |

### Clients (30.12.2026, camelCase, right `clients`)
| Method | Path | Notes |
|---|---|---|
| GET | /contacts, /companies, /clients/count | `tab`, `q`, `balance`, `companies`, `cursor`, `limit` → `{total, items, nextCursor}`; the newest first |
| GET | /clients/search | 6 contacts and 6 companies for a picker |
| POST | /clients | `{contact?, company?, linkContactId?, linkCompanyId?, role?}`; a company needs a contact |
| GET · PUT | /contacts/{id}, /companies/{id} | PUT writes only what is sent; a merged id answers GET with the kept record, PUT with 409 |
| GET | /contacts/duplicates, /companies/duplicates | `exact` — the same phone, e-mail, Telegram or code: saving gives 409 without `ignoreDuplicates` |
| POST | /contacts/merge, /companies/merge | `{keepId, mergeId, fields}`; `fields` — values taken from the merged record |
| PUT | /members | link, role, `isMain` (company of a contact), `isMainContact` (contact of a company), `until` — the end |
| GET | /clients/{kind}/{id}/history, /orders | history with the merged records; orders are empty until the step «orders» |
| GET · PUT | /users/me/client-tabs | saved filters of a person |

### /api/v1/deliveries
| Method | Path | Handler | Auth | Roles |
|---|---|---|---|---|
| POST | /api/v1/deliveries/ | create_delivery | Yes | any |
| GET | /api/v1/deliveries/ | list_deliveries · query: has_ttn, skip, limit | Yes | manager, admin |
| GET | /api/v1/deliveries/{id} | get_delivery | Yes | any |
| PUT | /api/v1/deliveries/{id} | update_delivery · query: ttn_number | Yes | manager, admin |

### /api/v1/order-paths
| Method | Path | Handler | Auth | Roles |
|---|---|---|---|---|
| POST | /api/v1/order-paths/ | create_order_path | Yes | manager, prepress, admin |
| GET | /api/v1/order-paths/order/{order_id} | get_order_path_by_order | Yes | manager, prepress, postpress, admin |
| PUT | /api/v1/order-paths/{order_path_id} | update_order_path | Yes | manager, prepress, admin |

### /api/v1/orders
| Method | Path | Handler | Auth | Roles |
|---|---|---|---|---|
| POST | /api/v1/orders/ | create_order_route | Yes | any |
| GET | /api/v1/orders/my | get_my_orders · query: skip, limit | Yes | any |
| GET | /api/v1/orders/ | list_orders · query: skip, limit, order_status | Yes | any |
| GET | /api/v1/orders/{order_id} | get_order | Yes | any |
| PUT | /api/v1/orders/{order_id}/status | change_order_status | Yes | manager, admin, prepress, postpress |
| POST | /api/v1/orders/{order_id}/delivery | attach_delivery · query: delivery_id | Yes | manager, admin |
| POST | /api/v1/orders/{order_id}/payment | attach_payment · query: payment_id | Yes | manager, admin |
| GET | /api/v1/orders/{order_id}/path | get_order_path | Yes | manager, prepress, postpress, admin |
| GET | /api/v1/orders/{order_id}/comments | get_order_comments | Yes | any |

### /api/v1/payments
| Method | Path | Handler | Auth | Roles |
|---|---|---|---|---|
| POST | /api/v1/payments/ | register_payment | Yes | manager, admin |
| GET | /api/v1/payments/ | list_payments · query: order_id, super_order_id | Yes | manager, admin |
| GET | /api/v1/payments/{id} | get_payment | Yes | manager, admin |
| PUT | /api/v1/payments/{id}/status | update_payment_status | Yes | manager, admin |

### /api/v1/price-multipliers
| Method | Path | Handler | Auth | Roles |
|---|---|---|---|---|
| GET | /api/v1/price-multipliers/ | list_price_multipliers | Yes | manager, admin |
| POST | /api/v1/price-multipliers/ | create_price_multiplier | Yes | admin |
| GET | /api/v1/price-multipliers/{id} | get_price_multiplier | Yes | manager, admin |
| PUT | /api/v1/price-multipliers/{id} | update_price_multiplier | Yes | admin |

### /api/v1/prices
| Method | Path | Handler | Auth | Roles |
|---|---|---|---|---|
| POST | /api/v1/prices/ | create_price | Yes | manager, admin |
| GET | /api/v1/prices/product/{product_id} | get_price_history | Yes | manager, admin |
| GET | /api/v1/prices/product/{product_id}/active | get_active_price | Yes | manager, admin |
| GET | /api/v1/prices/{id} | get_price | Yes | manager, admin |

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

### /api/v1/references
| Method | Path | Handler | Auth | Roles |
|---|---|---|---|---|
| GET | /api/v1/references/roles | list_roles | No | — |
| POST | /api/v1/references/roles | create_role | Yes | admin |
| GET | /api/v1/references/delivery-types | list_delivery_types | No | — |
| POST | /api/v1/references/delivery-types | create_delivery_type | Yes | manager, admin |
| GET | /api/v1/references/delivery-types/{id} | get_delivery_type | No | — |
| PUT | /api/v1/references/delivery-types/{id} | update_delivery_type | Yes | manager, admin |
| GET | /api/v1/references/payment-types | list_payment_types | No | — |
| POST | /api/v1/references/payment-types | create_payment_type | Yes | manager, admin |
| GET | /api/v1/references/payment-types/{id} | get_payment_type | No | — |
| PUT | /api/v1/references/payment-types/{id} | update_payment_type | Yes | manager, admin |
| GET | /api/v1/references/sellers | list_sellers | No | — |
| POST | /api/v1/references/sellers | create_seller | Yes | admin |
| GET | /api/v1/references/sellers/{id} | get_seller | No | — |
| PUT | /api/v1/references/sellers/{id} | update_seller | Yes | admin |
| GET | /api/v1/references/measurement-units | list_measurement_units | No | — |
| POST | /api/v1/references/measurement-units | create_measurement_unit | Yes | manager, admin |
| GET | /api/v1/references/sizes | list_sizes · query: unit_id | No | — |
| POST | /api/v1/references/sizes | create_size | Yes | manager, admin |
| GET | /api/v1/references/sizes/{id} | get_size | No | — |
| PUT | /api/v1/references/sizes/{id} | update_size | Yes | manager, admin |
| GET | /api/v1/references/teams | list_teams | No | — |
| POST | /api/v1/references/teams | create_team | Yes | admin |
| PUT | /api/v1/references/teams/{id} | update_team | Yes | admin |

### /api/v1/super-orders
| Method | Path | Handler | Auth | Roles |
|---|---|---|---|---|
| POST | /api/v1/super-orders/ | create_super_order | Yes | manager, admin |
| GET | /api/v1/super-orders/ | list_super_orders · query: skip, limit, company_id, status | Yes | manager, admin |
| GET | /api/v1/super-orders/{super_order_id} | get_super_order | Yes | manager, admin |
| PUT | /api/v1/super-orders/{super_order_id} | update_super_order | Yes | manager, admin |
| POST | /api/v1/super-orders/{super_order_id}/orders | add_order_to_super_order · query: data | Yes | manager, admin |
| DELETE | /api/v1/super-orders/{super_order_id}/orders/{order_id} | remove_order_from_super_order | Yes | manager, admin |
| PUT | /api/v1/super-orders/{super_order_id}/status | change_super_order_status | Yes | manager, admin |

### /api/v1/users
| Method | Path | Handler | Auth | Roles |
|---|---|---|---|---|
| GET | /api/v1/users/me | get_me | Yes | any |
| GET | /api/v1/users/ | list_users · query: skip, limit | Yes | manager, admin |
| GET | /api/v1/users/{user_id} | get_user | Yes | any |
| PUT | /api/v1/users/{user_id} | update_user_route | Yes | any |


### Endpoint notes
- `POST /api/v1/prices/` closes the previous active price (finishAt, nextPriceId), links previousPriceId and sets products.activePriceId.
- `GET /api/v1/orders/` — staff see all, client role sees own company.
- `POST /api/v1/orders/{order_id}/payment` — auto-advances order to paid when payment.status == paid.
- `POST /api/v1/cart/{cart_id}/claim` — also calls design-service `POST /designs/claim` (failure is logged, not raised).

## Business logic summary
- **Sign-in (`services/access.py`):** every login ends in `sign_in`: a row in user_sessions, its id is `sid` of the tokens. `get_current_user` checks the session and `isActive` on each request, so access closes at once (design-service reads only the token: up to 30 min). 5 wrong passwords → 15 min (Redis `login_fail:<email>`).
- **Link:** JWT type `link` with a nonce stored in employees; one use, 7 days.
- **First admin (`seeds.py`):** while no admin has a password, the start prints a one-time link (ADMIN_EMAIL, ADMIN_URL); later `python -m src.admin_link EMAIL`. The old password of admin@xprnt.com is removed by the migration.
- **Branches (`services/staff.py`):** `scope_of` — «Філії, які видно» (`branches_all`): admin and manager see all by default, others their own.
- **Rights (`services/rights.py`):** `require_right("section")` on every endpoint of a new section; defaults in src/rights_default.json. The old endpoints (orders, prices, products) still use `require_role` until they are rebuilt.
- **Prices (`services/pricing.py`):** material `ceil(cost × mult / round) × round`, option `ceil((cost × mult + amortisation) / round) × round`. Counted on the server on every change of a cost, tiers or rates (`reprice`), today's and planned rows.
- **Products (`services/constructor.py`):** they know machine options by names: a renamed option is renamed in them, a removed one leaves them, author «Система».
- **Order line:** `calculate_line(db, product_id, values)` → price, qty, materials, consumption, work, `calc`; the order keeps all of it as a snapshot. 404, 409 switched off, 422 no price, 503.
- **References (`services/nomenclature.py`):** finishing keeps ids of machines, options and films; a removed option or a wrong id is dropped on save.
- **Rates (`services/office.py`):** `follow_nbu` asks the National Bank every hour; in the mode «daily» the rate is the bank's plus the reserve.
- **Modules (`services/modules.py`):** descriptions are in src/panel_default.json (compared with admin-v2 by bridge.test.ts). A section asks `is_on` and takes a key with `secret_of`; a new service adds its description, a branch in `_has_connection` and `_ask`, its request in `services/connections.py`, and its id in SERVER_MODULES of admin-v2 mocks/bridge.ts. «Не відповідає» does not switch a module off.
- **Keys (`services/vault.py`):** Fernet with MODULE_KEYS_SECRET, else JWT_SECRET; both are tried when a key is opened. If the secret is lost, the keys are entered again.
- **Sign-in by SMS and Google** works only through the modules (409 when off). SMS goes only to a phone of an existing user. `GET /auth/google?panel=true` — for employees: returns to ADMIN_URL/auth/google/callback, an unknown e-mail gets 403 and no account.
- **Shifts (`services/work_hours.py`):** port of admin-v2 `production/model/shifts.ts`, compared by tests/data/distribute_vectors.json.
| Area | Logic |
|---|---|
| Auth | Email + password (bcrypt), SMS OTP (TurboSMS, Redis TTL, cooldown, max attempts → 429), Google OAuth. Access JWT 30 min (type=access, sub, role), refresh JWT 30 days in HttpOnly cookie `refresh_token` |
| Cart → order | Cart (anonymous or user) → items with product lines → `lock` → `POST /orders` allocates `order_numbers` id, creates Orders, marks cart ordered |
| Order numbers | `order_numbers.id` integer sequence + `source` (web/office). Display format W-0001 / O-0001 not yet produced by routes/schemas |
| Prices | Price history chain per product (previous/next), one active price via products.activePriceId; `values` = list of tiers `{from, price}`; primeCostEUR + fxRateUsed kept for margin |
| Import | See endpoint notes; category lookup is case-insensitive since 25.11.2026 |
| Super orders | Group orders of one company for invoicing; status transitions guarded in route |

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
| DESIGN_SERVICE_URL | http://design-service:8000 | Cart claim → design-service |
| FILES_DIR | files | Uploaded files; needs a volume in Docker |
| EUR_UAH_RATE | 43.50 | Rate until the National Bank answers; also fxRateUsed on imported prices |
| USD_UAH_RATE | 41.50 | The same for the dollar |

## External services
| Service | Used for | Files | Status |
|---|---|---|---|
| TurboSMS (api.turbosms.ua) | SMS OTP, check of the key | src/services/sms.py | with a key in «Модулі»; always answers 200, the result is `response_code` |
| Google OAuth | Social login, check of the key | src/services/google_auth.py, src/routes/auth.py | with a key in «Модулі» |
| vchasno.ua, api.anthropic.com | only the check of the key | src/services/connections.py | functions come with their sections |
| design-service (HTTP) | Claim guest designs | src/routes/cart.py | Active; failure non-fatal |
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
| e63f0b9a2c18 | d5a83c1e4f07 | modules, module_keys, file_programs, panel_settings (head) |
| e7f0a2c95b18 | e63f0b9a2c18 | constructor_products, constructor_events |

## Requirements (pinned)
fastapi 0.115.6 · uvicorn[standard] 0.32.1 · pydantic 2.10.3 · pydantic-settings 2.7.0 · email-validator ≥2.1 · sqlalchemy 2.0.36 · asyncpg 0.30.0 · alembic 1.14.0 · redis 5.2.1 · python-jose[cryptography] 3.3.0 · passlib[bcrypt] 1.7.4 · bcrypt 4.0.1 · python-multipart ≥0.0.9 · httpx 0.28.1 · authlib 1.3.1 (unused) · itsdangerous 2.2.0 · openpyxl 3.1.2 · pytest 8.3.4 · pytest-asyncio 0.24.0

## Known issues and TODOs
| Location | Note |
|---|---|
| src/schemas/price.py | PriceMultiplier `values` typed as list[float], model column is JSON dict-typed (`Optional[dict]`) |
| src/utils/pagination.py | PaginatedResponse unused; list endpoints return bare arrays without total |
| src/services/cart.py | Deprecated `datetime.utcnow()` |
| src/routes/auth.py | POST /register does not check that phone1 is free; only employees and profiles do |
| src/models/user.py | novaPostUserId UUID without FK or code |
| requirements.txt | authlib listed but unused |
| order_numbers.source | Defaults to office; VPS (web) instance must set web |

## What is NOT implemented
| Feature | Status |
|---|---|
| W-/O- order number formatting | source stored; not in routes/schemas |
| Paginated responses with totals | not wired |
| Nova Post integration | column only |
| Fiscal receipts / invoices generation | fields only |
| Email notifications | none |
| Sending of messages, use of the discount limit | the settings are stored; orders use them in their step |
| Modules «Вчасно.Каса», LiqPay, Monopay, terminal, bank feeds, Нова Пошта, chat channels, BAF | come with their sections |
| Product image upload | images table only |
| Refunds | statuses only |
| Orders of clients | `orders`, `super_orders`, `payments` still point to `users` and the old `companies`; move them to `contacts` and `client_companies`, add them to `_move_links` and `filtered` of services/clients.py, fill balance, sums and /orders |
| Search in ЄДР, contracts of clients | no source of data yet |
| Rolls and stock movements | «Склад» (step 7) |
| Deleting positions, groups and folders of nomenclature | not in the panel either |
| Admin-v2 contracts (order tabs, facets, cursor journal, bulk status, analytics, notifications, purge, permissions) | mocked in admin-v2 only — see PROJECT_MAP_admin-v2.md |
