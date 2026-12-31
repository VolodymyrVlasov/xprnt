# xprnt admin v2 — клікабельний прототип

Нова адмін-панель друкарні. Зараз це **прототип без бекенду**: усі дані фейкові. Їх віддає MSW (Mock Service Worker) прямо в браузері на тих самих шляхах `/api/v1/*`, що й справжній order-service. Стек фінальний: моки вимикаються по одному ендпоінту, а екрани лишаються.

Дизайн-еталон: [`docs/admin-design/`](../../docs/admin-design/README.md) (артборди, логіка, токени). v1 (`services/admin`) заморожена і не змінюється.

## Що покриває прототип

Усі екрани дизайн-пакета від 07.12.2026 (`docs/admin-design/README.md`) є в прототипі: **121 ✅ з 122**. Повний перелік зі станом кожного екрана, рішеннями, суперечностями SPEC ↔ PNG і питаннями до бекенду: [`docs/admin-design/IMPLEMENTATION_STATUS.md`](../../docs/admin-design/IMPLEMENTATION_STATUS.md).

| Розділ | Маршрути |
|---|---|
| Вхід (email / SMS / Google), сесія, бездіяльність, ролі, довідка | `/login` |
| Оболонка: сайдбар, шапка, пошук ⌘K, довідка F1, дзвіночок, тема | — |
| Дашборд і звіти аналітики | `/`, `/analytics/{finance,revenue,categories,channels}`, `/production/schedule` |
| Журнал замовлень: вкладки, фільтри, групові дії, обʼєднання | `/orders` |
| Нове замовлення, чернетка | `/orders/new` |
| Документ замовлення: стани, реквізити, вироби, ТТН, коментарі, історія, повʼязані, preflight, спуск | `/orders/:id`, `/orders/:id/history`, `/orders/:id/documents`, `/preflight/:id`, `/imposition/:id` |
| Клієнти: контакти й компанії, вкладки, картка, обʼєднання дублікатів | `/clients`, `/clients/contacts/:id`, `/clients/companies/:id` |
| Сповіщення й месенджер | `/notifications` |
| Конструктор виробів і калькулятор | `/catalog/constructor`, `/catalog/constructor/:id`, «+ Додати» в замовленні |
| Ціни виробу | `/catalog/products/:sku/price` |
| Система: права доступу, очищення даних | `/system/settings`, `/admin/purge` |

Не реалізовано за рішенням 07.12.2026: Changelog, сторінка «Вироби», імпорт CSV. Старі адреси `/catalog/clients/*` і `/system/purge` переадресовуються на нові.

## Запуск

### npm

```bash
cd services/admin-v2
npm install
npm run dev            # http://localhost:3002
```

Node ≥ 20.19 (або 22.12+). Файл `.env` не обовʼязковий: моки увімкнені, поки не задано `VITE_USE_MOCKS=false`. Шаблон змінних лежить у `.env.example`:

| Змінна | За замовчуванням | Що робить |
|---|---|---|
| `VITE_USE_MOCKS` | `true` | `false` вимикає MSW, запити йдуть через Vite-проксі на бекенд |
| `VITE_REAL_API` | порожньо | розділи через кому, які відповідає order-service, решта лишається на моках. `people` — вхід, профіль, працівники, філії, компанії, права; `clients` (разом із `people`) — «Клієнти»; `catalog` (разом із `people`) — номенклатура, обладнання, курси валют, довідники; `modules` і `settings` (разом із `people`) — «Модулі» та «Друк», «Повідомлення», «Знижки»; `products` і `orders` (замовлення, графік цеху, «Склад», «Договори», «Зведені замовлення») — див. `src/lib/env.ts`; `delivery` (разом з `orders` і `modules`) — ТТН Нової Пошти; `chats` (разом з `orders`, `modules`, `settings`) — «Чати», дзвіночок, канали в «Модулях»; `help` (разом з `people`, `modules`) — «Запитати», «Процеси» й «Без відповіді» в «Довідці» |
| `VITE_IDLE_MINUTES` | `15` | хвилин бездії до вікна «Ви ще тут?» (і стільки ж до завершення сесії) |
| `VITE_API_TARGET` | `http://localhost:8000` | куди проксі пересилає `/api`, коли моки вимкнені |

