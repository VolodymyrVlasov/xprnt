# Screens index — xprnt admin v2

Статус: **ready** — можна кодувати; **stub** — розділ кодується як заглушка (дизайн є, логіка/бекенд пізніше).

Розмір — розмір артборда на полотні (px). Help-* — довідка для користувача (джерело для GET /help/{route}).


## 01-login — Вхід і сесія (ready)

Логіка: [logic/01-login.md](logic/01-login.md)

| Файл | Назва на полотні | Розмір |
|---|---|---|
| [screens/01-login/Main.html](screens/01-login/Main.html) | Вхід | 1440×900 |
| [screens/01-login/Login-States.html](screens/01-login/Login-States.html) | Вхід — стани | 1760×900 |
| [screens/01-login/Session-Idle.html](screens/01-login/Session-Idle.html) | Сесія — «Ви ще тут?» (15 хв бездії) | 1440×900 |
| [screens/01-login/Session-Expired.html](screens/01-login/Session-Expired.html) | Сесія завершилась — повторний вхід | 1440×900 |
| [screens/01-login/Help-Login.html](screens/01-login/Help-Login.html) | Довідка · Вхід і сесія | 480×900 |

## 02-layout — Каркас: меню, шапка, глобальний пошук, довідка (ready)

Логіка: [logic/02-layout.md](logic/02-layout.md)

| Файл | Назва на полотні | Розмір |
|---|---|---|
| [screens/02-layout/Sidebars.html](screens/02-layout/Sidebars.html) | Sidebar — admin і prepress | 1440×1040 |
| [screens/02-layout/Search-Typing.html](screens/02-layout/Search-Typing.html) | Глобальний пошук — введення (до 3 символів) | 1440×1640 |
| [screens/02-layout/Command-Search.html](screens/02-layout/Command-Search.html) | Глобальний пошук — результати замість екрана | 1440×1240 |
| [screens/02-layout/Help-Layout.html](screens/02-layout/Help-Layout.html) | Довідка · Навігація, пошук і права панель | 480×1260 |

## 03-dashboard — Дашборд (stub)

Логіка: [logic/03-dashboard.md](logic/03-dashboard.md)

| Файл | Назва на полотні | Розмір |
|---|---|---|
| [screens/03-dashboard/Dashboard-Admin.html](screens/03-dashboard/Dashboard-Admin.html) | Дашборд admin — віджети | 1440×1640 |
| [screens/03-dashboard/Dashboard-Admin-Dark.html](screens/03-dashboard/Dashboard-Admin-Dark.html) | Дашборд admin — темна тема | 1440×1640 |
| [screens/03-dashboard/Dashboard-Customize.html](screens/03-dashboard/Dashboard-Customize.html) | Дашборд — режим налаштування | 1440×1640 |
| [screens/03-dashboard/Dashboard-Prepress.html](screens/03-dashboard/Dashboard-Prepress.html) | Дашборд працівника (prepress) — допоміжні віджети | 1440×1000 |
| [screens/03-dashboard/Help-Dashboard.html](screens/03-dashboard/Help-Dashboard.html) | Довідка · Дашборд | 480×1180 |

## 04-analytics — Аналітика й цех (звіт + віджет) (stub)

Логіка: [logic/04-analytics.md](logic/04-analytics.md)

| Файл | Назва на полотні | Розмір |
|---|---|---|
| [screens/04-analytics/Report-Finance.html](screens/04-analytics/Report-Finance.html) | Звіт — Фінанси | 1440×1180 |
| [screens/04-analytics/Widget-Finance.html](screens/04-analytics/Widget-Finance.html) | Віджет — Фінанси | 1240×520 |
| [screens/04-analytics/Report-Revenue.html](screens/04-analytics/Report-Revenue.html) | Звіт — Дохід по днях | 1440×1400 |
| [screens/04-analytics/Widget-Revenue.html](screens/04-analytics/Widget-Revenue.html) | Віджет — Дохід по днях | 820×560 |
| [screens/04-analytics/Report-Categories.html](screens/04-analytics/Report-Categories.html) | Звіт — Категорії й товари | 1440×1000 |
| [screens/04-analytics/Widget-Top.html](screens/04-analytics/Widget-Top.html) | Віджет — Топ-5 категорій | 920×520 |
| [screens/04-analytics/Report-Channels.html](screens/04-analytics/Report-Channels.html) | Звіт — Канали продажу | 1440×1180 |
| [screens/04-analytics/Widget-Channels.html](screens/04-analytics/Widget-Channels.html) | Віджет — Канали продажу | 520×400 |
| [screens/04-analytics/Report-Schedule.html](screens/04-analytics/Report-Schedule.html) | Цех — Графік робіт | 1440×1180 |
| [screens/04-analytics/Widget-Schedule.html](screens/04-analytics/Widget-Schedule.html) | Віджет — Графік виробництва | 1240×520 |
| [screens/04-analytics/Help-Analytics.html](screens/04-analytics/Help-Analytics.html) | Довідка · Аналітика | 480×860 |

