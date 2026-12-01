# xprnt admin v2 — клікабельний прототип

Нова адмін-панель друкарні. Зараз це **прототип без бекенду**: усі дані фейкові. Їх віддає MSW (Mock Service Worker) прямо в браузері на тих самих шляхах `/api/v1/*`, що й справжній order-service. Стек фінальний: моки вимикаються по одному ендпоінту, а екрани лишаються.

Дизайн-еталон: [`docs/admin-design/`](../../docs/admin-design/README.md) (артборди, логіка, токени). v1 (`services/admin`) заморожена і не змінюється.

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
| TanStack Table | журнали (етап 2) |
| react-hook-form + zod | форми й валідація (етапи 2–3) |
| zustand | клієнтський стан: сесія, тема, згорнутий сайдбар, період дашборду |
| Recharts (через shadcn chart) | графіки дашборду, кольори з `--chart-*` |
| date-fns | дати, `uk`-локаль |
| lucide-react | іконки (ті самі, що в артбордах) |
| sonner | toast-и |
| cmdk | командна палітра / пошук (наступні етапи) |
| MSW + @faker-js/faker | моки API в браузері, детерміновані фейкові дані |
| Inter Variable, JetBrains Mono (@fontsource) | шрифти дизайн-системи, без Google Fonts |
| oxlint | лінтер, який іде з шаблоном Vite |

## Структура