Інші команди: `npm run build` (перевірка типів і збірка), `npm run lint` (oxlint), `npm run preview`.

### Docker

```bash
docker compose -f docker-compose.dev.yml up admin-v2     # з кореня репозиторію
```

Сервіс `admin-v2` запускає Vite dev на `:3002` з моками; `src/` і `public/` змонтовано, тож HMR працює.

### Вхід у прототип

Будь-який email і будь-який пароль, або будь-який телефон і будь-які 6 цифр, або «Увійти через Google». За замовчуванням входить **Олег Литвин, адміністратор**. Помилку показує лише порожнє поле або демо-перемикач «Імітувати помилку сервера».

## Стек

| Бібліотека | Навіщо |
|---|---|
| React 19 + TypeScript (strict) + Vite 8 | швидкий dev-сервер, типобезпека; alias `@/` → `src/` |
| Tailwind CSS 4 + shadcn/ui (new-york, zinc) | компоненти на Radix з токенами дизайну через CSS-змінні |
| react-router 8 | маршрути, guard-и авторизації та ролей |
| TanStack Query | кеш серверних даних, стани завантаження/помилки; усі запити через нього |
| TanStack Table v9 | журнал замовлень, список конструктора |
| react-hook-form + zod | форма нового замовлення |
| zustand | клієнтський стан: сесія, тема, згорнутий сайдбар, період дашборду |
| Recharts (через shadcn chart) | графіки дашборду, кольори з `--chart-*` |
| date-fns | дати, `uk`-локаль |
| lucide-react | іконки (ті самі, що в артбордах) |
| sonner | toast-и |
| cmdk | командна палітра / пошук |
| MSW + @faker-js/faker | моки API в браузері, детерміновані фейкові дані |
| Inter Variable, JetBrains Mono (@fontsource) | шрифти дизайн-системи, без Google Fonts |
| Montserrat, Oswald, Lobster (@fontsource) | шрифти редактора дизайну, ліцензія OFL, є кирилиця |
| oxlint | лінтер, який іде з шаблоном Vite |

## Структура

```
src/
  app/            main.tsx (старт MSW → render), App, router, providers
  components/
    ui/           shadcn/ui (згенеровано, підлаштовано під токени)
    layout/       AppLayout, Sidebar, AppHeader, GlobalSearch, HelpSheet, ProfileMenu
    shared/       Logo, StatusBadge, Segmented, StateBlock, JournalFooter, HeaderExtra, Forbidden-сторінка, RightRail…
  features/
    auth/         вхід (email / SMS / Google), сесія, таймер бездії, guard-и
    dashboard/    віджети, режим налаштування, період
    orders/       журнал замовлень: вкладки, права панель, групові дії, обʼєднання
    order-new/    форма нового замовлення, чернетка
    order-doc/    документ замовлення, історія, повʼязані, звіти preflight / спуску
    clients/      контакти й компанії, картка, дублікати
    notifications/ дзвіночок, toast-и, месенджер
    analytics/    повні звіти до віджетів дашборду
    system/       ціни виробу, права доступу, очищення даних
    help/         зміст довідки з артбордів «Довідка»
    designer/     Product Designer: редактор дизайну футболки (сайт, адмінка, зона друку)
    constructor/  журнал виробів, редактор (Основне · Параметри · Розрахунок · Тех. вимоги), модель і перевірка
    calculator/   калькулятор у «+ Додати»: ① виріб → ② параметри → ③ макети
  lib/            api.ts (fetch + ApiError), queryClient, format, permissions, clock, catalog (залежні опції), calculation (рушій коду розрахунку),
                  useSortableList (нативний DnD + клавіатура для всіх списків із перетягуванням)…
  mocks/          browser.ts, db.ts (in-memory БД + localStorage), handlers/, data/ (рядки з артбордів, каталог),
                  calc/ (фейкове ціноутворення та валідація виробу)
  styles/         globals.css — токени, дослівно скопійовані з xprnt.css, + @theme для Tailwind
  types/          типи сутностей у формі відповідей order-service (snake_case)
```