## 05-orders-journal — Журнал замовлень + права панель (ready)

Логіка: [logic/05-orders-journal.md](logic/05-orders-journal.md)

| Файл | Назва на полотні | Розмір |
|---|---|---|
| [screens/05-orders-journal/Orders-Table.html](screens/05-orders-journal/Orders-Table.html) | Замовлення — таблиця | 1440×900 |
| [screens/05-orders-journal/Orders-NoNew.html](screens/05-orders-journal/Orders-NoNew.html) | Замовлення — нових необроблених немає | 1440×900 |
| [screens/05-orders-journal/Orders-NewExpanded.html](screens/05-orders-journal/Orders-NewExpanded.html) | Замовлення — нові розгорнуто (більше 3) | 1440×900 |
| [screens/05-orders-journal/Orders-Panel.html](screens/05-orders-journal/Orders-Panel.html) | Замовлення — права панель відкрита | 1440×900 |
| [screens/05-orders-journal/OPanel-1-period.html](screens/05-orders-journal/OPanel-1-period.html) | Панель журналу · Період | 380×900 |
| [screens/05-orders-journal/OPanel-2-status.html](screens/05-orders-journal/OPanel-2-status.html) | Панель журналу · Статус | 380×900 |
| [screens/05-orders-journal/OPanel-3-people.html](screens/05-orders-journal/OPanel-3-people.html) | Панель журналу · Учасники | 380×900 |
| [screens/05-orders-journal/OPanel-4-sale.html](screens/05-orders-journal/OPanel-4-sale.html) | Панель журналу · Продаж | 380×900 |
| [screens/05-orders-journal/OPanel-5-settings.html](screens/05-orders-journal/OPanel-5-settings.html) | Панель журналу · Налаштування | 380×900 |
| [screens/05-orders-journal/Orders-Multi.html](screens/05-orders-journal/Orders-Multi.html) | Вибрано кілька → Групові дії (меню) | 1440×900 |
| [screens/05-orders-journal/Orders-Print.html](screens/05-orders-journal/Orders-Print.html) | Вибрано кілька → Друковані форми (меню) | 1440×900 |
| [screens/05-orders-journal/Orders-BulkStatus.html](screens/05-orders-journal/Orders-BulkStatus.html) | Групові дії → Змінити стан (підтвердження) | 1440×900 |
| [screens/05-orders-journal/Orders-Merge.html](screens/05-orders-journal/Orders-Merge.html) | Групові дії → Обʼєднати у зведене | 1440×900 |
| [screens/05-orders-journal/Orders-Merge-Busy.html](screens/05-orders-journal/Orders-Merge-Busy.html) | Обʼєднати у зведене — виконується (спінер) | 1440×900 |
| [screens/05-orders-journal/Orders-Comment.html](screens/05-orders-journal/Orders-Comment.html) | Групові дії → Додати коментар | 1440×900 |
| [screens/05-orders-journal/Orders-Busy.html](screens/05-orders-journal/Orders-Busy.html) | Довга дія — плашки зі спінером (змахування в трей) | 1440×900 |
| [screens/05-orders-journal/Orders-Busy-Tray.html](screens/05-orders-journal/Orders-Busy-Tray.html) | Довга дія — плашки згорнуто в боковий трей | 1440×900 |
| [screens/05-orders-journal/Orders-States.html](screens/05-orders-journal/Orders-States.html) | Замовлення — немає даних за фільтрами | 1440×900 |
| [screens/05-orders-journal/Orders-Loading.html](screens/05-orders-journal/Orders-Loading.html) | Замовлення — завантаження | 1440×900 |
| [screens/05-orders-journal/Orders-Error.html](screens/05-orders-journal/Orders-Error.html) | Замовлення — помилка завантаження | 1440×900 |
| [screens/05-orders-journal/Orders-Basis.html](screens/05-orders-journal/Orders-Basis.html) | Створити на підставі (меню, F9) | 1440×900 |
| [screens/05-orders-journal/Orders-Context.html](screens/05-orders-journal/Orders-Context.html) | Контекстне меню рядка (правий клік) | 1440×900 |
| [screens/05-orders-journal/Orders-Shortcuts.html](screens/05-orders-journal/Orders-Shortcuts.html) | Довідник гарячих клавіш (?) | 1440×900 |
| [screens/05-orders-journal/Help-Orders.html](screens/05-orders-journal/Help-Orders.html) | Довідка · Журнал замовлень | 480×2160 |

