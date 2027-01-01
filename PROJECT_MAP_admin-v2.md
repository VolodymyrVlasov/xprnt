# PROJECT MAP — admin-v2
_Last updated: 2026-12-30 (ТТН Нової Пошти зі справжнім сервером; based on develop f16bb1d)_

## Service overview
| Item | Value |
|---|---|
| Location | services/admin-v2/ |
| What | Нова адмінка друкарні. Клікабельний прототип **без бекенду**: усі `/api/v1/*` відповідає MSW у браузері |
| Stack | React 19 + TypeScript 7 (strict, erasableSyntaxOnly) + Vite 8, Tailwind CSS 4, shadcn/ui (new-york, zinc, Radix), TanStack Query 5, TanStack Table 9, react-router 8, react-hook-form 7 + zod 4, zustand 5, Recharts 3, date-fns 4, lucide-react, sonner, cmdk, @dnd-kit (core, sortable), CodeMirror 6 (@codemirror/*, @lezer/highlight), acorn 8, MSW 3 + @faker-js/faker, oxlint, vitest 3 |
| Dev port | 3002 (container xprnt-admin-v2, `docker compose -f docker-compose.dev.yml up admin-v2`) |
| Prod | Немає в docker-compose.prod.yml і не деплоїться; v1 (`services/admin/`) лишається в проді |
| Design source | `docs/admin-design/` — пакет від 30.12.2026 (лекала листової продукції й наліпок; калькулятори, опції груп; чашки, футболки, полотна, Product Designer, макети через редактор, лекала футболок і 3D, лекала в групі номенклатури), xprnt.css v57; статус екранів: `docs/admin-design/IMPLEMENTATION_STATUS.md` |
| Coverage | 386 екранів: 380 ✅, 5 ⚠️ («Розрахунок» конструктора — дрібні відмінності), ⛔ 1 (Changelog) |
| CI | job «Test admin-v2» (required on develop): `npm ci` → `npm run lint` → `npx tsc -b` → `npm run test --if-present` → `npm run build` |
| Tests | vitest: 67 файлів, 672 тести (зокрема редактор дизайну: геометрія, історія, растр, моки `/designs`; лекала: контур, сітка 3D, привʼязка, моки `/garment-templates`) — рушій коду розрахунку (інтерпретатор, методи, ціни порогів, контрольні вектори 16-cnst-vectors.json), моки конструктора (шаблони рахують і проходять перевірку, контрольні приклади), калькулятори на демо-даних (стікерпак 833 ₴, прайс чашок, футболки, полотна), рядок замовлення, ціни номенклатури, розкладка рулону, відлежування, ціни опцій обладнання, моки обладнання, сповіщення про поломку |
| Size | ≈629 файлів у git, ≈91 000 рядків TS/TSX у src/ |

## Run
```bash
cd services/admin-v2
npm install      # або npm ci; .npmrc у теці (legacy-peer-deps=true)
npm run dev      # http://localhost:3002
npm run lint · npx tsc -b · npm test · npm run build
```
Вхід: будь-який пароль; email демо-користувача визначає роль — o.lytvyn@xprnt.ua (admin), i.koval@xprnt.ua (manager), m.rudenko@xprnt.ua (prepress), a.savchuk@xprnt.ua (postpress); також SMS (6 цифр) або «Google». Профіль → «Демо»: роль, помилка сервера, «Ви ще тут?», нове замовлення з сайту, скидання даних.

## Config / Env vars (`.env.example`)
| Var | Default | Призначення |
|---|---|---|
| VITE_USE_MOCKS | true | `false` вимикає MSW; запити йдуть через Vite proxy |
| VITE_IDLE_MINUTES | 15 | Хвилин бездії до «Ви ще тут?» і ще стільки ж до завершення сесії |
| VITE_API_TARGET | http://localhost:8000 (compose: http://order-service:8000) | Куди proxy шле `/api`, коли моки вимкнені |

Інші файли: `.npmrc` (legacy-peer-deps — vitest 3 хоче msw 2 як peer, у проєкті msw 3), `components.json` (shadcn), `Dockerfile.dev` (node:22-alpine, npm install, копіює лише config + src + public).

## Structure (src/)
| Path | Responsibility |
|---|---|
| app/ | main.tsx (старт MSW → render), App, providers, router.tsx, lazyPages.ts (усі сторінки — lazy) |
| components/ui/ | shadcn/ui під токени; `field.tsx` — Field (підпис у розриві обводки), InputWithUnit, DefaultMark |
| styles/globals.css | Токени теми й спільні класи: `card-head` (сіра шапка картки), `tbl` (крайні клітинки, останній рядок), `tbl-sub` (таблиця в картці з назвою). Нові картки й таблиці — лише через них |
| components/layout/ | AppLayout (fit-маршрути без прокрутки сторінки), Sidebar, AppHeader, GlobalSearch (⌘K), HelpSheet (F1), ProfileMenu |
| components/shared/, components/order/ | Logo, StatusBadge, Segmented, StateBlock, JournalFooter, FilterPanel / FilterSection, RightRail…; спільні частини замовлення |
| features/auth | Вхід email / SMS / Google, `SetPasswordPage` (/set-password#код, перший пароль за посиланням), `AuthCard`, sessionStore, useIdleTimer, guards (auth + ролі) |
| features/dashboard | Верх сторінки `Home.tsx` (пошук, «Створити замовлення», готові до видачі, «Вироби» й «Потребують уваги», не налаштовується); віджети, режим налаштування, період і період для порівняння (`period.ts`), панель «План доходу» (`PlanSheet.tsx`, `plan.ts`) |
| features/analytics | Повні звіти (фінанси, дохід, категорії, канали); `ExportRail` (права панель, «Завантажити для Excel»), `exportData.ts` (аркуші кожного звіту) |
| features/distribution | «Фінанси» → «Розподіл коштів», «Зобовʼязання», «Партнери й рахунки», лише адміністратор; див. «Fund distribution module» |
| features/production | «Графік робіт», планувальник і час готовності — див. «Production module» |
| features/employees | «Працівники»: люди, вкладка «Робота» картки (`WorkForm`, `AccessCard` — «Вхід у систему», `SkillsCard` — «Уміння»), зміни, графіки роботи, норми — див. «Production module». `EmployeeCard`: наявна людина відкриває `ClientCard` на «Роботі», «new» — `NewEmployee` |
| features/companies | «Компанії» — від кого продаємо: реквізити, податок, ПДВ, рахунки — див. «Companies and branches module» |
| features/branches | «Філії»: адреса, контакти, робочі години, видача |
| features/orders | Журнал: вкладки користувача, права панель, вибір, групові дії, обʼєднання, гарячі клавіші; `ActionMenus.tsx` — «Створити на підставі» (F9) з «Поломка обладнання ▸» |
| features/order-new | Нове замовлення (RHF + zod), чернетка в sessionStorage (`draft.ts`; `startOrderWith(items)` — нове замовлення з готовими рядками), «Контакт · Платник» |
| features/merged | «Зведені замовлення»: журнал, документ, рахунок, оплата — див. «Merged orders module» |
| features/products | «Вироби»: калькулятори конструктора для швидкого розрахунку — див. «Products module» |
| features/order-doc | Документ замовлення (`:id` = номер W-/O-), стани за роллю, мегаменю, ТТН, коментарі, повтор, передрук, історія, повʼязані, preflight, спуск |
| features/order-send | Плашка автоматичних повідомлень `AutoMessages`; «Надіслати клієнту»: вікно в `AppLayout`, `openOrderSend({order, offer, channel})` — див. «Settings module» |
| features/shipments | ТТН Нової Пошти: вікно створення й редагування, видалення, маркування — див. «Shipments module» |
| features/clients | Контакти, компанії й постачальники (`SuppliersTable`), одна картка з ролями `ClientScreen` → `ClientCard` (чипи ролей і «Поставки» — `cardParts.tsx`; вкладки Дані, Робота, Замовлення, Поставки, Компанії/Контакти), учасники, дублікати й обʼєднання (`MergeDialog`, контакти й компанії), хронологія |
| features/chats | «Чати» — розмови з клієнтами й колегами, налаштування каналів — див. «Chats module» |
| features/money | Гроші: оплати, чеки, операції банку, правила; спільні діалоги «Провести оплату», «Фіскалізувати чек», «Чек повернення», друк чека — див. «Cash and bank module» |
| features/contracts | Договори з клієнтами й публічна оферта: журнал, документ, додаткові угоди, редактор тексту, налаштування — див. «Contracts module» |
| features/settings | «Налаштування»: друк, повідомлення, знижки, курси валют, довідники — див. «Settings module» |
| features/profile | «Профіль»: свої дані, пароль, сеанси, графік, тема |
| features/about | `releases.json` — версії й зміни (єдине місце номера версії, його читає й `release.yml`), `AboutPanel` — картки версій у розділі /help, `useNewVersion` — крапка в меню |
| features/prepress | «Префлайт» (помилки, попередження, усі, профілі) та «Імпозинг» (черга, параметри розкладки); діалоги використовують і звіти з features/order-doc. Звіт префлайту (`PagePreview.tsx`, `frame.ts`): слайдер сторінок із лініями вильотів, різу й безпечної зони |
| features/pos | «Каса» → «Оплата»: оплата замовлення з чеком, повернення, готівка в касі; діалоги й записи з features/money і features/cash |
| features/print-forms | Друковані форми: вікно друку, аркуші A4, наліпки, чек 58 мм — див. «Print forms module» |
| features/cash | «Каса»: вкладки розділу, чеки, помилки, зміни |
| features/bank | «Банк»: виписки й рознесення; рахунки із залишками (admin) |
| features/notifications | Дзвіночок і тости подій (`meta.ts` → `notifLink`: розмова, замовлення або машина) |
| features/constructor | Конструктор виробів (розділ 16) — див. «Constructor module» |
| features/designer | Product Designer: редактор дизайну футболки, чашки, полотна, листових виробів і наліпок — див. «Product Designer module» |
| features/modules | «Модулі»: підключення, ключі, налаштування й вимикачі всіх сервісів і програм — див. «Modules» |
| features/import | Спільна частина імпорту з файлів: читання CSV і XLSX, відповідність колонок, кроки — див. «Import» |
| features/search | Сторінка результатів глобального пошуку `/search?q=`; поле — `components/layout/GlobalSearch.tsx` |
| features/baf | Імпорт з BAF і перегляд старого замовлення — див. «BAF import» |
| features/garments | Лекала футболок: мірки за розмірами, плоский малюнок (SVG) і 3D (WebGL) — див. «Garments module» |
| features/calculator | Калькулятор у «+ Додати» (`Calculator.tsx`): `StepPick` ① виріб (частини вибору — `pickParts.tsx`, спільні з «Виробами») → ② `CalcView` конструктора → `StepLayouts` ③ макети; «Кілька тиражів» тут немає (лише «Вироби»); `orderItem.ts` — розрахунок → рядок замовлення (чисті функції), `DiscountEdit`, `recent.ts`. `OrderItem.config` = `ItemCalcConfig` {values, discount, files, vdpFile, calc} |
| features/nomenclature | Номенклатура: дерево папка → група → позиція (dnd-kit), GroupPanel, GroupGarments (лекала групи), GroupAttributes (характеристики й кольори, `attributes.ts`), ItemPage, рулони й рух залишку, BulkAssign; `pricing.ts`, `rollLayout.ts`, `drying.ts` |
| features/equipment | Обладнання: журнал з папками, картка (список опцій OptionsCard, права панель опції OptionPanel із вкладками між опціями, `optionFormat.ts`, навчання, `draft.ts`), події (EventDialogs, HistorySheet), поломка із замовлення (`orderMachines.ts`), іконки, `pricing.ts` |
| features/system | Ціни виробу (`/catalog/products/:sku/price`), права доступу, очищення даних |
| features/training | «Навчання»: кроки й маршрути ролей `steps.ts`, поповер `Tour`, кнопка `TrainingButton` (шапка; на телефоні меню), стан `store.ts`; вимикач — `uiStore.trainingHidden`, рядок у «Профілі» |
| features/help | Довідка: тексти з бордів Help-* (`content.ts`), тема за маршрутом і порядок тем `HELP_GROUPS` (`topic.ts`), розділ `/help` (`HelpPage`), спільне з панеллю «?» — `TopicBody`, `search.ts`; налаштування модулів — `guides.ts` (тексти руками), усі теми разом — `topics.ts`; знімки `public/help/*.webp` перезнімає `scripts/help-shots.mjs`; «Запитати» — `ask.ts`, `AskParts`; «Процеси» — `ProcessCard`; чат з ШІ праворуч у розділі — `ChatPanel` (на телефоні `/help/ask`); «Без відповіді» — `QuestionsCard`; запити — `api.ts`, `types.ts`. Моки: `helpStore`, `helpModel` (пошук за словами замість моделі), `data/helpProcesses` (перші тексти), `handlers/help`. Справжній сервер: `VITE_REAL_API=people,modules,help`; копії текстів для бота в order-service оновлює `UPDATE_HELP=1 npx vitest run serverHelp` |
| lib/ | xlsx.ts (`buildXlsx(sheets)`: запис .xlsx без залежностей), api.ts (fetch + ApiError; `post` приймає AbortSignal), queryClient, format, permissions (ролі × розділи, CAPABILITIES), status (стани замовлення за роллю), clock (бізнес-«зараз» = 25.11.2026 14:20), useVirtualRows, useSortableList… |
| lib/calculation/ | Рушій коду розрахунку конструктора: `interpreter.ts` (acorn → статична перевірка → інтерпретатор підмножини JS з лімітами кроків, глибини, довжини рядка й масиву, розміру result; значення рядків), `methods.ts` (itemsPerSheet, gridPerSheet, clicksPerSheet, rollLength, contour…), `pricing.ts` (поріг за кількістю × ціна, рядки результату), `run.ts` (`calculate()`), `templates.ts` (код 7 шаблонів з 16-cnst-formulas.md) |
| features/stock | «Склад»: залишки, документи, надходження, списання, переоблік, переміщення між філіями; `model.ts` — чисті правила, `parts.tsx` — спільні частини, `scan.tsx` — «Розпізнати документ» і перегляд файлу |
| mocks/ | browser.ts, db.ts (in-memory БД + localStorage `xprnt-mock-db`, VERSION 49; `contractBook` — договори, шаблони, версії оферти; `printForms` — друковані форми з номерами; `bafOrders` — старі замовлення з BAF; `prepress` — базовий профіль, результати перевірок і параметри розкладки; `shipments`, `delivery` — ТТН і підключення Нової Пошти; `money` — оплати, чеки, зміни, операції банку, підключення; `ownCompanies`, `branches`, `workshop()` — філія з цехом; `employees`, `shifts`, `workNorms` — цех; `superOrders` — зведені, `cnstProducts` — вироби конструктора, `garmentTemplates` — лекала), nomenclatureStore.ts і equipmentStore.ts (стан у памʼяті сторінки), products.ts (знімок джерел для конструктора, використання опцій), handlers/, data/ (рядки з бордів, каталог, номенклатура, обладнання, шаблони й демо-вироби конструктора), simulation.ts (нове W- кожні ~45 с), `__tests__/` |
| styles/globals.css | Токени, перенесені з xprnt.css, + @theme Tailwind |
| types/ | Типи відповідей у формі order-service (snake_case); нові розділи (конструктор, номенклатура, обладнання) — camelCase у своїх `features/*/types.ts` |

Правила: фічі не імпортують `src/mocks` (лише `lib/api.ts` + TanStack Query); xprnt.css у застосунок не підключається; дії поза обсягом викликають `notImplemented()`.

## Routes (`src/app/router.tsx`)
| Route | Screen |
|---|---|
| /login, /forbidden | Вхід; немає доступу |
| /dashboard | Пошук, нове замовлення, «Вироби», «Потребують уваги»; нижче віджети за роллю |
| /orders, /orders/new, /orders/:id, /orders/:id/history, /orders/:id/documents | Журнал, нове, документ, історія, повʼязані |
| /preflight/:id, /imposition/:id | Звіти перевірки макета й спуску |
| /super-orders, /super-orders/:id | Зведені замовлення: журнал і документ (`:id` = номер ЗВ-; admin, manager) |
| /clients/contracts, /clients/contracts/:id, /clients/contracts/:id/text | Договори: журнал (вкладка «Клієнтів»), документ, власний текст |
| /system/settings/contracts, …/contracts/offer, …/contracts/templates/:id | Налаштування договорів, текст оферти, текст шаблону (admin) |
| /clients, /clients/new, /clients/contacts/:id, /clients/companies/:id | Клієнти; `/clients/new?kind=company&role=supplier` — новий постачальник |
| /chats (?tab, ?chat, ?room), /system/settings/chats (admin) | Чати й налаштування; /notifications → /chats |
| /production/preflight, /production/imposition | Журнали префлайту й імпозингу (admin, prepress) |
| /cash (?order=) | Каса → Оплата (admin, manager); /pos перенаправляє сюди |
| /cash/receipts, /cash/shifts, /cash/:id | Каса (admin, manager) |
| /bank, /bank/:id | Банк (admin, manager) |
| /bank/accounts | Залишки рахунків (admin) |
| /system/modules, /system/modules/:id | Модулі (admin); сюди перенаправляють /system/settings/{modules, delivery, integrations, payments} |
| /catalog/constructor | Журнал виробів (лише admin) |
| /catalog/constructor/new, /catalog/constructor/:id `?tab=main\|params\|calc\|tech`, `?validate=1` | Редактор виробу (лише admin) |
| /catalog/constructor/garments/import | Імпорт лекал із CSV або XLSX, чотири кроки (лише admin) |
| /system/settings/import-baf | Імпорт з BAF, чотири кроки (admin) |
| /orders/baf/:id, /orders/new?baf=:id | Старе замовлення з BAF; нове на його основі (admin, manager) |
| /catalog/constructor/garments, /garments/:id, /garments/new `?from=`, `?group=&Модель=&Стать=` | Лекала: перелік і редактор мірок (лише admin) |
| /catalog/nomenclature, /catalog/nomenclature/:id | Номенклатура (admin) |
| /workshop/equipment, /workshop/equipment/:id (`new`, `?folderId=`) | Обладнання: усі ролі; редагує admin, решта — перегляд, події й матеріали для навчання |
| /catalog/products `?q=`, `?category=` | Усі вироби: калькулятори для швидкого розрахунку. У меню рядка немає (`hidden`), вхід з дашборду |
| /catalog/products/:id `?line=` | Розрахунок виробу; `line` — рядок кошика, який змінюють |
| /catalog/products/:sku/price | Ціни виробу |
| /analytics/finance, /analytics/revenue, /analytics/categories, /analytics/channels | Звіти |
| /analytics/finance/distribution(/:id \| /new?from=), /obligations, /partners | Розподіл коштів, зобовʼязання, партнери й рахунки |
| /stock · /stock/receipts/:id · /stock/counts/:id · /stock/transfers/:id | Склад: журнал із вкладками, документи (:id — номер або `new`); усі ролі, вартість — лише admin |
| /production/schedule | Графік робіт (admin, prepress, postpress) |
| /system/companies, /system/companies/:id (`new`) | Компанії (admin) |
| /system/branches, /system/branches/:id (`new`) | Філії (admin) |
| /system/employees `?tab=shifts\|schedules\|ops`, /system/employees/:id | Працівники (admin) |
| /system/settings/{print, messages, discounts, rates, dictionaries} | Налаштування (admin) |
| /system/settings/import-config | Імпорт базової конфігурації (admin) |
| /profile | Профіль (усі ролі) |
| /help, /help/:topic | Довідка: версія, історія змін, довідка всіх розділів (усі ролі); /about → /help |
| /help/ask, /help/p-:id | Відповіді ШІ (модуль «ШІ», `ai.help`); процес |
| /help/new, /help/questions | Новий процес, «Без відповіді» (адміністратор) |
| /system/settings, /admin/purge | Права доступу; очищення даних (admin) |
| /catalog/clients/*, /system/purge | Редиректи зі старих адрес |

Ролі: admin, manager, prepress, postpress (`lib/permissions.ts`). Фінансові дані (собівартість, амортизація, множники, маржа) — лише з `canSeeFinance`; ціни — з `canSeePrices`.

## Mock API (MSW, prefix /api/v1) — контракт треба погодити з бекендом
| Handlers file | Endpoints | Future owner |
|---|---|---|
| auth.ts | POST /auth/login, /auth/sms/send-code, /auth/sms/verify, /auth/refresh, /auth/logout · GET /auth/google | order-service (є) |
| users.ts | GET /users/me · GET/PUT/DELETE /users/me/dashboard | order-service |
| orders.ts | GET /orders (cursor, tab, фільтри) · POST /orders · GET /orders/count, /orders/facets, /orders/transitions, /orders/participants/search, /orders/ready-for-pickup · POST /orders/bulk-status, /orders/comments, /orders/:ref/accept · GET/PUT /users/me/order-tabs · GET/PUT/DELETE /users/me/table-settings/orders · GET /dashboard/attention · GET /references/{delivery-types, payment-types, organizations, branches, np-cities, np-warehouses} | order-service |
| orderDoc.ts | GET/PUT /orders/:ref · PUT /orders/:ref/status · PUT /orders/:ref/items · PATCH /orders/:ref/items/:itemId · POST /orders/:ref/{comments, notify, repeat, reprint} · GET /orders/:ref/{history, related} | order-service |
| shipments.ts | справжні з `VITE_REAL_API=…,delivery`: GET/POST/PUT/DELETE /orders/:ref/shipment · PUT /orders/:ref/shipment/number (вручну) · POST /shipments/quote · GET /shipments/labels · GET/PUT /delivery-settings · PUT/DELETE /delivery-settings/:companyId · POST /delivery-settings/:companyId/check · GET /references/np-streets (в orders.ts) | order-service (nova) |
| merged.ts | GET /super-orders (tab, фільтри, cursor), /super-orders/{count, facets, payers, candidates} · POST /super-orders · GET/PATCH/DELETE /super-orders/:number · GET /:number/history · POST /:number/orders · DELETE /:number/orders/:orderId · POST/PUT/DELETE /:number/invoice · POST /:number/invoice/send, /:number/payments | order-service (погодити з наявними `/super-orders`) |
| contracts.ts | GET /contracts (q, states, pay, sellerId, buyerId, manager, until, over), /contracts/count, /managers, /buyers, /contracts/:id, /:id/history, /:id/text · POST /contracts, /:id/{text/preview, send, recall, sign, addenda, end, files} · PATCH, DELETE /contracts/:id · DELETE /:id/addenda/:addendumId · /contract-files, /contract-settings, /contract-templates (+ /:id, /:id/preview) · /offer, /offer/versions, /offer/draft (+ /preview), /offer/publish · GET /contacts/:id/offer-acceptances. Логіка — mocks/contractStore.ts | новий |
| clients.ts | GET /contacts, /companies, /clients/count, /clients/search, /contacts/:id, /companies/:id, /{contacts, companies}/duplicates, /clients/:kind/:id/{orders, history}, /edr/:code · GET/PUT /users/me/client-tabs · POST /clients, /{contacts, companies}/merge · PUT /contacts/:id, /companies/:id, /members | справжні в order-service (`VITE_REAL_API=people,clients`), крім /edr |
| notifications.ts | GET /notifications · PATCH /notifications/read | новий (WebSocket) |
| products.ts | GET /product-templates · GET /products (q, template, category, status, calculator, from, to, sort, cursor), /products/facets, /products/sources · POST /products/files · POST /products · GET/PUT /products/:id → `{product, validation}` · GET /products/:id/history · PUT /products/:id/status (422 `{detail, errors, warnings}`) · POST /products/:id/calculate `{values, audience, product?}` → CalculateResponse (кількість, сума, за шт, схеми аркушів, помилки; для `audience: site` без рядків і собівартості) · GET /products?calculator=on додає `fromPrice` · POST /products/:id/duplicate, /:id/validate, /:id/calculation/preview. Зміни — лише admin; менеджер читає увімкнені вироби, джерела й рахує | catalog + calculator-service (той самий інтерпретатор) |
| designs.ts | справжні з `VITE_REAL_API=…,layouts`: GET /designs/settings, /designs/files · POST /designs/files (multipart), /designs/files/:id/remove-background → `{url}`, /designs/files/:id/preflight → `{ok, colorModel, pages, warnings}` · GET/PUT /designs/:id `{sides}` | design-service (таблиця fpd_designs є, маршрутів немає) |
| garments.ts | справжні з `…,layouts`: GET/POST /garment-templates · POST /garment-templates/import (усе або нічого) · PUT/DELETE /garment-templates/:id (зміни — admin; 409 на ту саму назву або пару модель + стать) | новий (catalog) |
| search.ts | GET /search?q&limit → клієнти, замовлення (і з BAF), ТТН, вироби за правами ролі | справжні з `…,orders` |
| baf.ts | GET /baf/index, /baf/imports, /baf/orders, /baf/orders/:id · POST /baf/jobs (перегляд і імпорт у фоні), GET /baf/jobs/current, /baf/jobs/:id, DELETE /baf/jobs/:id, /baf/imports/:id/undo; `baf_order_id` у POST /orders (409 на друге перетворення) | справжні з `…,orders` |
| catalog.ts | GET /catalog/categories · POST /products/:id/preflight `{fileName, sizeBytes, bleedSize, cut}` — швидка перевірка макета | catalog, design-service |
| nomenclature.ts | GET /nomenclature/tree, /nomenclature/mode-usage, /nomenclature/groups/:id, /nomenclature/items, /nomenclature/items/:id, /:id/rolls, /:id/movements · POST /nomenclature/nodes, /nomenclature/items, /items/:id/duplicate, /items/bulk-assign, /rolls/:id/close · PATCH /nomenclature/nodes/:id · PUT /nomenclature/groups/:id, /items/:id · GET /settings/fx, /suppliers | catalog + calculator-service (нові таблиці) |
| equipment.ts | GET /equipment (для номенклатури: options → modes) · GET/POST /equipment/items (folderId, status, states, carrier, q, sort, cursor) · GET/PUT /equipment/items/:id · POST /equipment/items/:id/duplicate · PUT /equipment/items/:id/folder · GET/POST /equipment/folders · PUT/DELETE /equipment/folders/:id · GET/POST /equipment/items/:id/events · GET /equipment/usage?equipmentId&optionId · POST /equipment/files (multipart) | новий equipment / calculator-service |
| finance.ts | GET/POST /prices/:sku · GET/PUT /system/permissions | order-service |
| analytics.ts | GET /analytics/finance, /finance/monthly, /revenue/daily, /plan, /categories/top, /categories/:id/products/top, /channels, /channels/weekly; PUT /plan | order-service, вмикається з `orders` |
| fund.ts (дані `mocks/fundStore.ts`) | /finance/setup, /chats, /obligations, /distributions (latest, /:id, /:id/send) | order-service, вмикається з `orders` |
| production.ts | GET /production/plan, /production/settings · POST /production/ready · PUT /production/tasks/:id, /production/settings | новий |
| chats.ts | GET /chats, /chats/:id, /chats/context, /chats/unread, /chats/incoming, /chats/contacts, /chats/reach, /chats/internal, /chats/internal/:id/messages · POST /chats, /chats/:id/{messages, read, link, unlink}, /chats/internal, /chats/internal/:id/{messages, read}, /chats/channels/:channel/{connect, disconnect, check} · PATCH /chats/:id · GET/PUT /chats/settings | новий (WebSocket) |
| office.ts | GET/PUT /print-settings (?branchId) · GET/PUT /message-settings · GET/PUT /discount-settings · GET/PUT /exchange-rates · POST /exchange-rates/preview · GET/PUT /dictionaries · PUT /users/me · GET /users/me/access · POST /users/me/password · DELETE /users/me/sessions/:id; GET /orders/:ref/message (в orderDoc.ts) | order-service, auth; погодити |
| stock.ts | GET /stock/{balances, groups, documents, documents/:id, receipts/:id, receipts/duplicate, counts/open, counts/:id, transfers/:id, orders/:ref/materials} · POST /stock/{receipts, receipts/scan, receipts/:id/merge, writeoffs, counts, transfers} · PUT /stock/{receipts/:id, transfers/:id, counts/:id/lines/:line} · POST /stock/documents/:id/cancel, counts/:id/{post, cancel}, transfers/:id/{accept, cancel} · DELETE /stock/documents/:id; скасування замовлення з «Друку» вимагає `writeOff: [{balanceId, qty}]` |
| prepress.ts | GET /preflight, /preflight/:id, /preflight/profiles · PUT /preflight/profiles/base · POST /preflight/:id/{check, approve, file} · GET /imposition, /imposition/:id, /imposition/:id/setup · POST /imposition/:id/{preview, run} · PUT /imposition/:id/params; логіка в mocks/prepressStore.ts і data/prepress.ts | справжні з `VITE_REAL_API=…,layouts` в order-service (`/preflight/:id/file` — multipart, ще GET /preflight/count) |
| pos.ts | GET /pos/orders (tab, q), /pos/orders/:ref; лише читання, логіка списку в mocks/posStore.ts |
| modules.ts | GET /modules, /modules/active (без входу), /modules/keys, GET/PUT /modules/ai/settings, /modules/:id/impact · PUT /modules/:id `{enabled}` · PUT/DELETE /modules/:id/key · POST /modules/:id/check · /modules/programs… (програми обробки файлів) | новий |
| money.ts | GET /fiscal/receipts, /fiscal/receipts/errors/count, /fiscal/receipts/:id, /fiscal/lookup, /fiscal/orders, /fiscal/shifts, /fiscal/shifts/closed, /orders/:ref/money, /orders/:ref/returnable, /bank/operations, /bank/operations/new/count, /bank/accounts (sums — лише admin), /bank/operations/:id, /bank/targets, /payment-settings · POST /fiscal/receipts, /fiscal/receipts/outside, /fiscal/receipts/:id/{retry, send}, /fiscal/shifts/:companyId/{cash, close}, /orders/:ref/payments, /orders/:ref/payments/check, /orders/:ref/return, /payments/:id/cancel, /bank/operations, /bank/operations/:id/{allocate, unallocate, refund}, /bank/sync, /payment-settings/:companyId/:service/check, /payment-settings/:companyId/:service/accounts · PUT /payment-settings, /payment-settings/:companyId/:service · DELETE /payment-settings/:companyId/:service | новий |
| print.ts | GET /print-forms/documents, /print-forms/receipts/:id, /print-forms/reconciliation · POST /print-forms/issued | новий |
| companies.ts | GET /own-companies, /branches, /branches/mine, /references/organizations, /references/branches · PUT /own-companies/:id, /branches/:id (`new` — створити) | новий |
| employees.ts | GET·PUT /employees/:id/skills · DELETE /employees/:id · GET /employees, /work-ops · PUT /employees/:id, /work-schedules/:id, /shifts/:employeeId/:day, /work-ops · DELETE /work-schedules/:id · POST /shifts/distribute | новий |
| purge.ts | GET /admin/purge/{objects, check, trash, log} · POST /admin/purge/{delete, restore, destroy} (вироби конструктора — з `db.cnstProducts`; увімкнений виріб видалити не можна) | order-service |
| system.ts | GET /nav/counters · POST /__demo/{role, new-order, reset} (лише прототип) | — |

Кожен хендлер обгорнуто в `handle()` (mocks/handlers/utils.ts): затримка 300–700 мс, перевірка Bearer, демо-режим «помилка сервера» (`{failable: false}` — вимкнути для ендпоінта; так зроблено для preview). Щоб переключити ендпоінт на справжній API — видалити хендлер (MSW `onUnhandledFrame: 'bypass'`), Vite proxy перешле на VITE_API_TARGET. Моки не фільтрують дані за роллю — приховування фінансів зроблено в UI.

## Рядок дій і «Закрити» (01.01.2027)

- `components/shared/DocActions.tsx`: «Зберегти і закрити» · «Зберегти» · «Скасувати» на всіх документах і сторінках із формою (налаштування теж, через `SaveBar`). Доменні дії («Провести», «Відправити», «Опублікувати», «Надіслати на підпис») ідуть після них, `variant="outline"`.
- Головна кнопка рядка дій: `size="main"` (`components/ui/button.tsx`), 200 px на кожному екрані. Довгі назви скорочуються.
- «Закрити» (×) у шапці: `components/layout/CloseButton.tsx`, куди веде — `lib/closeTarget.ts` (документ → журнал, решта → дашборд, `returnTo` зі стану має перевагу). Новий маршрут документа додавай у `closeTarget.ts`. Свій спосіб закриття: `lib/useCloseHandler.ts` (нове замовлення).
- Незбережені зміни: «Скасувати» й × переходять, а `LeaveGuard` сторінки перепитує.

## Phone view (29.12.2026)
Same routes and data; only the layout differs. Spec: `docs/admin-design/specs/45-mobile.md`.
- **Condition**: `(width < 768px) or ((height < 500px) and (pointer: coarse))`. Twice: `@custom-variant phone` in `styles/globals.css` and `PHONE_QUERY` in `lib/usePhone.ts`; keep them equal. Write `or`, not a comma: Tailwind splits a custom variant at commas and drops the second half.
- Looks go through `phone:` classes; `usePhone()` only where markup or behaviour differs.
- **Shell**: `layout/BottomBar.tsx` (first four of `bottomNavFor(role)` in `lib/permissions.ts` + «Меню»); `h-dvh`, `<main>` scrolls. `shared/RightRail` and `shared/PhonePane` put their buttons into `#header-rail`.
- **Journals**: `mob-list` on `<table>`, place of a cell on `<td>`: `m-l1 m-r1 … m-l4 m-r4`, `m-wN` whole line, `m-lab` + `data-l` label, `m-one` single muted line. A cell without a place is hidden. `Column.m` and `phoneH` in `money/parts.tsx`; orders use `orders/OrderCard.tsx`. Card height in a virtual list is fixed.
- **Touch**: `rowPress(phone, select, open)` from `lib/rowPress.ts`, spread after the mouse handlers.
- **Other tables** scroll sideways inside their frame; `[--tbl-min:860px]` sets the width, `mob-fit` turns it off.
- **Chats, cash**: list and detail take turns (`chatFrame`, `sideFrame` in `chats/parts.tsx`; `?order=` in `pos/PosPage.tsx`).
- **Product Designer (30.12)**: one column (stage, legend, add buttons, layers, panel, price); admin editor `h-[calc(100dvh-200px)]`. New screens are made for desktop and phone at once.
- No phone layout: constructor, garment and contract text editors.

## Constructor module (27.12.2026)
- Модель (`features/constructor/types.ts`): виріб = Основне (назва, категорія, шаблон, опис, стан Чернетка / Увімкнено / Вимкнено, іконка або фото) + `params[]` (18 типів, кожен раз на виріб, порядок = порядок полів калькулятора) + `calculation {code, isDefault, extras[], examples[]}` + `tech` (розкладка, вимоги до макета, `rules[]` за опцією). Шаблон дає лише початкові значення.
- `features/constructor/transfer/` — калькулятор у файл і назад (`xprnt-calculator`, один виріб на файл): `refs.ts` (єдиний обхід посилань на номенклатуру й обладнання), `model.ts` (файл, пошук за артикулом і назвою, заміни), `ImportDialog.tsx`. Зразки: `samples/calculators/` (`WRITE=1 vitest run transfer` оновлює). Нове посилання в параметрах виробу додавати в `refs.ts`.
- Варіанти беруться з груп номенклатури; зберігаються виключення (`excludedItemIds`, `disabledOptionKeys`, `disabledItemIds`), тож нові позиції групи зʼявляються увімкненими. Друк і порізка — опції машин, що підходять до матеріалу; ключ опції — її назва (один рядок на назву по всіх машинах). Покриття, постобробка, кастомізація — за id позиції.
- `model/`: `sources.ts` (індекс знімка `/products/sources`, опції матеріалу, покриття, «X з Y»), `params.ts` (підписи, змінні параметрів, `derivationItems`, `configsOf`), `inputs.ts` (тестові значення за замовчуванням, `buildCalc` → входи коду, `runProduct`), `validate.ts` (перевірка для ввімкнення: варіанти, типові значення, межі, ціни, код, контрольні приклади з допуском 0,01 ₴ і станом «ціни змінились», тех. вимоги; імена додаткової номенклатури).
- Хронологія виробу: `ProductHistory.tsx`, `model/history.ts` (`productChanges`, `lineDiff`), `GET /products/:id/history` (лише admin); події пише `logProduct` у `mocks/products.ts`. Тести: `mocks/__tests__/productHistory.test.ts`.
- `editor/`: MainTab, ParamsTab + `panels/` (ParamPanel і 17 панелей; зміни лише після «Застосувати»), CalcTab (CodeEditor на CodeMirror 6 — lazy-чанк; `code/reference.ts` — довідник і підказки; `code/format.ts` — значення рядків; TestValues; приклади; результат), TechTab (`layout.ts` — розкладка тим самим `itemsOnSheet`, `schemes.tsx` — SVG-схеми, `rules.ts` — вимоги за опцією), `summary.ts` (чипи списку параметрів).
- `ConstructorEditPage.tsx`: одна чернетка на всі вкладки, вкладка в `?tab=`, банер перевірки з посиланнями (панель параметра / рядок коду), захист незбережених змін, заміна шаблону до першого збереження з підтвердженням.
- `view/`: `CalcView.tsx` — один калькулятор для конструктора (`?mode=desktop&view=site`), замовлення й сайту; блоки, їх порядок і видимість беруться з `product.view[audience]` (`mocks/data/calcViews.ts`); `controls.tsx` (MenuField, BigNumber), `schemes.tsx` (розкладка аркуша, схема виробу), `goods.tsx` (перемикачі, кружечки кольорів, таблиця стать × розмір, малюнки чашки й рулону), `breakdown.tsx` («Розрахунок»). Широкоформат — блок `fields` (TestValues), доки його вигляд не затверджено.
- `view/PrintDesigner.tsx`: підключає Product Designer. Сайт — повноекранний діалог із «Змінити виріб» (`onShirt`); адмінка — редактор на місці параметрів, висота за вікном. Результат — `values.places[]` і `values.design`, див. «Product Designer module».
- `model/goods.ts`: вибір позиції за характеристиками (`pickVariant`), таблиця розмірів (`shirtTable`, `changeChoice` переносить кількості в нову модель чи колір), `siteValues` (на сайті одна футболка без друку), кольори (`Group.swatches`), коротка назва в групі. Розміри чашки — `Item.cup`. `model/plan.ts` → `rollPlan` — розкладка полотна на рулоні (`CalculateResponse.roll`).
- `model/` для калькулятора: `plan.ts` (`respond` — відповідь калькулятора), `change.ts` (правила зміни полів: матеріал, аркуш, скріплення, сторінки, вставки), `requirements.ts` (вимоги до макета), `scheme.ts` (геометрія схеми виробу).
- Опції груп (`NomGroup.options`): параметри й показ на схемі (точка, лінія, кути); у виробі `WorkGroup.options` {увімкнені параметри, типове, відступ для точки}, `repeatable` — кілька рядків. Ціни не змінюють.
- Журнал (`ConstructorListPage.tsx`): перемикач «Калькулятор» = стан; увімкнення з помилками — тост «Відкрити» → `?validate=1`. Збереження увімкненого виробу з помилками переводить його у «Вимкнено» (рішення 24.12.2026).
- Рушій `lib/calculation` рахує і в моках (preview, перевірка), і в UI (синтаксис без запиту). Цей самий код має виконувати бекенд калькулятора.
- Дизайн: docs/admin-design/specs/16-cnst.md, 16-cnst-formulas.md, 16-cnst-vectors.json, 16-cnst-desktop.md, screens/Cnst-*, Help-Constructor.

## Product Designer module (28.12.2026)
- Власний редактор на SVG (координати в мм) + canvas для растру й превʼю; без Fabric.js. Шрифти — npm-пакети @fontsource + додані в налаштуваннях. Lazy-чанк.
- Листові вироби й наліпки (30.12): `DesignScene` `sheet` (форма й розмір із калькулятора, вильоти, безпечне поле, `itemGap`, `cutLayer` — з «Тех. вимог»), сторони `sheetFront` / `sheetBack`; геометрія — `model/blank.ts`; наліпка стікерпака — `ImageObject.cut {shape, radius}`; помилки `bleed`, `safe` (попередження), `gap`, `margin` (блокують). «Шаблон PDF» — `model/templatePdf.ts` (шари OCG, без бібліотек), `BlankParts.tsx`. Кілька комплектів — файлами, без редактора. Без макета з редактора готовий PDF вантажиться як раніше.
- Вироби — `DesignScene`: `shirt | cup | canvas | sheet`. Кожна сторона — `SideGeometry`: `field` (де можна друкувати: футболка — лекало мінус 1 см від шва, чашка — розгортка, полотно — лице із загином), `limit` (найбільше одне нанесення за обладнанням, у будь-якому повороті).
- Нанесення: обʼєкти ближче `joinMm` (50 мм) — одне, `placeId` / `placeName` («Перед 2»). `designPlaces` → `values.places[]` {key, width, height, top, dx}; `null` = файли без редактора (кілька комплектів полотна). `designOutdated` — розмір виробу змінено після дизайну.
- `Designer.tsx` — вхід (site / admin); `SiteDesigner.tsx`, `CheckScreen.tsx`, `AdminDesigner.tsx`, `ZonePanel.tsx` (поле друку в конструкторі), `Stage.tsx` + `Art.tsx`, `GarmentLayer.tsx`, `DesignView3D.tsx`, `panels.tsx`, `FileDialog.tsx`, `useDesigner.ts`, `useSheet.ts`, `render.ts`, `finish.ts`, `SideLayouts.tsx`.
- `SettingsPage.tsx` — `/system/settings/designer`: шрифти, кольори, якість, файли; вкладки розділу — `features/system/SettingsTabs.tsx`.
- `constructor/view/DesignPicture.tsx` — малюнок виробу з дизайном у калькуляторі.
- `values.design` = {id, previews, layouts[{key, files[], extras, composed}], …}; оригінали не змінюються. У замовленні `OrderItemFiles`; назви дає сервер (`mocks/layoutNames.ts`): `O-0943_1_Перед_logo.pdf`.
- Дизайн: docs/admin-design/specs/27-designer.md, screens/Pd-*.

## Modules (29.12.2026)
- Модуль — сервіс або програма, що додає кнопки у розділи. Ядро (замовлення, клієнти, номенклатура, конструктор, склад, каса, договори, друк) не вимикається.
- `features/modules/contract.ts` — правило реалізації: поле `type` визначає інтерфейс модуля (`PaymentModule`, `FiscalModule`, `BankFeedModule`, `DeliveryModule`, `ChannelModule`, `DocumentsModule`, `AiModule`, `FileModule`, `ImportModule`, `SignInModule`; разом `SystemModule`) і його функції (`ModuleFunctions`, виконує сервер, ще не реалізовано). `ModuleImpact` — що зникне й лишиться. Новий сервіс: id у `ServiceModuleId`, текст у `mocks/data/serviceModules.ts`, картка в `ModulesPage.tsx`.
- `api.ts`: `useModuleOn()` → `(id) => boolean` — єдина перевірка для кнопок у розділах (доки не завантажено — `true`), `usePayModuleOn()` — способи оплати. Перевіряють: оплата, фіскалізація, ТТН, чати, ШІ, розпізнавання накладних, Вчасно.ЕДО, вхід.
- Сторінка: `ModulesPage.tsx` (список і картка), `MoneyCards`, `DeliveryCard`, `ChannelCard`, `AiCard`, `KeyCards` (SMS, Google, ЕДО), `ProgramCard`, `SwitchOff`. `ModuleBar` — місце кнопок «Зберегти» й «Скасувати», картка віддає їх через портал. `types.ts` — програма обробки файлів (`FileProgram`, параметри з типами, `defaultsOf`).
- Моки: `mocks/moduleStore.ts` (стан, наслідки, залежності), `mocks/settingsStore.ts` (`switchedOff`, `keyedOn`; localStorage `xprnt-mock-settings`, з ключа лише останні 4 знаки), `mocks/handlers/modules.ts`, `mocks/data/modules.ts`, `mocks/drawDots.ts`. Тестові адреси програм: порти 8090–8094. Тести: `mocks/__tests__/modules.test.ts`.
- Справжній сервер (`VITE_REAL_API=people,modules,settings`): `mocks/bridge.ts`. `SERVER_MODULES` (SMS, Google, Вчасно.ЕДО, ШІ, а з `money` ще й `MONEY_MODULES`, з `delivery` — Нова Пошта, з `chats` — `CHAT_MODULES`) і програми відповідає order-service, решту модулів — моки; відповіді сервера повторюються в сховищах моків, тому тестові замовлення й чати слухаються справжніх вимикачів, межі знижки й текстів. Описи модулів однакові з `order-service/src/panel_default.json` (`bridge.test.ts`). Налаштування ШІ — `GET/PUT /modules/ai/settings`.
- Вхід через Google: `/auth/google/callback` → `features/auth/GooglePage.tsx`.
- Вимкнено: нових дій немає, створене видно, надіслані раніше оплати зараховуються. Вчасно.Касу не вимкнути з відкритою зміною. Нова Пошта вимкнена — номер ТТН вписують вручну (`OrderDelivery.manual`). «Не відповідає» кнопок не ховає, адміністратор отримує сповіщення `module`.
- Дизайн: docs/admin-design/specs/46-modules.md, screens/Mod-*.

## Garments module (28.12.2026)
- Лекало (`types.ts`) = група номенклатури + «Модель» і «Стать» + горловина, силует + мірки на кожен розмір, мм. Кольори — з номенклатури, одне лекало для всіх.
- `model/shirt.ts` — контур із мірок; `model/mesh.ts` — сітка 3D з того самого контуру (коло тулуба = 2 × ширина, тому друк має той самий розмір); `model/template.ts` — `MEASURES` (межі, крок), пошук лекала для позиції (`templateFor`, `shapeFor`), перевірки.
- `ShirtArt.tsx` (тканина, тіні, складки), `MeasuredShirt.tsx` (розмірні лінії), `viewer.ts` + `Shirt3D.tsx` (WebGL без бібліотек; `has3d()`), `GarmentListPage.tsx`, `GarmentEditPage.tsx`; перемикач «Вироби · Лекала» — `features/constructor/ConstructorTabs.tsx`.
- Фото моделі: `photos.front/back` у лекалі. `model/photo.ts` — мітки, масштаб, підгін під мірки (`photoWarp`), мітки нового фото (`guessMarks`, `fillMarks`); `photoRenderer.ts` — один прихований WebGL на сторінку, колір і тіні, кеш картинок; `ShirtView.tsx` — фото або `ShirtArt`, всюди використовувати його; `PhotoMarks.tsx` — мітки мишею й стрілками; `preparePhoto.ts` — файл → без фону, обрізаний, webp. Файл моделі Legacy: `mocks/assets/legacy-front.webp`.
- `model/outline.ts`: `seamOutline` (лінія швів і згинів, з фото або малюнка), `inset`, `insideField` — основа поля друку; `shirtExtent`, `thumbView` — рамка малюнка.
- `syncWithPhoto`: плечі й глибина горла беруться з фото переду; `columnsOf` — які колонки показує таблиця. Приталений силует має `waist`, `hem`.
- Немає лекала або розміру — стандартна футболка, відступів від країв не показуємо (`measured: false`).
- Точки: `photos.<side>.placed` (`hand` / `file`; немає поля — усі вручну), `points` — координати у відсотках до появи фото. `placeByHand`, `placeFromFile`, `pointsOf` у `model/photo.ts`; `PointsState.tsx` — «Перед 9 з 9».
- Імпорт: `import/model.ts` (рядки файлів → `Draft` → `check` зі станами new / update / same / error), `GarmentImportPage`, `CheckStep`, `ReportStep`.
- У групі номенклатури: `garmentLinks` (пари «модель + стать» із позицій, чого бракує) → `features/nomenclature/GroupGarments.tsx`, `useGroupGarments.ts`; лише перегляд, привʼязка живе в лекалі. `newGarmentQuery` / `linkFromQuery` — заповнена привʼязка нового лекала.
- Дизайн: docs/admin-design/specs/28-garments.md, screens/Tpl-*, Pd-Shirt-3D.

## Import (28.12.2026)
- `features/import/`: `file.ts` — `openFile` (CSV: кодування й роздільник визначаються самі; XLSX: усі аркуші, без бібліотек; до 20 МБ), `withCsv`, `withSheet`, `toCsv`; `columns.ts` — `guessMapping`, `missingFields`, `records`, памʼять відповідності (localStorage `xprnt.import.columns`); `ImportSteps`, `FilesCard`, `ColumnsStep`, `PlainSelect` — екрани кроків.
- Розділ дає перелік полів (`ImportField`: назва, псевдоніми, обовʼязковість) і власні кроки «Перевірка» та «Звіт». Зразок — `features/garments/import/`.

## Base configuration import (01.01.2027)

`/system/settings/import-config` (admin), spec 50. `features/base-config/`: `format.ts` — txt з CSV-розділами; `run.ts` — перевірка (`dry`) й імпорт тими самими запитами, що й форми, лише додає нове; калькулятори — через `constructor/transfer`. Нових адрес на сервері немає.

## BAF import (28.12.2026)
- `features/baf/`: `fields.ts` (поля й псевдоніми колонок, `guessKind`), `values.ts` (розбір сум, дат, телефонів, розмірів, пачок), `model.ts` (`draftsOf` → `checkAll` → `bodyOf`), `checks.tsx` і `CheckCard.tsx` (віртуалізована таблиця), `job.ts` (фонове завдання, стор поза сторінкою), `JobCard`, `JobToasts` (тост, коли імпорт завершився в іншому розділі), `NewGroupDialog` (група номенклатури під час перевірки), `BafImportPage`, `BafOrderPage`, `OpenOrders`. Той самий імпорт приймає власну таблицю номенклатури: колонки `shortName`, `group`, `width`, `height`, `rollLength`, `description`; рядок без коду впізнається за артикулом, далі за назвою (spec 39).
- Запис — `mocks/bafStore.ts`: упізнавання за кодом BAF, далі за ЄДРПОУ й телефоном; змінене вручну не перезаписується. Старі замовлення — `db.bafOrders`, окремо від `db.orders`.
- Перетворення: `features/order-new/baf.ts`. `Order.baf.paid` рахується як отримане без чека, каси й ліміту доходу.
- Обмеження: великий імпорт переповнює localStorage моків і тримається до перезавантаження; номенклатура — завжди до перезавантаження.
- Повернення грошей, сплачених у BAF: `returnOrder` у moneyStore, записи в `Order.baf.refunds`; чек повернення має `Receipt.baf` і не входить у «Фіскалізовано» замовлення.
- Крок 2: «Переглянути зміни» (`PreviewDialog`, сухий прогін на сервері) → «Імпортувати». Крок 1: `ImportsCard` — минулі імпорти й «Скасувати імпорт».
- Дизайн: docs/admin-design/specs/39-baf-import.md, screens/Baf-*.

## Stock module (28.12.2026)

- `mocks/stockStore.ts` — усі правила: залишок = документи; резерв з «Очікує» до «Готово»; `settle()` списує замовлення у «Готово» і повертає, коли його відкочено; проведення й скасування документів, рулони, переоблік, переміщення.
- Ключ залишку `itemId:sizeId`; кожна філія має свій залишок (`branchId`), матеріал замовлення списується у `production_branch_id`. Рулон має `branchId`.
- Переоблік: має бути = облік − надруковане, але ще не «Готово»; проведення додає різницю, непораховане не чіпає.
- Припущення й відмінності від макетів: `docs/admin-design/specs/44-stock.md`. Поля компанії в документах немає навмисно.
- Розпізнавання документа: `draftFromScan` робить лише чернетку, `mergeReceipt` доповнює чернетку з рахунку, `stockState.aliases` памʼятає назви постачальника після проведення; перерахунок одиниць і ПДВ — `fromScan` у `model.ts`. Модель не підключено, приклади в `mocks/data/stockScan.ts`.
- Норми витрат позиції замовлення: `Item.consumption` (`features/calculator/orderItem.ts`), береться перший розмір або ширина.

## Merged orders module (28.12.2026)
- Справжній сервер (`orders`): order-service `services/merged.py`; `invoice.problem` — чому рахунок не надіслано, `payments[].fromBank`, `POST /:number/payments/:id/cancel` (лише на сервері).
- `mocks/mergedStore.ts` — усі правила чистими функціями (тести `mocks/__tests__/merged.test.ts`): склад, автозбір замовлень за договором (`autoCollect`), рахунок, часткова оплата від найстаршого замовлення, стан і залишок. Має переїхати на бекенд.
- `features/merged/`: `MergedPage.tsx` (журнал), `MergedDocPage.tsx` (документ), `dialogs.tsx`, `MergedMega.tsx` (мегаменю «Оплата» в замовленні), `parts.tsx`, `model.ts`, `api.ts`.
- Друк зі зведеного: `PrintForms` у `parts.tsx` (меню кнопки й контекстне); ТТН і маркування відкривають пакет із `SuperOrder.orderNumbers`. `PrintDoc.superOrder` ховає власний рахунок замовлення.
- Звʼязок: `Order.super_order_id`; умова рахунку й строк — `billing` договору компанії (`types/clients.ts`). Стан «Оплачено» замовленню у зведеному руками не ставиться (`canMove`).
- Дизайн: docs/admin-design/specs/29-merged-orders.md, screens/Merged-*, Orders-Merge-Add, Order-Detail-Merged, Help-Merged.

## Products module (28.12.2026)
- `ProductsPage.tsx` (пошук за виробом або категорією, «Недавні», плитки за категоріями), `ProductCalcPage.tsx` (`CalcView` конструктора, audience `admin`, без макетів), `CartRail.tsx` (вкладка й панель «Кошик»), `copy.ts` (текст для клієнта в буфер).
- `cart.ts`: zustand persist `xprnt-cart`, `carts[userId]` = `OrderItem[]` з ціною на мить додавання. «Створити замовлення» → `startOrderWith`; рядки зникають з кошика після `POST /orders` (замовлення або розрахунок) за тими самими id.
- `features/calculator/MultiRunDialog.tsx` + `multiRun.ts`: вікно «Кілька тиражів» (замовлення й «Вироби»): тиражі з `multiRun.presets`, запит `/products/:id/calculate` на кожен (`calculationQuery`), текст для клієнта. У буклеті тираж — `sets`. У «Десктопі» конструктора — з `unsaved`: ціни незбереженого виробу (`draftOf`).
- `features/calculator/orderItem.ts`: `makeItem` (розрахунок → рядок) і `storedConfig` — спільні для калькулятора замовлення й «Виробів».
- Дизайн: docs/admin-design/specs/30-products.md, screens/Products-*, Help-Products.

## Production module (28.12.2026)
- `features/production/model/`: `calendar.ts` (робочі вікна людини: графік, зміни, відсутність, інша робота з дорогою), `plan.ts` (планувальник: порядок замовлень, вибір людини й машини, обід, перенесення на наступний день; `ready` — найближчий час готовності), `shifts.ts` («Розподілити порівну»). Чисті функції без React.
- Операції виробу — `OrderItem.work` (з `CalculateResponse.work`): вид, операція, обсяг, відлежування. Час = підготовка + обсяг / швидкість, угору до 10 хв.
- З `orders` графік рахує `order-service/src/services/plan.py`, перенесений із `plan.ts`: зміна правил іде в обидва місця (`tests/data/plan_vectors.json`).
- «Операції й норми»: для робіт номенклатури (ламінація тощо) машину вибирають у колонці «Машина» (`machineId`).
- `mocks/production.ts` збирає операції із замовлень у роботі й норм (`db.workNorms`); перелік операцій виводиться з номенклатури й обладнання.
- UI: `Timeline.tsx` (стрічка дня, тиждень), `SchedulePage.tsx`, `TaskCard.tsx`, `SettingsDialog.tsx`; `features/employees/*`. Віджет дашборда бере ті самі компоненти.
- `DeadlineMega` питає `POST /production/ready`; у новому замовленні дедлайн ставиться сам, доки менеджер не вибере свій.
- Дизайн: docs/admin-design/specs/08-rsch.md, 31-employees.md, screens/Report-Schedule*, Emp-*.

## Chats module (28.12.2026)
- Одна розмова = один клієнт у всіх каналах. `SentPanel.tsx` — медіа, файли й посилання розмови з переходом до повідомлення (`attachments`); «Написати клієнту» пропонує канал останнього звʼязку (`offeredChannel`). Стрічка спільна для всіх каналів, над нею вибір одного каналу (`feedChannel`). `features/chats/rules.ts` — правила каналів (вікно відповіді, шаблони, робочі хвилини), `view.ts` — тексти станів, `parts.tsx` — спільні частини.
- Справжній сервер (`VITE_REAL_API=people,clients,catalog,products,orders,modules,settings,chats`): `/chats`, `/notifications`, лічильник у меню (`orderBridge`) і канали в «Модулях» відповідає order-service; працюють Telegram і пошта, решта каналів — `supported: false`. `/outbox` (автоматичні повідомлення) справжній уже з `orders`. Файли спершу йдуть у POST /chats/files (`uploadChatFile`). ШІ в чатах на сервері порожній.
- Файли у внутрішніх розмовах: `RoomMessage.file`, `OrderComment.file`; кнопка й плитка `AttachButton`, `PickedFile` у `chats/parts.tsx`, спільні з клієнтськими чатами й `order-doc/CommentsSheet.tsx` (відкривається сам, якщо в замовленні є повідомлення). «Додати» виріб — у `MegaMenu` (`onAdd`), панель відкриває `ItemsCard` через `ref.add()`. Моки зберігають лише назву й розмір.
- Моки: `mocks/chatModel.ts` (доступ, збіги, привʼязка, злиття, вхідне повідомлення), `mocks/chatStore.ts` — окремий ключ localStorage `xprnt-mock-chats`, `db` VERSION не чіпає; `mocks/data/chats.ts` — початкові дані.
- Повідомлення обговорення замовлення = коментар замовлення (`order:<номер>`). Згадка `@Імʼя` → дзвіночок (`notifyMentions`).
- ШІ: `features/chats/aiTypes.ts` (контракт), `ai.ts` (`topicOf`, `compareForm`), `AiParts.tsx` (пропозиція, підсумок, діалоги). Моки: `mocks/data/chatAi.ts` — приклади відповідей моделі, `mocks/aiModel.ts` — автовідповідь після тиші, перевірка форми замовлення, ціна з калькулятора. Модель змінна (`settings.ai.model`), справжньої немає; ціну й строк модель не вигадує.
- Події за ролями — `settings.events`; `new_order` вимкнено для всіх (рішення Володимира 27.12.2026).
- Демо: меню профілю → «Повідомлення від клієнта». Справжніх каналів немає; контракт API вигаданий.
- Дизайн: docs/admin-design/specs/10-notif.md, screens/Chat-*.

## Перехід із моків на бекенд (29.12.2026)
- `lib/env.ts`: `USE_MOCKS`, `REAL_PEOPLE`, `REAL_CLIENTS`, `REAL_MODULES`, `REAL_SETTINGS`, `REAL_CATALOG`, `REAL_PRODUCTS`, `REAL_ORDERS`, `REAL_MONEY`, `REAL_DELIVERY`, `REAL_CHATS`, `REAL_LAYOUTS`, `SAMPLE_CLIENTS`, `CHAT_CLIENTS`, `SAMPLE_PRODUCTS`, `ORDER_CLIENTS`. З `orders` (разом із `people`, `clients`, `catalog`, `products`) «Замовлення», оплата вручну, рахунок та інші форми замовлення, `/references/{organizations,branches,delivery-types,payment-types}` і лічильник у меню (`orderBridge`) працюють із сервером; файли макетів і коментарів ідуть у `POST /orders/files` (`uploadOrderFile`). Префлайт і спуск для справжніх замовлень показуються лише зі словом `layouts`; «Склад» і списання матеріалу відповідає order-service, вигадані приклади в «Розпізнати документ» сховані; «Графік робіт», «Операції й норми» й «Найближчий час готовності» відповідає order-service. Із `delivery` (разом з `orders`, `modules`) ТТН, маркування, «Модулі → Нова Пошта» й довідники Нової Пошти відповідає order-service. З `chats` (разом з `orders`, `modules`, `settings`) чати, дзвіночок і канали відповідає order-service. «Договори» з офертою, «Зведені замовлення» й акт звірки теж ідуть із `orders`: на них тримається робота без передоплати. З `money` (працює лише разом з `orders` і `modules`) «Каса», «Банк», чеки, повернення, друк чека, посилання на оплату й модулі Вчасно.Каса, LiqPay, Monopay, Термінал, виписки банків (`MONEY_MODULES` у `mocks/bridge.ts`) працюють із сервером. З `products` (разом із `people`, `catalog`) «Конструктор виробів», «Вироби» й калькулятор замовлення беруть вироби й ціни із сервера; зразкові вироби `pr-NNN` і «Лекала» відповідають під `/__demo` (`isSampleProduct`). Формули в браузері лишаються для зразкових розділів. З `clients` (разом із `people`) «Клієнти» працюють із сервером; чати (а замовлення — без `orders`) беруть тестових клієнтів за адресою `/__demo/contacts…` (`mocks/browser.ts`), пошук у ЄДР вимкнений, договір і акт звірки в картці — без `orders`. `VITE_REAL_API=people,catalog` прибирає ще й моки номенклатури, обладнання, курсів валют і довідників; калькулятор і конструктор лишаються на зразках, «Склад» — до `orders`. Без «Фінансові дані» сервер віддає `null` замість собівартості й множників, у номенклатурі пише лише адміністратор (`features/nomenclature/access.ts`). `VITE_REAL_API=people` прибирає моки входу, профілю, працівників (крім `/work-ops`, він іде разом з `orders`), філій, компаній і прав (`/references/*` ідуть разом з `orders`): `mocks/real.ts`, `withoutReal`; решта відповідає MSW як демо-користувач тієї ж ролі (`roleOfJwt`).
- У цьому режимі `lib/clock.ts` іде за справжнім часом, а в «Демо» немає ролей і другої філії. Зміни у «Філіях» не доходять до розділів, які ще на моках.
- `lib/api.ts`: на 401 один раз оновлює токен (`renew`, один на всі запити) і повторює запит, інакше «Сесія завершилась».
- Права: `/users/me` віддає `rights` (лише відмінності ролі), `applyRights` (`lib/permissions.ts`) міняє `NAV_ACCESS`, `CAPABILITIES`, `WIDGET_RIGHTS` для поточної людини; стандартні — `DEFAULT_ACCESS`, `DEFAULT_CAPABILITIES`. `permissions.test.ts` звіряє їх із `order-service/src/rights_default.json`.
- `mocks/access.ts` — та сама логіка входу для прототипу. Тести: `mocks/__tests__/access.test.ts`.
- `lib/copy.ts`: `copyLater` — копіювання тексту, який ще готує сервер (Safari).
- `lib/lanAddress.ts`: коли панель відкрито за IP у локальній мережі (http), повертає `crypto.randomUUID` і `navigator.clipboard.writeText`; `main.tsx` імпортує його першим.

## Companies and branches module (28.12.2026)
- `features/companies/model.ts` (чисті функції): `takes`, `defaultCompany`, `companyFor` — хто приймає вибраний спосіб оплати (`retail`: готівка, термінал, онлайн; без нього лише рахунок); `limitLeft`, `limitState`, `otherIncome` — залишок річного ліміту, менеджер бачить лише попередження; `incomeLimit` — річний ліміт з мінімальної зарплати, новий рік додається в `MIN_WAGE`; контрольні цифри ЄДРПОУ, РНОКПП, IBAN; `missing` — чого бракує для рахунка.
- Оплата замовлення (`PaymentMega`) бере платника (`Payer.tax`) з картки компанії клієнта; `organizationId: null` = запропонована компанія. Попередження не блокує.
- Не плутати: `/companies` — компанії клієнтів, `/own-companies` — свої.
- Робочі години — лише у філії з цехом (`db.workshop()`); «Налаштування розрахунку» й планувальник читають і пишуть їх там же.
- Підключення каси, LiqPay, Monopay і виписок посилаються на id компанії (розділ «Каса і Банк»); у картці поки «Не підключено».
- Дизайн: docs/admin-design/specs/32-companies-branches.md, screens/Comp-*, Branch-*.

## Split by branches module (28.12.2026)
- `features/branches/scope.ts` — `useBranchScope()` (список, вибір, `home`, `showBranch`, `nameOf`) і `chooseBranch`; вибір у шапці — `BranchSwitch`. Клієнт додає `X-Branch-Id` до кожного запиту. Поки доступна одна філія, вибору й колонок «Філія» немає.
- `mocks/branchScope.ts` — доступ на «сервері»: `scopeOf(ctx)`, `oneBranch`, `visibleBranches(user)`, `visibleOrder`, `foreignOrder`, `branchShare`. `handle()` у `handlers/utils.ts` відмовляє (403) у зміні чужого замовлення; `OrderDoc.view_only` вмикає перегляд.
- Замовлення: `branch_id` приймає й видає, `production_branch_id` виготовляє (графік, префлайт, імпозинг ідуть за нею). Вибір — `components/order/requisites/BranchMega.tsx`; немає машини — 422; після чека або ТТН `branch_id` не змінюється.
- Каса = `Till {companyId, branchId}`, `settings.registers[registerKey(till)]`; «Оплата» працює в одній філії.
- `mocks/production.ts` планує кожну філію окремо: лише її люди (філія дня зміни) й машини. Працівник: `branchId`, `extraBranchIds`; машина: `branchId`.
- `mocks/demoBranch.ts` — друга філія-приклад «Оболонь» («Профіль» → «Демо»), вмикається й прибирається.
- Права: ключ `branches_all:<роль>`; без нього діє `seesAllByDefault` (адміністратор і менеджер бачать усі філії). Фільтр журналу «Філія»: `branch`, `production`. Спільне для філій: клієнти, чати, номенклатура, зведені замовлення.
- Тести: `mocks/__tests__/branches.test.ts`, `branchOrders.test.ts`. Дизайн: docs/admin-design/specs/42-branches-split.md, screens/Br-*.

## Cash and bank module

- `mocks/moneyStore.ts` — усі правила без HTTP: оплата, чек, повернення, зміна, рознесення. Система й людина йдуть через ті самі функції (`Actor.manual`), тому ручна дія не створює другої оплати чи чека. Тести: `mocks/__tests__/money.test.ts`.
- Стан оплати й стан замовлення рахуються з оплат (`refresh`). Стан «Оплачено», вибраний вручну в журналі, створює оплату на залишок (`payByStatus`).
- Кожна форма має ключ (`useFormKey`) — повторний запит повертає вже створений документ.
- Передоплата 100 %: частинами платять лише платники з договором (не офертою). Менший переказ без договору лишається в «Нерозпізнаних», рознести його може людина. `card` — «Термінал» (застосунок monobank, із системою не звʼязаний).
- Оплати й чеки замовлення: `GET /orders/:ref/money` → `OrderMoney` (`due`, `received`, `fiscalized`, `missing`).
- Повернення — лише на підставі замовлення: `orderReturn` (що ще можна повернути за виробами) і `returnOrder` (вироби й кількість; чек на кожен спосіб оплати). Діалог `features/money/ReturnDialog.tsx` `{ orderRef, onClose }`, сума — `returnSum` у `model.ts`, спільна для форми й моків.
- Виріб у поверненні має стан `made` (`madeState`: new, started, made; для скасованого — за `Order.canceled_from`). Спершу вибрано лише `new`; для `started` можна повернути `materials`, ₴ (`materialsMax`), запис `ReturnedLine.materials`.
- `POST /orders/:ref/pay-link` {method} → {url, method, amount, until}: кнопка «Посилання» в «Провести оплату».
- Друк чека 58 мм — `features/money/print.ts`: `offerPrint(receipt, change)` відкриває вікно `PrintOffer` (змонтоване в `AppLayout`), `printReceipt(id, change)` друкує одразу через `features/print-forms`. Після чека викликають `receiptDone` з `form.ts`.
- Рахунки компанії мають валюту (`currencyOf`, `withMains`, `byPreference` у `features/companies/model.ts`); виписку банку підключають вибором рахунків (`Connection.accounts`, `NewConnection.accounts` = «IBAN:валюта»); у «Банку» `foreignAmount` — сума у валюті, `amount` — гривневий еквівалент.
- Еквайринг: `Connection.account` — рахунок для виплат LiqPay і Monopay. Операцію-виплату впізнає `payoutService`, `payoutOf` збирає її оплати й комісію (`feeIn` читає «комісія 72,90» з призначення, інакше різниця), `gap` — розбіжність.
- Оплата зведеного лишається в `mergedStore`; нумерація НР- спільна.
- MOCK: `gateway` (оплати, сповіщення про які загубилось: W-2479, W-2491), `incoming` (операції наступного «Оновити виписку»). Каса ФОП Смолова в помилці 1019.
- `components/shared/FormDialog.tsx` — діалог із кнопкою дії, спільний зі зведеними.
- Дизайн: docs/admin-design/specs/33-cash-bank.md, screens/Cash-*, Bank-*.

## Settings module (28.12.2026)
- `features/settings/model.ts` (чисті функції): які форми на якому папері, змінні й перевірка текстів, межа знижки, курс із запасом, перевірка довідників. `SettingsShell` + `useDraft` — сторінка з «Зберегти» й запитом перед виходом; вкладки — `features/system/SettingsTabs.tsx`.
- Хто читає: `useReasons(key)` — причини у вікнах замовлення й повернення; `useDiscountLimits()` — `DiscountPopover` (нове замовлення) і `DiscountEdit` (калькулятор); `NotifyDialog` — текст із `/orders/:ref/message`.
- Моки: `mocks/officeStore.ts` (localStorage `xprnt-mock-office`) записує курс у `FX` і постачальників у `SUPPLIERS`; `mocks/orderMessages.ts` — текст і канал для замовлення; автоматичні повідомлення — `mocks/outbox.ts`.
- «Надіслати клієнту» (29.12): `features/order-send` (`sendBlock` — чому не можна), `GET / POST /orders/:ref/confirmation`, `POST …/confirmation/copied`; відправки — `db.orderSends`, `stateOf` впізнає змінене замовлення, `putInChat` кладе текст у розмову (`ChatMessage.confirm`). Подія `accepted` сама не йде. Посилання на оплату вигадане: `payText`.
- Автоматичні повідомлення (29.12): `autoMessage` кладе в `db.outbox` на 30 с (`HOLD`), `settleOutbox` надсилає строкові під час `GET /outbox` (плашка `features/order-send/AutoMessages` питає кожні 3 с), `POST /outbox {ids, action}`. `afterPaid` в orderDoc.ts: оплачене й прийняте замовлення → «В роботі» (`Order.auto_started`), далі повідомлення; скасоване проведення повертає його в «Очікує».
- Рахунок і видаткова (29.12): `mocks/orderDocs.ts` — чи є документи (лише безготівка, не зведене), дата (рахунок `created_at`, видаткова `ready_at`), стан, на якому створено форму (`IssuedForm.state` → `changed`), чи йде у Вчасно (`edoFor`). `GET /orders/:ref/documents`, `POST /orders/:ref/documents/:kind/send`. `autoDoc` у `mocks/outbox.ts`: канал `edo` — відлік 30 с, інакше стан `print` (плашка «Друкувати / Без друку»). Екран: `BankDocs` у `PaymentPaid.tsx`, попередження в `PrintDialog`.
- Строк у повідомленнях (29.12): `readyBySchedule` (`mocks/production.ts`) рахує найближчий час за графіком; `readyIfPaid` (`mocks/orderMessages.ts`) пише «за оплати протягом години» або «N робочих днів після оплати» (безготівка, довгі замовлення); `exactReady` (`handlers/orderDoc.ts`) після оплати ставить точний дедлайн.
- Умовне: назви принтерів, курс НБУ, другий сеанс у профілі, межа 20 %.
- Дизайн: docs/admin-design/specs/37-settings.md, screens/Set-*, Profile*.

## Contracts module (28.12.2026)
- `features/contracts/model.ts` — чисті правила: умови оплати, стан на дату, номер, складання тексту (`buildSheet`: `{змінна}` заповнює система, `[місце]` ще не вирішене), порівняння версій, заборонені слова «послуги», «роботи». `types.ts` — модель API.
- `mocks/contractStore.ts` — усі правила без HTTP (тести `mocks/__tests__/contracts.test.ts`): чернетка → надіслано → підписано, додаткові угоди, завершення, борг, оферта. Після надсилання текст заморожено (`frozen`).
- **`Company.contract` і `Contact.contract` пише лише `syncBuyer`**: умови, чинні сьогодні; без підпису там порожньо. Їх читають оплата, зведені замовлення, друковані форми. Руками не змінювати.
- Зведене: самі додаються замовлення за договором із рахунком за період або за сумою (`billing`); відстрочка й частини — ні. Нова компанія договору не отримує.
- Справжній сервер (`orders`): order-service `services/{contracts,offer,terms}.py`. Перші тексти й приклади для його тестів записує `features/contracts/serverTexts.test.ts` (WRITE=1); файли йдуть у `POST /contract-files` полем `file`; «Вчасно.ЕДО» сховано.
- `startBlock`: неоплачене замовлення не йде в роботу без договору або понад ліміт (адміністратор може понад ліміт). Те саме в груповій зміні стану.
- `parts.tsx` — `Paper` (аркуш, стилі `.ct` у `print-forms/sheets.css`), поля умов; друк — `printSheets` з формою `contract`.
- Спільне: `components/shared/HistorySheet.tsx` (хронологія документа поверх `HistoryPanel.tsx` — панель із подіями по днях, спільна для обладнання, зведених, виробів і договорів), `features/clients/ClientTabs.tsx` (вкладки «Клієнтів»).
- Тексти — чернетки, юрист їх не перевіряв. Повернення після початку виготовлення: оферта 8.2, договір 5.2; опубліковані в моках версії 2 і 3 цього пункту не мають. Числа в шаблоні договору (`filled`) вигадані, у чернетці оферти лишаються [дужки].
- Реквізити трьох компаній, e-mail і сайт — тестові (`mocks/data/companies.ts`, `isTestCompany`).
- Дизайн: docs/admin-design/specs/43-contracts-offer.md, screens/Contr-*, Offer-*, Help-Contracts.

## Shipments module (28.12.2026)
- `features/shipments/model.ts` (чисті функції): обмеження поштомата, перевірка форми, розрахункова вага, `editScope` (що можна змінити в якому стані), `recognize` (імітація ШІ регулярними виразами).
- Діалоги відкриває `useShipmentDialog` (`api.ts`), монтує `ShipmentDialogs` у документі замовлення й журналі.
- `mocks/shipmentStore.ts` — правила без HTTP: одна чинна ТТН на замовлення, один відправник для всіх замовлень (`defaults.senderId`, ФОП Власов), його ключ, `draftOf` — чим заповнити нову. Доки є ТТН, спосіб доставки не змінюється (409).
- `lib/code128.ts` і `Barcode` у `TtnLabel.tsx` — штрихкод ТТН, придатний і для наліпки замовлення.
- Накладеного платежу немає (рішення 28.12.2026).
- `SearchPick` (`fields.tsx`) шукає місто, точку й вулицю на сервері (`useDirectory`): у Києві понад 8 000 точок. `useRecognize` — текст клієнта з містами й точками довідника.
- Зі справжнім сервером (`REAL_DELIVERY`): маркування — PDF Нової Пошти в `MarkingDialog` (`api.blob`), `ShipmentView.scope` каже, чи можна ще змінювати, стан посилки й слова Нової Пошти в `NpTtnView`.
- MOCK: стани «Прибуло» й «у курʼєра» самі не виникають; маркування — приклад вигляду, не PDF Нової Пошти.
- Дизайн: docs/admin-design/specs/36-shipments.md, screens/Ttn-*.

## Print forms module (28.12.2026)
- Відкрити вікно: `openPrint(target)` з `features/print-forms/api.ts`; `PrintForms` змонтовано в `AppLayout`. Цілі: `orders` (форма й номери, можна кілька), `merged`, `client` (акт звірки), `receipt` (друк одразу).
- `model.ts` — чисті функції: сума словами, ціна з 2–5 знаками, назва товару без операцій, розбиття чек-листа на наліпки, підстава й призначення платежу. Тести: `mocks/__tests__/print.test.ts`.
- `sheets.tsx` + `sheets.css` (`?raw`): та сама розмітка в перегляді й на друку. `print.ts` кладе її в iframe з `@page` потрібного розміру, повторює копії, прибирає жовті `.pf-gap`.
- `mocks/printStore.ts` — реквізити, рядки (сума рядків = сума замовлення), акт звірки (дебет — видані замовлення, кредит — оплати), журнал форм: повторний друк того самого номера — той самий документ. Замовлення зведеного з рахунком належить компанії рахунку.
- Ролі без цін друкують лише маркування, суми й клієнт їм не приходять. Авто, водій і розмір наліпки памʼятаються в `xprnt-print-forms`.
- MOCK: «Завантажити PDF» відкриває системний друк; QR чека й назва ПРРО умовні. Кількість копій — `useCopies()` з /print-settings (також чек одразу й маркування ТТН); принтер вибирають у вікні браузера.
- Дизайн: docs/admin-design/specs/34-print-forms.md, screens/Print-*, Form-*.

## Nomenclature module (16.12.2026)
- Дані: папки (вкладені) → групи (множники 11 порогів 1…1000, округлення, одиниця, відлежування) → позиції (аркуш або рулон, залишок, ціни за порогами, режими друку, покриття, порізка).
- `pricing.ts`: ціна = ceil(costUah × mult / round) × round. `rollLayout.ts`: орієнтації A/B, поля, заправка, kRoll = L/(L−waste). `drying.ts` («Відлежування перед постобробкою», підпис `DRY_LABEL`, дані `dryHours`): пауза = max(відлежування матеріалу й покриттів).
- Машини й режими беруться з розділу «Обладнання» (`GET /equipment`); видів обладнання немає — «Друк» і «Порізка» пропонують усі машини; обовʼязкові й невимикні опції завжди увімкнені. Використання опцій у виробах — `mocks/products.ts` (`productModeUsage`).

## Equipment module (22.12.2026)
- Модель: машина без виду й групи; папки лише сортують журнал. Опції в порядку пріоритету (перша — за замовчуванням), кожна зі своєю собівартістю, 11 множниками й кроками, макс. довжиною (лише листовий носій), сторонами друку, мін. кількістю. Технічні межі: формат або ширина рулону, відступи, одиниці за довжиною аркуша. Амортизація: вартість ÷ ресурс.
- `pricing.ts`: ціна опції = ceil((собівартість × множник + амортизація) / крок) × крок; маржа = (ціна − собівартість − амортизація) / ціна. Кандидат на перенесення в calculator-service.
- Стан = тип останньої події (Поломка → Ремонт, Повернення в роботу → Працює); 409 на повтор. Поломку можна створити із замовлення: подія в хронології машини й замовлення, сповіщення адміну й менеджерам.
- `mocks/equipmentStore.ts` — єдине джерело машин; видалена опція чиститься з привʼязок груп і позицій (`removeOptionEverywhere`) і з виробів конструктора (`productsRemoveOption`).

## Fund distribution module (02.01.2027)
- `calc.ts`: pure `calculate(input)`, whole kopecks, no UI. The same function is `services/distribution.py` in order-service; both are tested on `order-service/tests/data/distribution_vectors.json`. Change both and the file together. The server counts again on save.
- `model.ts`: the new draft (`makeDraft`: copy of the last one, empty balances, loans +1, obligations due within 7 days), progress of an obligation (`standing`), ways out of a deficit (`waysOut`), text for the chat (`chatText`).
- A distribution keeps its own copy of partners, shares and accounts: changes in «Партнери й рахунки» do not touch the saved ones.
- `parts.tsx`: `FinanceTabs` (admin only, also on the report), `SumInput`, `PickOrNone`, `PayFields`.
- Until the first balance is typed the page shows no deficit, only «Введіть баланси рахунків».

## Known issues
| Location | Note |
|---|---|
| package-lock.json | Згенеровано з legacy-peer-deps (`.npmrc`); локальний `npm install` з цим прапорцем викидає peer `react-is` (потрібен recharts) — після зміни залежностей перевіряйте `npm run build` або оновлюйте lock з `--legacy-peer-deps=false` |
| src/features/auth | Справжній вхід і refresh працюють з `VITE_REAL_API=people`; без нього авторизація фейкова. Google і SMS працюють, коли їх підключено в «Модулях» |
| mocks | Більшість контрактів вигадані під екрани — потрібне погодження з бекендом (перелік для конструктора — README «products») |
| mocks (номенклатура, обладнання) | Стан у памʼяті сторінки: перезавантаження скидає зміни; файли й фото (зокрема фото виробів) — object URL, не зберігаються |
| features/calculator | ціна змінних даних ще не вирішена; старі рядки замовлень без `config` відкриваються з типовими значеннями |
| features/constructor | Режим «Мобільний» — неактивна кнопка; «Хронологія змін виробу» — заглушка; резерв позицій у моках = 0; умовні дані: висота й діаметр чашок, ціни футболок, плівки DTF і полотна, найбільший друк 350 × 450 мм |
| features/stock | На моках дані складу — до перезавантаження сторінки, з `orders` — на сервері; штрихкодів у позиціях немає; причини списання й переобліку сталі |
| features/designer | Без `VITE_REAL_API=…,layouts`: чернетки сервера й файли — до перезавантаження сторінки; видалення фону — мок для однотонного фону; прев'ю PDF — заглушка; після перезавантаження дизайн відновлюється з прев'ю; префлайт — мок (ловить лише порожнє зображення), «Повний звіт» — заглушка; файли для друку (рулон DTF, поштучно DTG) не створюються; висоти й діаметри чашок, загин полотна умовні; зміна розміру футболки після дизайну не перевіряється до відкриття редактора; модулі спрощені; схема в калькуляторі завжди біла; усі мірки лекал умовні; розгорнутий рукав — постійний контур, не з мірок; зовнішні модулі — лише тестові адреси |
| features/contracts | Файли живуть до перезавантаження сторінки; лист і Вчасно.ЕДО не підключено, PDF — через вікно друку; версія оферти замовлення виводиться з дати, у замовленні її немає; умови додаткової угоди після створення не редагуються, лише видалити й створити нову |
| features/merged | На моках «Надіслати» рахунок лише пишеться в хронологію; сповіщення про виконану умову й рознесення виписки банку немає; умови рахунку в демо-договорах умовні |
| features/equipment/orderMachines.ts | Вироби замовлення не зберігають машину; машини виробу вгадуються з тексту розрахунку |
| Deploy | Немає prod Dockerfile (build + nginx) і сервісу в docker-compose.prod.yml |
| features/settings | Програми друку немає: браузер сам принтер не вибирає, «Без вікна» неактивне; копії ще не підставляються у вікно друку. Автоматичні повідомлення не надсилаються, лише пишуться в хронологію |
| features/production | Норми часу умовні; початок і кінець операцій виводяться зі стану замовлення, у цеху їх не відмічають; людина вважається зайнятою весь час роботи машини |

## What is NOT implemented
Справжній бекенд для будь-якого екрана; WebSocket-сповіщення; кошик «Виробів» на сервері; режим «Мобільний» і редактор блоків калькулятора; файли для друку з редактора; вигляд калькулятора широкоформату.

## Ролі картки й права доступу (31.12.2026)
- Ролі картки (`CardRole`: client, employee, supplier) — у `types/clients.ts`; права доступу працівника (`Role[]`) — окреме: `User.roles`, `Employee.roles`.
- `lib/permissions.ts`: `rolesOf(user)`, `sortRoles`, `roleNames` («Допечатка, післядрук»), `applyRights` — обʼєднання прав записується під найвищою роллю, тому `NAV_ACCESS[role]` і `CAPABILITIES[role]` уже враховують усі права. Стани замовлення: `canTransition(roles[])`, `stateOptions(roles[])`.
- «Навчання» показує маршрути всіх прав людини.
- Збереження картки: спершу контакт, потім `saveWork` (працівник, уміння). Поки триває збереження, форма `inert`. Поля з `locked` сервер змінити не дасть.
- «Передати» операцію може будь-який працівник: `TaskCard` (на телефоні в `Sheet`), `PlanTask.moved` — хто, коли, від кого.
- Моки: `mocks/people.ts` (картки працівників і постачальників), `mocks/__tests__/people.test.ts`.
- Дизайн: docs/admin-design/specs/49-people-profile.md.