Правила:
- фічі не імпортують нічого з `src/mocks`, лише `lib/api.ts` + TanStack Query;
- `xprnt.css` у застосунок не підключаємо. Артборд — візуальна специфікація, перебудована на Tailwind + shadcn;
- кнопки поза обсягом прототипу видимі й викликають `notImplemented()` (toast «Буде в наступних етапах»).

## Як працюють моки

- `src/mocks/db.ts` — in-memory БД. Засів детермінований (faker `uk`, фіксований seed) плюс рядки, переписані з артбордів (`mocks/data/artboard.ts`). Зберігається в `localStorage` (`xprnt-mock-db`).
- Кожен хендлер обгорнуто в `handle()` (`mocks/handlers/utils.ts`): випадкова затримка 300–700 мс, перевірка `Authorization: Bearer`, демо-прапорець «помилка сервера» (усі відповіді стають 500).
- «Зараз» для бізнес-даних зафіксовано на **середу 25.11.2026, 14:20** (`lib/clock.ts`), як на артбордах. Таймери сесії йдуть за реальним часом.

### Як перемкнути розділ на справжній API

1. Додайте його шляхи в `src/mocks/real.ts` і назву в `lib/env.ts`; вмикається через `VITE_REAL_API`. Моки лишаються для прототипу.
2. Запит, на який MSW не має хендлера, проходить у мережу (`onUnhandledFrame: 'bypass'`), а Vite-проксі пересилає `/api` на `VITE_API_TARGET`.
3. Перевірте, що форма відповіді збігається з типом у `src/types` (там уже snake_case, як в order-service).

Щоб вимкнути всі моки одразу, задайте `VITE_USE_MOCKS=false`.

### Мок-ендпоінти за майбутніми сервісами

> ⚠️ **Мок-контракт — потрібно погодити з бекендом.** Шляхи й форми відповідей придумані під екрани прототипу. Там, де сервіс уже існує, взято його схему (order-service — snake_case; calculator-service — `cartItemDraft` з `PROJECT_MAP_calculator-service.md`). Усе інше — пропозиція. Префікс скрізь `/api/v1`, авторизація `Authorization: Bearer`.

**auth / users** (зараз у order-service)

| Метод | Шлях | Для чого |
|---|---|---|
| POST | `/auth/login`, `/auth/sms/send-code`, `/auth/sms/verify`, `/auth/refresh`, `/auth/logout` | вхід і сесія |
| GET | `/auth/google` | вхід через Google (мок одразу повертає токен) |
| GET | `/users/me` | поточний користувач |
| GET / PUT / DELETE | `/users/me/dashboard` | розкладка дашборду `{widgets:[{id,w,order,hidden,settings}]}`; DELETE повертає розкладку ролі за замовчуванням |
| GET / PUT / DELETE | `/users/me/table-settings/orders` | колонки журналу (видимість, порядок) |

**order-service** — журнал і нове замовлення

| Метод | Шлях | Для чого |
|---|---|---|
| GET | `/orders?tab&cursor&limit&sort&from&to&status&participants&no_executor&channel&payment` | журнал: курсорна сторінка `{total, items, next_cursor, all_total}` по 50; `?group=new` — нові з сайту |
| GET | `/orders/count?tab…` · `/orders/facets` | лічильники вкладок · кількість за станами під іншими фільтрами |
| GET · PUT | `/users/me/order-tabs` | вкладки журналу користувача (назва, фільтр, порядок) |
| GET | `/orders/transitions?ids=` | дозволені переходи стану для вибраних (з урахуванням ролі) |
| POST | `/orders/bulk-status` · `/orders/comments` | зміна стану кількох · один коментар у кілька замовлень |
| GET | `/orders/participants/search?q&scope` | «Учасники»: клієнти, менеджери, виконавці |
| POST | `/orders/{ref}/accept` | «Прийняти» нове замовлення з сайту |
| POST | `/orders` | оформлення / розрахунок із форми → новий номер O-; позиції містять `productId`, `config` (параметри + `cartItemDraft`), `contact_id`, `payer_company_id` |
| GET | `/orders/ready-for-pickup` · `/dashboard/attention` | віджети дашборду |
| GET · PUT · DELETE | `/users/me/table-settings/orders` | колонки журналу |
| GET | `/references/{delivery-types, payment-types, organizations, branches, np-cities, np-warehouses?city}` | довідники форми |
| GET | `/nav/counters` | лічильники сайдбару |