## 06-notifications — Сповіщення (ready)

Логіка: [logic/06-notifications.md](logic/06-notifications.md)

| Файл | Назва на полотні | Розмір |
|---|---|---|
| [screens/06-notifications/Notif-Toasts.html](screens/06-notifications/Notif-Toasts.html) | Сповіщення — спливаючі (внизу праворуч) | 1440×900 |
| [screens/06-notifications/Notif-Popover.html](screens/06-notifications/Notif-Popover.html) | Сповіщення — дзвіночок у шапці (popover) | 1440×900 |
| [screens/06-notifications/Notif-Page.html](screens/06-notifications/Notif-Page.html) | Сповіщення — сторінка-месенджер | 1440×900 |
| [screens/06-notifications/Help-Notif.html](screens/06-notifications/Help-Notif.html) | Довідка · Сповіщення | 480×900 |

## 07-related-history — Повʼязані документи, хронологія, звіти префлайту й імпозингу (ready)

Логіка: [logic/07-related-history.md](logic/07-related-history.md)

| Файл | Назва на полотні | Розмір |
|---|---|---|
| [screens/07-related-history/Order-Related.html](screens/07-related-history/Order-Related.html) | Замовлення → Повʼязані документи (дерево) | 1440×900 |
| [screens/07-related-history/Order-History.html](screens/07-related-history/Order-History.html) | Хронологія — створене клієнтом на сайті, завершено відвантаженням | 1440×900 |
| [screens/07-related-history/Order-History-Manager.html](screens/07-related-history/Order-History-Manager.html) | Хронологія — створене менеджером за запитом (Viber), завершено видачею | 1440×900 |
| [screens/07-related-history/Report-Preflight.html](screens/07-related-history/Report-Preflight.html) | Документ — Звіт префлайту (шаблон) | 1440×900 |
| [screens/07-related-history/Report-Imposition.html](screens/07-related-history/Report-Imposition.html) | Документ — Звіт імпозингу (шаблон) | 1440×900 |
| [screens/07-related-history/Help-Related.html](screens/07-related-history/Help-Related.html) | Довідка · Повʼязані документи | 480×1000 |
| [screens/07-related-history/Help-History.html](screens/07-related-history/Help-History.html) | Довідка · Хронологія змін | 480×1000 |

## 08-order-new — Нове замовлення (ready)

Логіка: [logic/08-order-new.md](logic/08-order-new.md)

| Файл | Назва на полотні | Розмір |
|---|---|---|
| [screens/08-order-new/Order-New.html](screens/08-order-new/Order-New.html) | Нове замовлення — виріб розгорнуто: макет не завантажено | 1440×900 |
| [screens/08-order-new/Order-New-Layout.html](screens/08-order-new/Order-New-Layout.html) | Нове замовлення — виріб з макетом | 1440×900 |
| [screens/08-order-new/Order-New-Missing.html](screens/08-order-new/Order-New-Missing.html) | Оформити → не заповнені поля (вибір у плашці) | 1440×900 |
| [screens/08-order-new/Order-New-Client.html](screens/08-order-new/Order-New-Client.html) | Нове замовлення → «Створити» клієнта | 1440×900 |
| [screens/08-order-new/Order-Quote.html](screens/08-order-new/Order-Quote.html) | Розрахунок → комерційна пропозиція | 1440×900 |
| [screens/08-order-new/Help-Order-New.html](screens/08-order-new/Help-Order-New.html) | Довідка · Нове замовлення і розрахунок | 480×1240 |

## 09-mega-menu — Мегаменю реквізитів: клієнт, оплата, доставка, дедлайн (ready)

Логіка: [logic/09-mega-menu.md](logic/09-mega-menu.md)