```
src/
  app/            main.tsx (старт MSW → render), App, router, providers
  components/
    ui/           shadcn/ui (згенеровано, підлаштовано під токени)
    layout/       AppLayout, Sidebar, AppHeader, GlobalSearch, HelpSheet, ProfileMenu
    shared/       Logo, StatusBadge, Segmented, StateBlock, Forbidden/Placeholder-сторінки, RightRail…
  features/
    auth/         вхід (email / SMS / Google), сесія, таймер бездії, guard-и
    dashboard/    віджети, режим налаштування, період
    orders/ order-new/ constructor/ calculator/   заглушки під етапи 2–3
  lib/            api.ts (fetch + ApiError), queryClient, format, permissions, notImplemented, clock…
  mocks/          browser.ts, db.ts (in-memory БД + localStorage), handlers/, data/ (рядки з артбордів)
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

### Як перемкнути один ендпоінт на справжній API

1. Видаліть (або закоментуйте) його хендлер у `src/mocks/handlers/*.ts`.
2. Запит, на який MSW не має хендлера, проходить у мережу (`onUnhandledFrame: 'bypass'`), а Vite-проксі пересилає `/api` на `VITE_API_TARGET`.
3. Перевірте, що форма відповіді збігається з типом у `src/types` (там уже snake_case, як в order-service).

Щоб вимкнути всі моки одразу, задайте `VITE_USE_MOCKS=false`.

### Створені мок-ендпоінти

| Метод | Шлях | Для чого |
|---|---|---|
| POST | `/auth/login`, `/auth/sms/send-code`, `/auth/sms/verify`, `/auth/refresh`, `/auth/logout` | вхід і сесія |
| GET | `/auth/google` | вхід через Google (мок одразу повертає токен) |
| GET | `/users/me` | поточний користувач |
| GET / PUT / DELETE | `/users/me/dashboard` | розкладка дашборду `{widgets:[{id,w,order,hidden,settings}]}`; DELETE повертає розкладку ролі за замовчуванням |
| GET | `/analytics/finance?from&to&compare=prev` | віджет «Фінанси» |
| GET | `/analytics/revenue/daily?from&to&group=hour\|day\|month`, `/analytics/plan?month` | «Дохід по днях» |
| GET | `/analytics/categories/top?from&to&metric&limit`, `/analytics/categories/{id}/products/top` | «Топ-5 категорій» + drill-down |
| GET | `/analytics/channels?from&to` | «Канали продажу» |
| GET | `/production/schedule?date&scope=day\|week` | «Графік виробництва» |
| GET | `/dashboard/attention` | «Потребують уваги» |
| GET | `/orders/ready-for-pickup`, `/orders/` | віджет «Замовлення» (повний журнал буде на етапі 2) |
| GET | `/nav/counters` | лічильники сайдбару й дзвіночка |
| GET | `/orders/?group=new` · `/orders/?page&page_size&sort&from&to&status&participants&no_executor&channel&payment` | журнал: «Нові замовлення» і «Замовлення» (фільтри, сортування, сторінки) |
| GET | `/orders/facets` | кількість за станами під іншими фільтрами + разом («Показати N») |
| GET | `/orders/transitions?ids=` | дозволені переходи стану для вибраних (з урахуванням ролі) |
| PUT · POST | `/orders/{ref}/status` · `/orders/bulk-status` | зміна стану одного / кількох (довга дія, 1,5–3 с) |
| POST | `/orders/comments` | один коментар у стрічку кількох замовлень |
| GET | `/orders/participants/search?q&scope` | «Учасники»: клієнти, менеджери, виконавці |
| GET · POST | `/orders/{ref}` · `/orders/{ref}/accept` | замовлення за номером (W-2481) або id; «Прийняти» нове |
| POST | `/orders` | оформлення / розрахунок із форми → новий номер O- |
| GET · PUT · DELETE | `/users/me/table-settings/orders` | колонки журналу (видимість, порядок) |
| GET · POST | `/companies?q` · `/companies/{id}` · `/companies` | пошук і створення клієнтів |
| GET | `/references/{delivery-types, payment-types, organizations, branches, np-cities, np-warehouses?city}` | довідники форми |
| POST | `/__demo/role`, `/__demo/reset`, `/__demo/new-order` | лише прототип: зміна ролі, скидання даних, нове замовлення з сайту |

**Імітація нових замовлень:** кожні ~45 с (лише коли вкладка видима) у мок-БД зʼявляється нове замовлення W- без менеджера. Журнал опитує `GET /orders/?group=new` кожні 5 с (замість WebSocket `orders.created`) і підсвічує нове з toast.

## Журнал і нове замовлення

- `/orders` — журнал: дві групи в одній таблиці (TanStack Table v9), рядки рахуються під висоту екрана (ResizeObserver), вибір кліком / Ctrl / Shift, групові дії, контекстне меню, права панель «Фільтри й інструменти», гарячі клавіші (`?`).
- `/orders/:id` — `:id` це **номер** (W-2481); поки сторінка-заглушка з «Прийняти» для нових.
- `/orders/new` — форма (RHF + Zod): реквізити з мегаменю (`components/order/requisites/*`, спільні з майбутнім документом замовлення), картка виробів `components/order/ItemsCard.tsx`, чекліст, підсумок, діалог «Заповніть, щоб оформити».

**Слот калькулятора (етап 3).** `ItemsCard` приймає `renderAddPanel({ onSubmit, onClose, editing })`: тіло панелі поверх списку виробів, яку відкриває «+ Додати» або «Редагувати». Калькулятор має викликати `onSubmit(item: OrderItem)` (тип у `components/order/types.ts`); `editing` — позиція, яку редагують (або `null`). Зараз там заглушка з «Додати тестовий виріб» (`features/order-new/testItems.ts`).

## Демо-меню

Профіль (аватар у шапці) → **Демо**:

- **Роль**: адміністратор / менеджер / допечатка / післядрук. Сайдбар, доступ до розділів і дашборд оновлюються одразу. Кожна роль має свого демо-користувача з артбордів (Олег Литвин, Максим Руденко…).
- **Імітувати помилку сервера**: усі мок-ендпоінти відповідають 500; видно стани помилок віджетів і входу.
- **Показати «Ви ще тут?»**: відкриває вікно бездії одразу, без 15 хвилин очікування.
- **Нове замовлення з сайту**: одразу додає нове замовлення W- (не чекаючи імітації).
- **Скинути демо-дані**: повертає БД до початкового засіву.

Також: ⌘K / Ctrl+K — пошук; F1 або «?» — довідка; перемикач теми в шапці (зберігається).