**order-service** — документ замовлення

| Метод | Шлях | Для чого |
|---|---|---|
| GET · PUT | `/orders/{ref}` | документ за номером (W-2481) або id · зміна реквізитів |
| PUT | `/orders/{ref}/status` `{status, reason?}` | зміна стану; назад і «Скасовано» — з причиною |
| PUT · PATCH | `/orders/{ref}/items` · `/orders/{ref}/items/{itemId}` | склад виробів · готовність позиції |
| POST | `/orders/{ref}/comments` · `/orders/{ref}/ttn` · `/orders/{ref}/notify` | коментар · ТТН Нової пошти · сповістити клієнта про готовність |
| POST | `/orders/{ref}/repeat` · `/orders/{ref}/reprint` | повторити · передрук із причиною (`reprint_of`) |
| GET | `/orders/{ref}/history` · `/orders/{ref}/related` | історія змін · повʼязані документи й замовлення |
| POST | `/merged-orders` `{ids}` | обʼєднання замовлень одного клієнта |
| GET | `/preflight/{id}` · `/imposition/{id}` | звіти перевірки макета й спуску полос |

**clients** — контакти й компанії (order-service, `VITE_REAL_API=people,clients`; поля camelCase)

| Метод | Шлях | Для чого |
|---|---|---|
| GET | `/contacts?tab&q&balance&companies&cursor` · `/companies?…` · `/clients/count` | списки з курсором і лічильники вкладок |
| GET · PUT | `/users/me/client-tabs` | вкладки списку клієнтів |
| GET | `/clients/search?q` | пошук у «Контакт · Платник» (контакти й компанії) |
| GET · PUT | `/contacts/{id}` · `/companies/{id}` | картка · збереження |
| POST | `/clients` | новий контакт і/або компанія |
| PUT | `/members` | звʼязки контакт ↔ компанія (роль, основна компанія, основний контакт, кінець звʼязку) |
| GET | `/clients/{kind}/{id}/history` | хронологія змін |
| GET | `/clients/{kind}/{id}/orders` | замовлення клієнта |
| GET · POST | `/contacts/duplicates?name&phone&email` · `/companies/duplicates?name&code` · `/{contacts\|companies}/merge` | пошук дублікатів · обʼєднання |
| GET | `/edr/{code}` | реквізити за кодом ЄДРПОУ (зовнішній реєстр, лише в прототипі) |

**notifications** — сповіщення й месенджер

| Метод | Шлях | Для чого |
|---|---|---|
| GET | `/notifications?tab&limit` | дзвіночок і сторінка `{items, unread, mentions}` |
| PATCH | `/notifications/read` `{ids?}` | позначити прочитаними (без `ids` — усі) |
| GET | `/notifications/threads?tab&q` · `/orders/{ref}/thread` | розмови за замовленнями · одна розмова |

Нові сповіщення мок генерує сам; у бекенді це буде WebSocket.

**catalog** — довідники калькулятора замовлення (стара модель, доки калькулятор не переробять)

| Метод | Шлях | Для чого |
|---|---|---|
| GET | `/catalog/categories` | категорії (спільні з конструктором) |
| GET | `/catalog/nomenclature` · `/catalog/nomenclature/{kind}` | матеріали (з сумісністю технологій/кольоровості/покриттів, залишками), технології, кольоровість, покриття, порізка, післядрук, штампи |

**products** — конструктор виробів (розділ 16; лише `admin`, іншим 403; модель — `src/features/constructor/types.ts`)