| Файл | Назва на полотні | Розмір |
|---|---|---|
| [screens/09-mega-menu/Order-New-Mega.html](screens/09-mega-menu/Order-New-Mega.html) | «Клієнт» · контакт, платник, документи | 1440×900 |
| [screens/09-mega-menu/Order-New-Mega-Edit.html](screens/09-mega-menu/Order-New-Mega-Edit.html) | «Клієнт» · пошук (іконка замінює вміст) | 1440×900 |
| [screens/09-mega-menu/Order-New-Mega-Pay.html](screens/09-mega-menu/Order-New-Mega-Pay.html) | «Оплата» · нове замовлення — вибір методу й організації | 1440×900 |
| [screens/09-mega-menu/Order-Detail-Pay.html](screens/09-mega-menu/Order-Detail-Pay.html) | «Оплата» · очікує оплати — фіскалізація / надходження | 1440×900 |
| [screens/09-mega-menu/Order-Detail-Paid.html](screens/09-mega-menu/Order-Detail-Paid.html) | «Оплата» · оплачено карткою — фіскальний чек | 1440×900 |
| [screens/09-mega-menu/Order-Detail-Paid-Bank.html](screens/09-mega-menu/Order-Detail-Paid-Bank.html) | «Оплата» · оплачено безготівкою — рахунок, накладна, Вчасно | 1440×900 |
| [screens/09-mega-menu/Order-Detail-Delivery-New.html](screens/09-mega-menu/Order-Detail-Delivery-New.html) | «Доставка» · створення ТТН: текст → ШІ-розпізнавання | 1440×900 |
| [screens/09-mega-menu/Order-Detail-Delivery.html](screens/09-mega-menu/Order-Detail-Delivery.html) | «Доставка» · Нова Пошта — ТТН, трекінг, маркування | 1440×900 |
| [screens/09-mega-menu/Order-Detail-Delivery-Pickup.html](screens/09-mega-menu/Order-Detail-Delivery-Pickup.html) | «Доставка» · самовивіз | 1440×900 |
| [screens/09-mega-menu/Order-Detail-Delivery-Taxi.html](screens/09-mega-menu/Order-Detail-Delivery-Taxi.html) | «Доставка» · таксі | 1440×900 |
| [screens/09-mega-menu/Order-New-Mega-Deadline.html](screens/09-mega-menu/Order-New-Mega-Deadline.html) | «Дедлайн» · календар, годинник, час виготовлення | 1440×900 |
| [screens/09-mega-menu/Order-Detail-Deadline-Overdue.html](screens/09-mega-menu/Order-Detail-Deadline-Overdue.html) | «Дедлайн» · прострочено | 1440×900 |

## 10-order-detail — Деталі замовлення (ready)

Логіка: [logic/10-order-detail.md](logic/10-order-detail.md)

| Файл | Назва на полотні | Розмір |
|---|---|---|
| [screens/10-order-detail/Order-Detail.html](screens/10-order-detail/Order-Detail.html) | Замовлення — деталі (документ) | 1440×900 |
| [screens/10-order-detail/Order-Detail-Chat.html](screens/10-order-detail/Order-Detail-Chat.html) | Вкладка «Коментарі» → чат замовлення | 1440×900 |
| [screens/10-order-detail/Order-Detail-State.html](screens/10-order-detail/Order-Detail-State.html) | Зміна стану: «Вперед» ▾ — вибір стану | 1440×900 |
| [screens/10-order-detail/Order-State-Back.html](screens/10-order-detail/Order-State-Back.html) | Пониження стану → причина й коментар | 1440×900 |
| [screens/10-order-detail/Order-Detail-Executor.html](screens/10-order-detail/Order-Detail-Executor.html) | Деталі для виконавця: без цін, «Готово» на виріб | 1440×900 |
| [screens/10-order-detail/Order-Ready-Notify.html](screens/10-order-detail/Order-Ready-Notify.html) | Стан «Готово» → повідомити клієнта | 1440×900 |
| [screens/10-order-detail/Order-Reprint-Dialog.html](screens/10-order-detail/Order-Reprint-Dialog.html) | Створити на підставі → Передрук (брак) | 1440×900 |
| [screens/10-order-detail/Order-Reprint.html](screens/10-order-detail/Order-Reprint.html) | Замовлення-передрук (позначка, сума 0) | 1440×900 |
| [screens/10-order-detail/Help-Order-Detail.html](screens/10-order-detail/Help-Order-Detail.html) | Довідка · Деталі замовлення | 480×1240 |

## 11-calculator — Калькулятор виробу (мегаменю «+ Додати») (ready)

Логіка: [logic/11-calculator.md](logic/11-calculator.md)

| Файл | Назва на полотні | Розмір |
|---|---|---|
| [screens/11-calculator/Calc-Pick.html](screens/11-calculator/Calc-Pick.html) | Калькулятор · ① вибір виробу | 1440×900 |
| [screens/11-calculator/Calc-Params.html](screens/11-calculator/Calc-Params.html) | Калькулятор · ② параметри й розрахунок | 1440×900 |
| [screens/11-calculator/Calc-Layout.html](screens/11-calculator/Calc-Layout.html) | Калькулятор · ③ макети + стиснутий префлайт | 1440×900 |
| [screens/11-calculator/Calc-Edit.html](screens/11-calculator/Calc-Edit.html) | Калькулятор · редагування позиції (одразу ②) | 1440×900 |
| [screens/11-calculator/Calc-Locked.html](screens/11-calculator/Calc-Locked.html) | Калькулятор · замовлення в роботі: файли заблоковано | 1440×900 |
| [screens/11-calculator/Help-Calc.html](screens/11-calculator/Help-Calc.html) | Довідка · Калькулятор виробу | 480×1240 |

## 12-constructor — Конструктор виробів (лише admin) (ready)

Логіка: [logic/12-constructor.md](logic/12-constructor.md)

| Файл | Назва на полотні | Розмір |
|---|---|---|
| [screens/12-constructor/Cnst-List.html](screens/12-constructor/Cnst-List.html) | Конструктор — журнал виробів | 1440×900 |
| [screens/12-constructor/Cnst-List-Filters.html](screens/12-constructor/Cnst-List-Filters.html) | Журнал виробів — правий сайдбар з фільтрами | 1440×900 |
| [screens/12-constructor/Cnst-Empty.html](screens/12-constructor/Cnst-Empty.html) | Конструктор — порожній журнал | 1440×900 |
| [screens/12-constructor/Cnst-New.html](screens/12-constructor/Cnst-New.html) | Конструктор — новий виріб: вибір шаблону | 1440×900 |
| [screens/12-constructor/Cnst-Params.html](screens/12-constructor/Cnst-Params.html) | Редактор виробу — параметри (перелік обраних значень) | 1440×900 |
| [screens/12-constructor/Cnst-P-Size.html](screens/12-constructor/Cnst-P-Size.html) | Параметр «Розмір»: поле вводу + часті розміри | 1440×900 |
| [screens/12-constructor/Cnst-P-Material.html](screens/12-constructor/Cnst-P-Material.html) | Параметр «Матеріал»: кілька груп, наявність | 1440×900 |
| [screens/12-constructor/Cnst-P-Print.html](screens/12-constructor/Cnst-P-Print.html) | Параметр «Технологія друку» + колірність з матеріалів | 1440×900 |
| [screens/12-constructor/Cnst-P-Post.html](screens/12-constructor/Cnst-P-Post.html) | Параметри «Порізка» (одна) і «Постобробка» (кілька) | 1440×900 |
| [screens/12-constructor/Cnst-Custom.html](screens/12-constructor/Cnst-Custom.html) | Редактор виробу — кастомізація | 1440×900 |
| [screens/12-constructor/Cnst-Tech.html](screens/12-constructor/Cnst-Tech.html) | Редактор виробу — тех. вимоги до макета й розрахунок | 1440×900 |
| [screens/12-constructor/Cnst-Validate.html](screens/12-constructor/Cnst-Validate.html) | Увімкнення калькулятора — помилки перевірки | 1440×900 |
| [screens/12-constructor/Help-Constructor.html](screens/12-constructor/Help-Constructor.html) | Довідка · Конструктор виробів | 480×1240 |

## 13-system — Система, ціни, права (ready)

Логіка: [logic/13-system.md](logic/13-system.md)

| Файл | Назва на полотні | Розмір |
|---|---|---|
| [screens/13-system/Admin-Purge.html](screens/13-system/Admin-Purge.html) | Система → Видалення обʼєктів | 1440×900 |
| [screens/13-system/Admin-Purge-Confirm.html](screens/13-system/Admin-Purge-Confirm.html) | Видалення обʼєктів — підтвердження | 1440×900 |
| [screens/13-system/Price.html](screens/13-system/Price.html) | Ціна товару | 1440×1020 |
| [screens/13-system/Price-NewSheet.html](screens/13-system/Price-NewSheet.html) | Ціна — нова ціна (Sheet) | 1440×1020 |
| [screens/13-system/Forbidden-Prepress.html](screens/13-system/Forbidden-Prepress.html) | ForbiddenState — prepress відкриває «Ціни» | 1440×820 |
| [screens/13-system/Permissions.html](screens/13-system/Permissions.html) | Налаштування → Права доступу | 1440×1380 |
| [screens/13-system/Help-Purge.html](screens/13-system/Help-Purge.html) | Довідка · Видалення обʼєктів | 480×760 |