| Метод | Шлях | Для чого |
|---|---|---|
| GET | `/product-templates` | 7 шаблонів: параметри, код розрахунку, тех. вимоги за замовчуванням |
| GET | `/products?q&template&category&status&calculator&from&to&sort&cursor&limit` · `/products/facets` | журнал `ProductRow` порціями · `{status: {draft, enabled, disabled}, total}` |
| GET | `/products/sources` | знімок номенклатури й обладнання для редактора: групи, позиції (11 цін порогів, склад, резерв), машини з опціями й цінами |
| POST | `/products/files` | фото виробу (JPG / PNG / WebP ≤ 5 МБ) → `{id, url}` |
| POST · GET · PUT | `/products` · `/products/{id}` · `/products/{id}` | створення (завжди «Чернетка»; 409 — така назва вже є в категорії) · `ProductDetail` · збереження → `{product, validation}`: з помилками перевірки зміни зберігаються, стан лишається попереднім (увімкнений стає «Вимкнено») |
| PUT | `/products/{id}/status` `{status}` | перемикач журналу; увімкнення з помилками — 422 `{detail, errors, warnings}` |
| POST | `/products/{id}/duplicate` · `/products/{id}/validate` `{product?}` | копія «(копія)» як чернетка · `{errors[], warnings[]}` (`Issue`: text, tab, paramType?, line?) |
| POST | `/products/{id}/calculation/preview` `{product, values}` | код на тестових значеннях → `{result, lines, rows, total, perItem, errors, examples, units}`; працює й для `new` |

**calculator-service** — калькулятор (`admin`, `manager`)

| Метод | Шлях | Для чого |
|---|---|---|
| GET | `/calculator/products` · `/calculator/products/{id}` | увімкнені вироби за категоріями з «від N ₴» · повний виріб із параметрами |
| POST | `/calculator/calculate` | ціна. Запит: `{productId, size{diameter,radius,width,height}, materialProductId, printTechnologyId, chromaticityId, coatingProductId, cutTypeId, postOperations[{id,qty}], quantity, sets, pages, vdp, manualImposeQty, discount, discountReason, product?}`. Відповідь: `{cartItemDraft{…, products[]}, subtotal, autoDiscount, discount, totalPrice, unitPrice, breakdown[], minutes, bleedSize, params, materials}`; 422 — неможливо розрахувати |
| POST | `/calculator/preflight` `{fileName, sizeBytes, productId, bleedSize}` | перевірка макета `{ok, dpi, colorModel, contour, pages, sizeMb, dims, warnings[]}` (детермінований фейк за назвою файлу) |

Відмінності від `PROJECT_MAP_calculator-service.md`: там лише `POST /calculate` з `{size, materialProductId, coatingProductId, cutTypeId, quantity}` і заглушкою `totalPrice: "0.00"`. Мок додає префікс `/calculator`, `productId`, технологію/кольоровість/післядрук/комплекти/сторінки/VDP/знижку, розшифровку `products[]` у `cartItemDraft` і поля для UI поруч із ним. Ендпоінтів списку виробів і preflight у сервісі ще немає.

**analytics** — дашборд

| Метод | Шлях | Для чого |
|---|---|---|
| GET | `/analytics/finance?from&to&compare=prev` | «Фінанси» |
| GET | `/analytics/revenue/daily?from&to&group=hour\|day\|month`, `/analytics/plan?month` | «Дохід по днях» |
| GET | `/analytics/categories/top?from&to&metric&limit`, `/analytics/categories/{id}/products/top` | «Топ-5 категорій» + drill-down |
| GET | `/analytics/channels?from&to`, `/analytics/channels/weekly` | «Канали продажу» і звіт |
| GET | `/analytics/finance/monthly` | звіт «Фінанси» по місяцях |

**production** — виробництво

| Метод | Шлях | Для чого |
|---|---|---|
| GET | `/production/schedule?date&scope=day\|week` | віджет і сторінка «Графік виробництва» |

**catalog / finance** — ціни виробу (лише `admin`, лише PNG — SPEC немає)

| Метод | Шлях | Для чого |
|---|---|---|
| GET · POST | `/prices/{sku}` | лист цін (собівартість, курс, округлення, множники за тиражем) · новий лист з дати |

**system** — налаштування й очищення (лише `admin`)

| Метод | Шлях | Для чого |
|---|---|---|
| GET · PUT | `/system/permissions` | відхилення від стандартної матриці «розділ / віджет × роль»; `{}` — скинути |
| GET | `/admin/purge/objects?type&q` · `/admin/purge/check?type&ids` | обʼєкти для видалення · перевірка звʼязків |
| POST | `/admin/purge/delete` | у кошик (30 днів) |
| GET | `/admin/purge/trash` · `/admin/purge/log` | кошик · журнал очищення |
| POST | `/admin/purge/restore` · `/admin/purge/destroy` | відновити · видалити остаточно |

**лише прототип**

| Метод | Шлях | Для чого |
|---|---|---|
| POST | `/__demo/role`, `/__demo/reset`, `/__demo/new-order` | зміна ролі, скидання даних (включно з конструктором), нове замовлення з сайту |

**Імітація нових замовлень:** кожні ~45 с (лише коли вкладка видима) у мок-БД зʼявляється нове замовлення W- без менеджера. Журнал опитує `GET /orders?group=new` кожні 5 с (замість WebSocket `orders.created`) і підсвічує нове з toast.

## Журнали, замовлення і клієнти

- Журнали (`/orders`, `/clients`, кошик очищення) займають рівно висоту екрана: сама сторінка не прокручується, прокручується таблиця з віртуальними рядками (`lib/useVirtualRows.ts`) і курсорним довантаженням по 50; внизу `JournalFooter` з лічильником.
- `/orders` — вкладки (свої назви, фільтри, порядок перетягуванням, контекстне меню), вибір кліком / Ctrl / Shift, групові дії, «Обʼєднати» для замовлень одного клієнта, права панель «Фільтри й налаштування», гарячі клавіші (`?`).
- `/orders/new` — форма (RHF + Zod) з чернеткою в `localStorage`: «Контакт · Платник», оплата, доставка, дедлайн, канал, вироби з калькулятора, чекліст, підсумок.
- `/orders/:id` — `:id` це **номер** (W-2481 / O-0942): кнопки й степер станів за роллю (`lib/status.ts`), причини повернення й скасування, реквізити в режимі перегляду з мегаменю (спільні з формою), ТТН, позначка оплати, коментарі, повтор і передрук, історія, повʼязані, звіти preflight і спуску.
- `/clients` — контакти й компанії з вкладками, картка з реквізитами, учасниками й замовленнями, дублікати й обʼєднання, пошук за ЄДРПОУ.

## Конструктор виробів і калькулятор

- `/catalog/constructor` (лише адміністратор; іншим ролям — «Немає доступу»): журнал виробів (TanStack Table v9, прокручується лише таблиця, порції по 50 + «Завантажити ще»), фільтри «Шаблон / Категорія / Стан / Калькулятор / Змінено» у правій панелі. Перемикач «Калькулятор» у рядку і є станом: увімкнення проходить перевірку, з помилками — тост «Відкрити». Контекстне меню: Редагувати · Дублювати · Увімкнути / вимкнути.
- `/catalog/constructor/new` і `/:id?tab=main|params|calc|tech` — редактор з вкладками **Основне · Параметри · Розрахунок · Тех. вимоги**, одна чернетка на всі вкладки, «Зберегти» / «Скасувати», захист незбережених змін (`useBlocker` + `beforeunload`). Шаблон заповнює параметри, код і тех. вимоги; змінюється лише до першого збереження. Стан змінюють в «Основному», діє після «Зберегти». Параметри — праві панелі (зміни після «Застосувати»), «Розрахунок» — CodeMirror 6 (ліниво), значення рядків, підказки, «Довідник», контрольні приклади; рушій — `src/lib/calculation` (acorn + інтерпретатор, вектори `docs/admin-design/specs/16-cnst-vectors.json`). Перевірка під вкладками — посилання на панель параметра або рядок коду. Режими «Десктоп» / «Мобільний» ще не реалізовано (кнопки неактивні). Нові вироби калькулятор замовлення поки не бачить.
- **Калькулятор** живе в «+ Додати» на `/orders/new` (`features/calculator/Calculator.tsx` через `ItemsCard.renderAddPanel`): ① вибір виробу за категоріями → ② параметри із залежними опціями (матеріал → технологія → кольоровість, матеріал → покриття) і живою ціною (debounce 150 мс, знижка з причиною) → ③ макети (завантаження, фейковий preflight, файл VDP). «Редагувати» відкриває одразу ②; заміна виробу — через підтвердження. Результат стає `OrderItem`: знімок ціни, знижка, матеріали, хвилини, `files.layout`, `layoutOk/preflightOk`, `imposeOk=false`, `productId`, `config` = усі параметри + `cartItemDraft`. Ролі без доступу до цін не бачать сум.
- Ціни фейкові, але детерміновані (`mocks/calc/pricing.ts`): площа / аркуш / багатосторінковий / поштучно, знижки за тиражем, мінімальна сума. Валідація — `mocks/calc/validate.ts`.

## Демо-сценарій

1. Увійдіть (будь-які дані) — адміністратор Олег Литвин. F1 відкриває довідку до поточного екрана.
2. **Каталог → Конструктор виробів** → «+ Новий виріб»: назва «Наліпки преміум», категорія «Наліпки», шаблон «Наліпки» → «Зберегти».
3. **Параметри**: відкрийте «Порізку», вимкніть опцію → «Застосувати». **Розрахунок**: зіпсуйте поле (`result.sheetss`) — рядок підсвічено; «+ З тестових значень» і очікувана ціна.
4. **Основне** → Стан «Увімкнено» → «Зберегти» → список помилок із посиланнями; «Відновити за замовчуванням» → знову «Увімкнено».
5. **Замовлення → Нове замовлення** → «Контакт · Платник»: знайдіть «Мельник» → контакт і компанія-платник. Оплата, доставка, дедлайн, канал.
6. «+ Додати» → «Наліпки» → виріб → змініть тираж, стежте за ціною → «Далі: макети» → будь-який PDF → «Додати до замовлення».
7. «Оформити замовлення» → журнал із підсвіченим O- і toast. Відкрийте його: «Оплачено» → «В роботі» → …; крок назад вимагає причину. Додайте коментар, ТТН, подивіться «Історію».
8. У журналі виділіть два замовлення одного клієнта (Ctrl+клік) → «Обʼєднати». Створіть свою вкладку з фільтром.
9. **Клієнти** → картка компанії → учасники й замовлення; «Дублікати» → обʼєднання контактів.
10. Дзвіночок → сповіщення → «Усі сповіщення»; дашборд → заголовок віджета → повний звіт.
11. **Система → Налаштування → Права доступу**: змініть клітинку → банер незбережених змін. **Очищення даних**: у кошик → відновити.
12. Демо → роль «Менеджер» / «Допечатка»: інше меню, стани в межах ролі, без цін і фінансів.
13. Демо → «Скинути демо-дані» повертає все до початку.

## Демо-меню

Профіль (аватар у шапці) → **Демо**:

- **Роль**: адміністратор / менеджер / допечатка / післядрук. Сайдбар, доступ до розділів і дашборд оновлюються одразу. Кожна роль має свого демо-користувача з артбордів (Олег Литвин, Максим Руденко…).
- **Імітувати помилку сервера**: усі мок-ендпоінти відповідають 500; видно стани помилок віджетів і входу.
- **Показати «Ви ще тут?»**: відкриває вікно бездії одразу, без 15 хвилин очікування.
- **Нове замовлення з сайту**: одразу додає нове замовлення W- (не чекаючи імітації).
- **Скинути демо-дані**: повертає БД до початкового засіву (замовлення, клієнти, вироби конструктора).

Також: ⌘K / Ctrl+K — пошук; F1 або «?» — довідка; перемикач теми в шапці (зберігається).
