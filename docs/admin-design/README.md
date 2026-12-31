# xprnt admin v2 — дизайн-пакет

_Експорт з полотна «xprnt admin — адмін-панель» (Claude Design)_

**Пакет від 28.12.2026, xprnt.css v63** (основний пакет 07.12.2026 + номенклатура 16.12.2026 + обладнання 22.12.2026 + конструктор 23.12.2026 + калькулятори й опції груп 26.12.2026 + чашки, футболки, полотна й Product Designer, лекала футболок і 3D 27.12.2026, зведені замовлення, графік робіт і працівники, компанії та філії, чати 28.12.2026)

26.12.2026 експортовано лише борди калькуляторів (Calc-*, Cnst-Desk*), Cnst-P-Post*, Nom-Group-Options і Help-Calc. PNG решти бордів зняті з попередньою xprnt.css: картки й таблиці на них ще без правил v46. 27.12.2026 додано Cnst-Desk-Cup*, -Shirt*, -Canvas*, оновлено Help-Calc і Help-Constructor. Додано Pd-* (Product Designer для футболки, секції pd-*); екрани для чашок і полотен ще не намальовані. Макети через редактор менеджера: Pd-Admin-Shirt-File, -Low, Calc-Layout-Shirt, Order-Detail-Shirt (секція v50). Лекала футболок і 3D: Tpl-*, Pd-Shirt-3D, нова футболка в Pd-Shirt* і Pd-Zone (секція v51). Лекала в групі номенклатури: Nom-Group-Garments (секція v52). Мобільний режим і редактор блоків — у роботі, не реалізовувати за цим пакетом.

Джерело правди для фронтенду адмінки v2 (React + Vite + shadcn/ui + Tailwind, `services/admin-v2/`).

## Як користуватись

- `screens/*.html` — кожен екран окремою сторінкою (1440 px). Відкривається в браузері; стилі — `xprnt.css` (токени теми, компоненти). У `<head>` кожного файлу — коментар `SPEC` з повною логікою роботи екрана.
- `screens/*.png` — знімок того самого екрана (для швидкого перегляду й для агента).
- `specs/NN-<розділ>.md` — опис логіки розділу (ті самі SPEC, згруповані) + журнал змін розділу.
- `CHANGELOG.md` — журнал змін дизайну з 02.12.2026 (базова версія = перший прототип). Колонка «Для коду» — що змінити в реалізації.
- `xprnt.css` — довідка по стилях і токенах, а не готовий CSS для продакшену: компоненти реалізуються на shadcn/ui + Tailwind, візуально 1:1 з макетами.

Не реалізовувати: старий імпорт виробів із CSV (у пакет не включено). Імпорт лекал — розділ 28. Сторінка «Вироби» — розділ 30.

## Розділи й екрани

### 01. Вхід і сесія
Логіка: [specs/01-login.md](specs/01-login.md)  
[Main](screens/Main.html) · [Login-States](screens/Login-States.html) · [Session-Idle](screens/Session-Idle.html) · [Session-Expired](screens/Session-Expired.html) · [Help-Login](screens/Help-Login.html)

### 02. Лейаут: меню, шапка застосунку, глобальний пошук, довідка
Логіка: [specs/02-layout.md](specs/02-layout.md)  
[Sidebars](screens/Sidebars.html) · [Search-Typing](screens/Search-Typing.html) · [Command-Search](screens/Command-Search.html) · [Help-Layout](screens/Help-Layout.html)

### 03. Дашборд: віджети (аналітичні й допоміжні), налаштування, працівник
Логіка: [specs/03-dash.md](specs/03-dash.md)  
[Dashboard-Admin](screens/Dashboard-Admin.html) · [Dashboard-Admin-Dark](screens/Dashboard-Admin-Dark.html) · [Dashboard-Customize](screens/Dashboard-Customize.html) · [Dashboard-Prepress](screens/Dashboard-Prepress.html) · [Help-Dashboard](screens/Help-Dashboard.html)

### 04. Аналітика → Фінанси: звіт + віджет
Логіка: [specs/04-rfin.md](specs/04-rfin.md)  
[Report-Finance](screens/Report-Finance.html) · [Widget-Finance](screens/Widget-Finance.html) · [Help-Analytics](screens/Help-Analytics.html)

### 05. Аналітика → Дохід по днях: звіт + віджет
Логіка: [specs/05-rrev.md](specs/05-rrev.md)  
[Report-Revenue](screens/Report-Revenue.html) · [Widget-Revenue](screens/Widget-Revenue.html)

### 06. Аналітика → Категорії й товари: звіт + віджет
Логіка: [specs/06-rcat.md](specs/06-rcat.md)  
[Report-Categories](screens/Report-Categories.html) · [Widget-Top](screens/Widget-Top.html)

### 07. Аналітика → Канали продажу: звіт + віджет
Логіка: [specs/07-rch.md](specs/07-rch.md)  
[Report-Channels](screens/Report-Channels.html) · [Widget-Channels](screens/Widget-Channels.html)

### 08. Цех → Графік робіт: люди й обладнання, операція, тиждень, налаштування, віджет
Логіка: [specs/08-rsch.md](specs/08-rsch.md)  
[Report-Schedule](screens/Report-Schedule.html) · [Report-Schedule-Task](screens/Report-Schedule-Task.html) · [Report-Schedule-Machines](screens/Report-Schedule-Machines.html) · [Report-Schedule-Week](screens/Report-Schedule-Week.html) · [Report-Schedule-Settings](screens/Report-Schedule-Settings.html) · [Widget-Schedule](screens/Widget-Schedule.html) · [Help-Schedule](screens/Help-Schedule.html)

Реалізація: `services/admin-v2/src/features/production/`.

### 09. Замовлення — журнал: таблиця, панель, вибір кількох і групові дії, друк, порожньо, завантаження, довідка
Логіка: [specs/09-orders.md](specs/09-orders.md)  
[Orders-Table](screens/Orders-Table.html) · [Orders-Tab-Pending](screens/Orders-Tab-Pending.html) · [Orders-Tab-Add](screens/Orders-Tab-Add.html) · [Orders-Panel](screens/Orders-Panel.html) · [Orders-Multi](screens/Orders-Multi.html) · [Orders-Print](screens/Orders-Print.html) · [Orders-BulkStatus](screens/Orders-BulkStatus.html) · [Orders-Merge](screens/Orders-Merge.html) · [Orders-Merge-Busy](screens/Orders-Merge-Busy.html) · [Orders-Comment](screens/Orders-Comment.html) · [Orders-Busy](screens/Orders-Busy.html) · [Orders-Busy-Tray](screens/Orders-Busy-Tray.html) · [Orders-States](screens/Orders-States.html) · [Orders-Loading](screens/Orders-Loading.html) · [Orders-Error](screens/Orders-Error.html) · [Orders-Basis](screens/Orders-Basis.html) · [Orders-Basis-Equip](screens/Orders-Basis-Equip.html) · [Orders-Breakdown](screens/Orders-Breakdown.html) · [Orders-Context](screens/Orders-Context.html) · [Order-Send](screens/Order-Send.html) · [Order-Send-Repeat](screens/Order-Send-Repeat.html) · [Auto-Message](screens/Auto-Message.html) · [Auto-Message-States](screens/Auto-Message-States.html) · [Doc-Offer](screens/Doc-Offer.html) · [Doc-Offer-States](screens/Doc-Offer-States.html) · [Orders-Shortcuts](screens/Orders-Shortcuts.html) · [Help-Orders](screens/Help-Orders.html)

### 10. Чати: клієнти й колеги, дзвіночок, спливаючі
Логіка: [specs/10-notif.md](specs/10-notif.md)  
[Chat-AI-Draft](screens/Chat-AI-Draft.html) · [Chat-AI-Summary](screens/Chat-AI-Summary.html) · [Chat-AI-Auto](screens/Chat-AI-Auto.html) · [Chat-AI-Order](screens/Chat-AI-Order.html) · [Chat-AI-Form](screens/Chat-AI-Form.html) · [Chat-AI-Stop](screens/Chat-AI-Stop.html) · [Chat-AI-Requisites](screens/Chat-AI-Requisites.html) · [Chat-Set-AI](screens/Chat-Set-AI.html) · [Chat-Clients-New](screens/Chat-Clients-New.html) · [Chat-Clients-Window](screens/Chat-Clients-Window.html) · [Chat-Clients](screens/Chat-Clients.html) · [Chat-Internal](screens/Chat-Internal.html) · [Chat-Internal-Files](screens/Chat-Internal-Files.html) · [Chat-Link](screens/Chat-Link.html) · [Chat-Merge](screens/Chat-Merge.html) · [Chat-Set-Access](screens/Chat-Set-Access.html) · [Chat-Set-Channels](screens/Chat-Set-Channels.html) · [Chat-Set-Connect](screens/Chat-Set-Connect.html) · [Chat-Set-Events](screens/Chat-Set-Events.html) · [Chat-Set-Replies](screens/Chat-Set-Replies.html) · [Chat-Start](screens/Chat-Start.html) · [Chat-Workshop](screens/Chat-Workshop.html) · [Help-Chat](screens/Help-Chat.html) · [Notif-Popover](screens/Notif-Popover.html) · [Notif-Toasts](screens/Notif-Toasts.html)

### 11. Замовлення → Повʼязані документи, Хронологія змін, звіти префлайту й імпозингу
Логіка: [specs/11-odocs.md](specs/11-odocs.md)  
[Order-Related](screens/Order-Related.html) · [Help-Related](screens/Help-Related.html) · [Order-History](screens/Order-History.html) · [Order-History-Manager](screens/Order-History-Manager.html) · [Report-Preflight](screens/Report-Preflight.html) · [Report-Imposition](screens/Report-Imposition.html) · [Help-History](screens/Help-History.html)

### 12. Журнал замовлень → права панель: кожен розділ акордеону окремо
Логіка: [specs/12-opanel.md](specs/12-opanel.md)  
[OPanel-1-period](screens/OPanel-1-period.html) · [OPanel-2-status](screens/OPanel-2-status.html) · [OPanel-3-people](screens/OPanel-3-people.html) · [OPanel-4-sale](screens/OPanel-4-sale.html) · [OPanel-5-settings](screens/OPanel-5-settings.html)

### 13. Нове замовлення: форма, незаповнені поля, комерційна пропозиція
Логіка: [specs/13-create.md](specs/13-create.md)  
[Order-New](screens/Order-New.html) · [Order-New-Layout](screens/Order-New-Layout.html) · [Order-New-Missing](screens/Order-New-Missing.html) · [Order-Quote](screens/Order-Quote.html) · [Help-Order-New](screens/Help-Order-New.html)

### 14. Калькулятор виробу — мегаменю «Додати»: ① виріб → ② параметри → ③ макети · редагування · замовлення в роботі
Логіка: [specs/14-calc.md](specs/14-calc.md)  
[Calc-Pick](screens/Calc-Pick.html) · [Calc-Params](screens/Calc-Params.html) · [Calc-Layout](screens/Calc-Layout.html) · [Calc-Edit](screens/Calc-Edit.html) · [Calc-Locked](screens/Calc-Locked.html) · [Calc-Runs](screens/Calc-Runs.html) · [Help-Calc](screens/Help-Calc.html)

### 15. Клієнти: журнал контактів і компаній · фільтри · нічого не знайдено · новий клієнт · контакт · усе згорнуто · компанія із замовлення · обʼєднання дублікатів
Логіка: [specs/15-clients.md](specs/15-clients.md)  
[Clients-Contacts](screens/Clients-Contacts.html) · [Clients-Companies](screens/Clients-Companies.html) · [Clients-Empty](screens/Clients-Empty.html) · [Client-New](screens/Client-New.html) · [Client-View](screens/Client-View.html) · [Client-Collapsed](screens/Client-Collapsed.html) · [Client-Company](screens/Client-Company.html) · [Clients-Merge](screens/Clients-Merge.html) · [Help-Clients](screens/Help-Clients.html)

### 16. Конструктор виробів: журнал · основне · параметри за шаблонами · панелі параметрів · розрахунок кодом · тех. вимоги · перевірка
Логіка: [specs/16-cnst.md](specs/16-cnst.md) · калькулятор: [specs/16-cnst-desktop.md](specs/16-cnst-desktop.md) · код розрахунку: [specs/16-cnst-formulas.md](specs/16-cnst-formulas.md) · тестові дані: [specs/16-cnst-vectors.json](specs/16-cnst-vectors.json)  
[Cnst-List](screens/Cnst-List.html) · [Cnst-List-Filters](screens/Cnst-List-Filters.html) · [Cnst-Empty](screens/Cnst-Empty.html) · [Cnst-New](screens/Cnst-New.html) · [Cnst-Main](screens/Cnst-Main.html) · [Cnst-Main-Icon](screens/Cnst-Main-Icon.html) · [Cnst-History](screens/Cnst-History.html) · [Cnst-Params](screens/Cnst-Params.html) · [Cnst-Params-Book](screens/Cnst-Params-Book.html) · [Cnst-Params-Shirt](screens/Cnst-Params-Shirt.html) · [Cnst-Params-Cup](screens/Cnst-Params-Cup.html) · [Cnst-Params-Canvas](screens/Cnst-Params-Canvas.html) · [Cnst-P-Size](screens/Cnst-P-Size.html) · [Cnst-P-Material](screens/Cnst-P-Material.html) · [Cnst-P-Print](screens/Cnst-P-Print.html) · [Cnst-P-Cut](screens/Cnst-P-Cut.html) · [Cnst-P-Coating](screens/Cnst-P-Coating.html) · [Cnst-P-Post](screens/Cnst-P-Post.html) · [Cnst-P-Post-Count](screens/Cnst-P-Post-Count.html) · [Cnst-P-Custom](screens/Cnst-P-Custom.html) · [Cnst-P-Qty](screens/Cnst-P-Qty.html) · [Cnst-P-Sets](screens/Cnst-P-Sets.html) · [Cnst-P-Part](screens/Cnst-P-Part.html) · [Cnst-P-Binding](screens/Cnst-P-Binding.html) · [Cnst-P-Shirt](screens/Cnst-P-Shirt.html) · [Cnst-P-Places](screens/Cnst-P-Places.html) · [Cnst-P-Cup](screens/Cnst-P-Cup.html) · [Cnst-P-Stretch](screens/Cnst-P-Stretch.html) · [Cnst-P-Fixing](screens/Cnst-P-Fixing.html) · [Cnst-Formula](screens/Cnst-Formula.html) · [Cnst-Formula-Shirt](screens/Cnst-Formula-Shirt.html) · [Cnst-Formula-Hint](screens/Cnst-Formula-Hint.html) · [Cnst-Formula-Error](screens/Cnst-Formula-Error.html) · [Cnst-Formula-Ref](screens/Cnst-Formula-Ref.html) · [Cnst-Tech](screens/Cnst-Tech.html) · [Cnst-Tech-Rule](screens/Cnst-Tech-Rule.html) · [Cnst-Validate](screens/Cnst-Validate.html) · [Cnst-Desk-Book-Spring-Site](screens/Cnst-Desk-Book-Spring-Site.html) · [Cnst-Desk-Book-Spring](screens/Cnst-Desk-Book-Spring.html) · [Cnst-Desk-Book-Staple-Site](screens/Cnst-Desk-Book-Staple-Site.html) · [Cnst-Desk-Book-Staple](screens/Cnst-Desk-Book-Staple.html) · [Cnst-Desk-Open](screens/Cnst-Desk-Open.html) · [Cnst-Desk-Site-Post](screens/Cnst-Desk-Site-Post.html) · [Cnst-Desk-Site](screens/Cnst-Desk-Site.html) · [Cnst-Desk-Sticker-Pack-Site](screens/Cnst-Desk-Sticker-Pack-Site.html) · [Cnst-Desk-Sticker-Pack](screens/Cnst-Desk-Sticker-Pack.html) · [Cnst-Desk-Sticker-Rect-Die-Site](screens/Cnst-Desk-Sticker-Rect-Die-Site.html) · [Cnst-Desk-Sticker-Rect-Die](screens/Cnst-Desk-Sticker-Rect-Die.html) · [Cnst-Desk-Sticker-Rect-Site](screens/Cnst-Desk-Sticker-Rect-Site.html) · [Cnst-Desk-Sticker-Rect](screens/Cnst-Desk-Sticker-Rect.html) · [Cnst-Desk-Sticker-Round-Site](screens/Cnst-Desk-Sticker-Round-Site.html) · [Cnst-Desk-Sticker-Round](screens/Cnst-Desk-Sticker-Round.html) · [Cnst-Desk-Sticker-Rounded-Site](screens/Cnst-Desk-Sticker-Rounded-Site.html) · [Cnst-Desk-Sticker-Rounded](screens/Cnst-Desk-Sticker-Rounded.html) · [Cnst-Desk](screens/Cnst-Desk.html) · [Cnst-Desk-Cup](screens/Cnst-Desk-Cup.html) · [Cnst-Desk-Cup-Site](screens/Cnst-Desk-Cup-Site.html) · [Cnst-Desk-Shirt](screens/Cnst-Desk-Shirt.html) · [Cnst-Desk-Shirt-Site](screens/Cnst-Desk-Shirt-Site.html) · [Cnst-Desk-Shirt-Site-Done](screens/Cnst-Desk-Shirt-Site-Done.html) · [Cnst-Desk-Canvas](screens/Cnst-Desk-Canvas.html) · [Cnst-Desk-Canvas-Site](screens/Cnst-Desk-Canvas-Site.html) · [Help-Constructor](screens/Help-Constructor.html)

### 17. Мегаменю «Клієнт»: дані → пошук
Логіка: [specs/17-mclient.md](specs/17-mclient.md)  
[Order-New-Mega](screens/Order-New-Mega.html) · [Order-New-Mega-Edit](screens/Order-New-Mega-Edit.html)

### 18. Мегаменю «Оплата»: нове → очікує → оплачено карткою → оплачено безготівкою
Логіка: [specs/18-mpay.md](specs/18-mpay.md)  
[Order-New-Mega-Pay](screens/Order-New-Mega-Pay.html) · [Order-Detail-Pay](screens/Order-Detail-Pay.html) · [Order-Detail-Paid](screens/Order-Detail-Paid.html) · [Order-Detail-Paid-Bank](screens/Order-Detail-Paid-Bank.html)

### 19. Мегаменю «Доставка»: створення ТТН (ШІ) → Нова Пошта → самовивіз → таксі
Логіка: [specs/19-mdlv.md](specs/19-mdlv.md)  
[Order-Detail-Delivery-New](screens/Order-Detail-Delivery-New.html) · [Order-Detail-Delivery](screens/Order-Detail-Delivery.html) · [Order-Detail-Delivery-Pickup](screens/Order-Detail-Delivery-Pickup.html) · [Order-Detail-Delivery-Taxi](screens/Order-Detail-Delivery-Taxi.html)

### 20. Мегаменю «Дедлайн»: вибір → прострочено
Логіка: [specs/20-mdl.md](specs/20-mdl.md)  
[Order-New-Mega-Deadline](screens/Order-New-Mega-Deadline.html) · [Order-Detail-Deadline-Overdue](screens/Order-Detail-Deadline-Overdue.html)

### 21. Замовлення — деталі: документ, «Готово» → повідомлення, передрук за брак
Логіка: [specs/21-detail.md](specs/21-detail.md)  
[Order-Detail](screens/Order-Detail.html) · [Order-Detail-Chat](screens/Order-Detail-Chat.html) · [Order-Detail-State](screens/Order-Detail-State.html) · [Order-State-Back](screens/Order-State-Back.html) · [Order-Detail-Executor](screens/Order-Detail-Executor.html) · [Order-Ready-Notify](screens/Order-Ready-Notify.html) · [Order-Reprint-Dialog](screens/Order-Reprint-Dialog.html) · [Order-Reprint](screens/Order-Reprint.html) · [Help-Order-Detail](screens/Help-Order-Detail.html)

### 22. Система → Видалення обʼєктів (лише admin)
Логіка: [specs/22-purge.md](specs/22-purge.md)  
[Admin-Purge](screens/Admin-Purge.html) · [Admin-Purge-Confirm](screens/Admin-Purge-Confirm.html) · [Help-Purge](screens/Help-Purge.html)

### 23. Ціни, доступ і права
Логіка: [specs/23-finance.md](specs/23-finance.md)  
[Price](screens/Price.html) · [Price-NewSheet](screens/Price-NewSheet.html) · [Forbidden-Prepress](screens/Forbidden-Prepress.html) · [Permissions](screens/Permissions.html)

### 24. Журнал змін дизайну — з 02.12.2026
Логіка: [specs/24-changelog.md](specs/24-changelog.md)  
[Changelog](screens/Changelog.html)

### 25. Номенклатура: журнал і дерево (папка → група → позиція), налаштування групи, картка матеріалу, рулони, масове призначення
Логіка: [specs/25-nomenclature.md](specs/25-nomenclature.md)  
[Nom-List](screens/Nom-List.html) · [Nom-List-Filters](screens/Nom-List-Filters.html) · [Nom-Tree-Menu](screens/Nom-Tree-Menu.html) · [Nom-Tree-Menu-Folder](screens/Nom-Tree-Menu-Folder.html) · [Nom-Tree-Drag](screens/Nom-Tree-Drag.html) · [Nom-Group-Collapsed](screens/Nom-Group-Collapsed.html) · [Nom-Group-View](screens/Nom-Group-View.html) · [Nom-Group](screens/Nom-Group.html) · [Nom-Group-Options](screens/Nom-Group-Options.html) · [Nom-Group-Garments](screens/Nom-Group-Garments.html) · [Nom-Group-Add-Equip](screens/Nom-Group-Add-Equip.html) · [Nom-Group-Add-Coat](screens/Nom-Group-Add-Coat.html) · [Nom-Group-Confirm](screens/Nom-Group-Confirm.html) · [Nom-Material](screens/Nom-Material.html) · [Nom-Material-Indiv](screens/Nom-Material-Indiv.html) · [Nom-Material-Roll](screens/Nom-Material-Roll.html) · [Nom-Roll-Stock](screens/Nom-Roll-Stock.html) · [Nom-Roll-Close](screens/Nom-Roll-Close.html) · [Nom-List-Roll](screens/Nom-List-Roll.html) · [Nom-Group-Roll](screens/Nom-Group-Roll.html) · [Nom-Bulk](screens/Nom-Bulk.html) · [Help-Nomenclature](screens/Help-Nomenclature.html)

Борд → реалізація (services/admin-v2):

| Борд | Реалізація |
|---|---|
| Nom-List | /catalog/nomenclature — NomenclaturePage (картка таблиці + картка дерева) |
| Nom-List-Filters | NomenclatureFiltersSidebar |
| Nom-Tree-Menu | TreeContextMenu (група) + підменю MoveToFolder |
| Nom-Tree-Menu-Folder | TreeContextMenu (папка) |
| Nom-Tree-Drag | стани drag & drop дерева (dnd-kit) |
| Nom-Group-Collapsed | GroupPanel — перегляд, секції згорнуті |
| Nom-Group-View | GroupPanel — перегляд, секції розгорнуті |
| Nom-Group | GroupPanel — редагування |
| Nom-Group-Garments | GroupGarments — перегляд групи, розділ «Лекала» |
| Nom-Group-Add-Equip | AddSourceDialog (друк / порізка) |
| Nom-Group-Add-Coat | AddSourceDialog (покриття) |
| Nom-Group-Confirm | ApplyGroupConfirmDialog |
| Nom-Material | /catalog/nomenclature/:id — ItemPage, аркушева позиція, «Оздоблення» → Друк |
| Nom-Material-Indiv | ItemPage — індивідуальні множники, «Оздоблення» → Порізка |
| Nom-Material-Roll | ItemPage — рулонна позиція |
| Nom-Roll-Stock | ItemPage, вкладка «Рух залишку» (RollsCard + MovementsCard) |
| Nom-Roll-Close | CloseRollDialog |
| Nom-List-Roll | NomenclaturePage — вибрано рулонну групу (залишок у м.п.) |
| Nom-Group-Roll | GroupPanel — рулонна група (одиниця м², блок «Рулон») |
| Nom-Bulk | BulkAssignDialog |
| Help-Nomenclature | вміст довідки в застосунку (лише текст) |

Правила роботи з токенами (для всіх розділів): xprnt.css задає токени як CSS-змінні в `:root, .xp` (світла тема) і в блоці темної теми (`--background`, `--foreground`, `--muted`, `--muted-foreground`, `--accent`, `--primary`, `--border`, `--input`, `--radius`, тіні, `--font-sans`…). Їх звіряють з темою admin-v2 (Tailwind/shadcn) і додають відсутні туди; xprnt.css у застосунок не імпортується. Класи в HTML (`.nm-tr`, `.ce-col`, `.acc-item`…) — лише довідка: відтворюються обчислені стилі, не назви. Тексти копіюються дослівно, дані бордів — для MSW-моків. Приймання: на 1440 × 900 екран відповідає PNG; відхилення — у SUMMARY PR.

### 26. Обладнання: журнал, події (поломка, повернення в роботу), картка — листовий і рулонний носій
Логіка: [specs/26-equipment.md](specs/26-equipment.md)  
[Equip-List](screens/Equip-List.html) · [Equip-Basis](screens/Equip-Basis.html) · [Equip-Event](screens/Equip-Event.html) · [Equip-Restore](screens/Equip-Restore.html) · [Equip-New](screens/Equip-New.html) · [Equip-New-Icon](screens/Equip-New-Icon.html) · [Equip-Card](screens/Equip-Card.html) · [Equip-Card-Roll](screens/Equip-Card-Roll.html) · [Help-Equipment](screens/Help-Equipment.html)

Обладнання привʼязується до матеріалів лише в номенклатурі. Поломка із замовлення — борди Orders-Basis-Equip і Orders-Breakdown (розділ 09).

### 27. Product Designer: редактор дизайну (футболка, чашка, полотно; сайт, адмінка), поле друку, налаштування й модулі
Логіка: [specs/27-designer.md](specs/27-designer.md)  
[Pd-Shirt](screens/Pd-Shirt.html) · [Pd-Shirt-Empty](screens/Pd-Shirt-Empty.html) · [Pd-Shirt-File](screens/Pd-Shirt-File.html) · [Pd-Shirt-Text-Add](screens/Pd-Shirt-Text-Add.html) · [Pd-Shirt-Text](screens/Pd-Shirt-Text.html) · [Pd-Shirt-Arc](screens/Pd-Shirt-Arc.html) · [Pd-Shirt-Circle](screens/Pd-Shirt-Circle.html) · [Pd-Shirt-Bg](screens/Pd-Shirt-Bg.html) · [Pd-Shirt-Half](screens/Pd-Shirt-Half.html) · [Pd-Shirt-Multi](screens/Pd-Shirt-Multi.html) · [Pd-Shirt-Sleeve](screens/Pd-Shirt-Sleeve.html) · [Pd-Shirt-Check](screens/Pd-Shirt-Check.html) · [Pd-Cup](screens/Pd-Cup.html) · [Pd-Cup-3D](screens/Pd-Cup-3D.html) · [Pd-Canvas](screens/Pd-Canvas.html) · [Pd-Admin-Shirt](screens/Pd-Admin-Shirt.html) · [Pd-Admin-Shirt-File](screens/Pd-Admin-Shirt-File.html) · [Pd-Admin-Shirt-Low](screens/Pd-Admin-Shirt-Low.html) · [Pd-Admin-Multi](screens/Pd-Admin-Multi.html) · [Pd-Admin-Cup](screens/Pd-Admin-Cup.html) · [Pd-Admin-Canvas](screens/Pd-Admin-Canvas.html) · [Calc-Layout-Shirt](screens/Calc-Layout-Shirt.html) · [Order-Detail-Shirt](screens/Order-Detail-Shirt.html) · [Pd-Zone](screens/Pd-Zone.html) · [Pd-Set-Fonts](screens/Pd-Set-Fonts.html) · [Pd-Set-Modules](screens/Pd-Set-Modules.html) · [Pd-Set-Module-Add](screens/Pd-Set-Module-Add.html)

Реалізація: `services/admin-v2/src/features/designer/` і `features/modules/`, підключення — `features/constructor/view/PrintDesigner.tsx`.

### 28. Лекала футболок і 3D: мірки за розмірами, плоский малюнок, 3D-перегляд
Логіка: [specs/28-garments.md](specs/28-garments.md)  
[Tpl-List](screens/Tpl-List.html) · [Tpl-Points](screens/Tpl-Points.html) · [Tpl-Import-1](screens/Tpl-Import-1.html) · [Tpl-Import-2](screens/Tpl-Import-2.html) · [Tpl-Import-3](screens/Tpl-Import-3.html) · [Tpl-Import-4](screens/Tpl-Import-4.html) · [Tpl-Shirt](screens/Tpl-Shirt.html) · [Tpl-Legacy](screens/Tpl-Legacy.html) (фото моделі за мірками) · [Tpl-Shirt-3D](screens/Tpl-Shirt-3D.html) · [Pd-Shirt-3D](screens/Pd-Shirt-3D.html)

Реалізація: `services/admin-v2/src/features/garments/`, перегляд у редакторі — `features/designer/DesignView3D.tsx`. На полотні ці борди робочі; тут — знімок стану.

### 29. Зведені замовлення: журнал, документ, один рахунок, оплата частинами
Логіка: [specs/29-merged-orders.md](specs/29-merged-orders.md)  
[Merged-List](screens/Merged-List.html) · [Merged-List-Filters](screens/Merged-List-Filters.html) · [Merged-Empty](screens/Merged-Empty.html) · [Merged-New](screens/Merged-New.html) · [Merged-Open](screens/Merged-Open.html) · [Merged-Add](screens/Merged-Add.html) · [Merged-Invoice](screens/Merged-Invoice.html) · [Merged-Payment](screens/Merged-Payment.html) · [Merged-Part](screens/Merged-Part.html) · [Merged-Print](screens/Merged-Print.html) · [Merged-History](screens/Merged-History.html) · [Merged-Disband](screens/Merged-Disband.html) · [Orders-Merge-Add](screens/Orders-Merge-Add.html) · [Order-Detail-Merged](screens/Order-Detail-Merged.html) · [Help-Merged](screens/Help-Merged.html)

Реалізація: `services/admin-v2/src/features/merged/`, правила — `src/mocks/mergedStore.ts`.

### 30. Вироби: калькулятори для швидкого розрахунку, кошик
Логіка: [specs/30-products.md](specs/30-products.md)  
[Products-List](screens/Products-List.html) · [Products-Search](screens/Products-Search.html) · [Products-Calc](screens/Products-Calc.html) · [Products-Runs](screens/Products-Runs.html) · [Products-Runs-Add](screens/Products-Runs-Add.html) · [Products-Cart](screens/Products-Cart.html) · [Products-Empty](screens/Products-Empty.html) · [Help-Products](screens/Help-Products.html)

Реалізація: `services/admin-v2/src/features/products/`.

### 31. Система → Працівники: люди, зміни, графіки роботи, операції й норми
Логіка: [specs/31-employees.md](specs/31-employees.md)  
[Emp-List](screens/Emp-List.html) · [Emp-Card](screens/Emp-Card.html) · [Emp-Shifts](screens/Emp-Shifts.html) · [Emp-Shifts-Day](screens/Emp-Shifts-Day.html) · [Emp-Shifts-Auto](screens/Emp-Shifts-Auto.html) · [Emp-Schedules](screens/Emp-Schedules.html) · [Emp-Schedule-Edit](screens/Emp-Schedule-Edit.html) · [Emp-Ops](screens/Emp-Ops.html) · [Emp-Access](screens/Emp-Access.html) · [Emp-Access-States](screens/Emp-Access-States.html) · [Help-Employees](screens/Help-Employees.html)

Реалізація: `services/admin-v2/src/features/employees/`.

### 32. Система → Компанії та Філії
Логіка: [specs/32-companies-branches.md](specs/32-companies-branches.md)  
[Comp-List](screens/Comp-List.html) · [Comp-Card](screens/Comp-Card.html) · [Comp-Card-Vat](screens/Comp-Card-Vat.html) · [Comp-New](screens/Comp-New.html) · [Comp-Order-Pay](screens/Comp-Order-Pay.html) · [Help-Companies](screens/Help-Companies.html) · [Branch-List](screens/Branch-List.html) · [Branch-Card](screens/Branch-Card.html) · [Help-Branches](screens/Help-Branches.html)

Реалізація: `services/admin-v2/src/features/companies/`, `services/admin-v2/src/features/branches/`.

### 33. Каса, Банк і налаштування
Логіка: [specs/33-cash-bank.md](specs/33-cash-bank.md)  
[Cash-List](screens/Cash-List.html) · [Cash-Errors](screens/Cash-Errors.html) · [Cash-List-Filters](screens/Cash-List-Filters.html) · [Cash-Receipt](screens/Cash-Receipt.html) · [Cash-Receipt-Error](screens/Cash-Receipt-Error.html) · [Cash-Return](screens/Cash-Return.html) · [Cash-Shifts](screens/Cash-Shifts.html) · [Cash-Close](screens/Cash-Close.html) · [Cash-Fiscal](screens/Cash-Fiscal.html) · [Cash-Print](screens/Cash-Print.html) · [Cash-Terminal](screens/Cash-Terminal.html) · [Cash-Manual](screens/Cash-Manual.html) · [Cash-Manual-Done](screens/Cash-Manual-Done.html) · [Cash-Manual-Exists](screens/Cash-Manual-Exists.html) · [Cash-Pay-Manual](screens/Cash-Pay-Manual.html) · [Cash-Order-Part](screens/Cash-Order-Part.html) · [Bank-List](screens/Bank-List.html) · [Bank-List-All](screens/Bank-List-All.html) · [Bank-List-Filters](screens/Bank-List-Filters.html) · [Bank-Match](screens/Bank-Match.html) · [Bank-Split](screens/Bank-Split.html) · [Bank-Over](screens/Bank-Over.html) · [Bank-Refund](screens/Bank-Refund.html) · [Bank-Income](screens/Bank-Income.html) · [Bank-Op](screens/Bank-Op.html) · [Bank-Payout](screens/Bank-Payout.html) · [Bank-Accounts](screens/Bank-Accounts.html) · [Cash-Set](screens/Cash-Set.html) · [Cash-Set-Prro](screens/Cash-Set-Prro.html) · [Cash-Set-Bank](screens/Cash-Set-Bank.html) · [Cash-Set-Acq](screens/Cash-Set-Acq.html) · [Help-Cash](screens/Help-Cash.html) · [Help-Bank](screens/Help-Bank.html)

Реалізація: `services/admin-v2/src/features/money/`, `features/cash/`, `features/bank/`, `features/payment-settings/`.

### 34. Друковані форми
Логіка: [specs/34-print-forms.md](specs/34-print-forms.md)  
[Print-Invoice](screens/Print-Invoice.html) · [Print-Missing](screens/Print-Missing.html) · [Print-Changed](screens/Print-Changed.html) · [Print-Waybill](screens/Print-Waybill.html) · [Print-Ttn](screens/Print-Ttn.html) · [Print-Recon](screens/Print-Recon.html) · [Print-Label-60](screens/Print-Label-60.html) · [Print-Label-80](screens/Print-Label-80.html) · [Form-Invoice](screens/Form-Invoice.html) · [Form-Waybill](screens/Form-Waybill.html) · [Form-Ttn](screens/Form-Ttn.html) · [Form-Recon](screens/Form-Recon.html) · [Form-Labels](screens/Form-Labels.html) · [Print-Receipt](screens/Print-Receipt.html) · [Print-Receipt-Return](screens/Print-Receipt-Return.html) · [Form-Receipt](screens/Form-Receipt.html) · [Help-Print](screens/Help-Print.html) · [Orders-Print](screens/Orders-Print.html) · [Client-Company](screens/Client-Company.html)

Реалізація: `services/admin-v2/src/features/print-forms/`.

### 36. ТТН Нової Пошти
Логіка: [specs/36-shipments.md](specs/36-shipments.md)  
[Ttn-New](screens/Ttn-New.html) · [Ttn-Text](screens/Ttn-Text.html) · [Ttn-Address](screens/Ttn-Address.html) · [Ttn-Locker](screens/Ttn-Locker.html) · [Ttn-Edit](screens/Ttn-Edit.html) · [Ttn-Delete](screens/Ttn-Delete.html) · [Ttn-Label](screens/Ttn-Label.html) · [Ttn-Set](screens/Ttn-Set.html) · [Ttn-Set-Np](screens/Ttn-Set-Np.html)

Реалізація: `services/admin-v2/src/features/shipments/`.

### 37. Налаштування: друк, повідомлення, знижки, курси, довідники. Профіль
Логіка: [specs/37-settings.md](specs/37-settings.md)  
[Set-Print](screens/Set-Print.html) · [Set-Print-Printer](screens/Set-Print-Printer.html) · [Set-Messages](screens/Set-Messages.html) · [Set-Messages-Edit](screens/Set-Messages-Edit.html) · [Set-Discounts](screens/Set-Discounts.html) · [Set-Rates](screens/Set-Rates.html) · [Set-Rates-Apply](screens/Set-Rates-Apply.html) · [Set-Dictionaries](screens/Set-Dictionaries.html) · [Set-Dictionaries-Reasons](screens/Set-Dictionaries-Reasons.html) · [Profile](screens/Profile.html) · [Profile-Password](screens/Profile-Password.html) · [Help-Settings](screens/Help-Settings.html) · [Help-Profile](screens/Help-Profile.html)

Реалізація: `services/admin-v2/src/features/settings/`, `services/admin-v2/src/features/profile/`.

### 38. Каса → Оплата: оплата біля стійки (колишня РМК)
Логіка: [specs/38-pos.md](specs/38-pos.md)  
[Pos-Start](screens/Pos-Start.html) · [Pos-Cash](screens/Pos-Cash.html) · [Pos-Card](screens/Pos-Card.html) · [Pos-Done](screens/Pos-Done.html) · [Pos-Print](screens/Pos-Print.html) · [Pos-Error](screens/Pos-Error.html) · [Pos-Return](screens/Pos-Return.html) · [Pos-Return-Part](screens/Pos-Return-Part.html) · [Pos-In](screens/Pos-In.html) · [Pos-Out](screens/Pos-Out.html)

Реалізація: `services/admin-v2/src/features/pos/`.

### 39. Імпорт з BAF: клієнти, номенклатура, замовлення
Логіка: [specs/39-baf-import.md](specs/39-baf-import.md)  
[Baf-Import-1](screens/Baf-Import-1.html) · [Baf-Import-2](screens/Baf-Import-2.html) · [Baf-Check-Clients](screens/Baf-Check-Clients.html) · [Baf-Check-Nom](screens/Baf-Check-Nom.html) · [Baf-Check-Orders](screens/Baf-Check-Orders.html) · [Baf-Import-4](screens/Baf-Import-4.html) · [Baf-Client-Orders](screens/Baf-Client-Orders.html) · [Baf-Order](screens/Baf-Order.html) · [Baf-Order-Convert](screens/Baf-Order-Convert.html)

Реалізація: `services/admin-v2/src/features/baf/`.

### 41. Цех: Префлайт, Імпозинг
Логіка: [specs/41-prepress.md](specs/41-prepress.md)  
[Pre-List](screens/Pre-List.html) · [Pre-List-All](screens/Pre-List-All.html) · [Pre-List-Filters](screens/Pre-List-Filters.html) · [Pre-Approve](screens/Pre-Approve.html) · [Pre-Replace](screens/Pre-Replace.html) · [Pre-Profiles](screens/Pre-Profiles.html) · [Pre-Profile-Base](screens/Pre-Profile-Base.html) · [Report-Preflight](screens/Report-Preflight.html) · [Imp-List](screens/Imp-List.html) · [Imp-List-Filters](screens/Imp-List-Filters.html) · [Imp-Params](screens/Imp-Params.html) · [Report-Imposition](screens/Report-Imposition.html) · [Help-Preflight](screens/Help-Preflight.html) · [Help-Imposition](screens/Help-Imposition.html)

Реалізація: `services/admin-v2/src/features/prepress/`, звіти — `features/order-doc/ReportPages.tsx`.

### 42. Поділ за філіями
Логіка: [specs/42-branches-split.md](specs/42-branches-split.md)  
[Br-Card](screens/Br-Card.html) · [Br-Cash](screens/Br-Cash.html) · [Br-Emp-Card](screens/Br-Emp-Card.html) · [Br-Emp-List](screens/Br-Emp-List.html) · [Br-Emp-Shifts-Day](screens/Br-Emp-Shifts-Day.html) · [Br-Emp-Shifts](screens/Br-Emp-Shifts.html) · [Br-Equip-Card](screens/Br-Equip-Card.html) · [Br-Equip-List](screens/Br-Equip-List.html) · [Br-List](screens/Br-List.html) · [Br-Order](screens/Br-Order.html) · [Br-Orders-One](screens/Br-Orders-One.html) · [Br-Orders-Filter](screens/Br-Orders-Filter.html) · [Br-Orders](screens/Br-Orders.html) · [Br-Perm](screens/Br-Perm.html) · [Br-Schedule](screens/Br-Schedule.html)

Реалізація: `services/admin-v2/src/features/branches/scope.ts`, `src/mocks/branchScope.ts`; правки в розділах замовлень, каси, цеху, працівників і обладнання.

### 43. Договори з клієнтами, публічна оферта
Логіка: [specs/43-contracts-offer.md](specs/43-contracts-offer.md)  
[Contr-List](screens/Contr-List.html) · [Contr-New](screens/Contr-New.html) · [Contr-Draft](screens/Contr-Draft.html) · [Contr-Send](screens/Contr-Send.html) · [Contr-Sign](screens/Contr-Sign.html) · [Contr-Signed](screens/Contr-Signed.html) · [Contr-Amend](screens/Contr-Amend.html) · [Contr-End](screens/Contr-End.html) · [Offer-Accepted](screens/Offer-Accepted.html) · [Contr-Set](screens/Contr-Set.html) · [Offer-Edit](screens/Offer-Edit.html) · [Offer-Publish](screens/Offer-Publish.html) · [Help-Contracts](screens/Help-Contracts.html)

Реалізація: `services/admin-v2/src/features/contracts/`.

### 44. Цех: Склад і переоблік
Логіка: [specs/44-stock.md](specs/44-stock.md)  
[Stock-List](screens/Stock-List.html) · [Stock-Docs](screens/Stock-Docs.html) · [Stock-Receipt](screens/Stock-Receipt.html) · [Stock-Writeoff](screens/Stock-Writeoff.html) · [Count-New](screens/Count-New.html) · [Count-Fill](screens/Count-Fill.html) · [Count-Review](screens/Count-Review.html) · [Stock-Branches](screens/Stock-Branches.html) · [Stock-Transfer](screens/Stock-Transfer.html) · [Stock-Scan](screens/Stock-Scan.html) · [Stock-Scan-Review](screens/Stock-Scan-Review.html) · [Stock-Scan-Invoice](screens/Stock-Scan-Invoice.html) · [Help-Stock](screens/Help-Stock.html)

Реалізація: `services/admin-v2/src/features/stock/`.

### 45. Мобільна версія адмінки
Логіка: [specs/45-mobile.md](specs/45-mobile.md). Знімки прототипу, лише PNG  
[Mob-Orders](screens/Mob-Orders.png) · [Mob-Orders-Menu](screens/Mob-Orders-Menu.png) · [Mob-Order](screens/Mob-Order.png) · [Mob-Order-Payment](screens/Mob-Order-Payment.png) · [Mob-Calc](screens/Mob-Calc.png) · [Mob-Chats](screens/Mob-Chats.png) · [Mob-Chat](screens/Mob-Chat.png) · [Mob-Cash](screens/Mob-Cash.png) · [Mob-Cash-Pay](screens/Mob-Cash-Pay.png) · [Mob-Dashboard](screens/Mob-Dashboard.png) · [Mob-Menu](screens/Mob-Menu.png) · [Mob-Filters](screens/Mob-Filters.png) · [Mob-Clients](screens/Mob-Clients.png) · [Mob-Schedule](screens/Mob-Schedule.png) · [Mob-Stock](screens/Mob-Stock.png) · [Mob-Order-Dark](screens/Mob-Order-Dark.png)

Реалізація: варіант `phone:` і `.mob-list` у `services/admin-v2/src/styles/globals.css`, `components/layout/BottomBar.tsx`.

### 46. Модулі
Логіка: [specs/46-modules.md](specs/46-modules.md)  
[Mod-List](screens/Mod-List.html) · [Mod-Np](screens/Mod-Np.html) · [Mod-AI](screens/Mod-AI.html) · [Mod-Sms](screens/Mod-Sms.html) · [Mod-Off](screens/Mod-Off.html) · [Mod-Order-Pay](screens/Mod-Order-Pay.html) · [Mod-Order-Np](screens/Mod-Order-Np.html) · [Help-Modules](screens/Help-Modules.html)

Замінює Pd-Set-Modules, Cash-Set, Ttn-Set, Chat-Set-Channels, Chat-Set-AI.

Реалізація: `services/admin-v2/src/features/modules/`.

### 47. Довідка
Логіка: [specs/47-about.md](specs/47-about.md)  
[About](screens/About.html) · [About-History](screens/About-History.html) · [Help-All](screens/Help-All.html) · [Help-About](screens/Help-About.html) · [Help-Ask](screens/Help-Ask.html) · [Help-Process](screens/Help-Process.html) · [Help-Process-Edit](screens/Help-Process-Edit.html) · [Help-Questions](screens/Help-Questions.html) · [Help-Panel-Ask](screens/Help-Panel-Ask.html)

Реалізація: `services/admin-v2/src/features/help/HelpPage.tsx`, `services/admin-v2/src/features/about/`.

### 48. Лекала листової продукції й наліпок
Логіка: [specs/48-sheet-patterns.md](specs/48-sheet-patterns.md)  
[Pd-Sticker-Rect](screens/Pd-Sticker-Rect.html) · [Pd-Sticker-Round](screens/Pd-Sticker-Round.html) · [Pd-Sheet-Two](screens/Pd-Sheet-Two.html) · [Pd-Sticker-Pack](screens/Pd-Sticker-Pack.html) · [Pd-Admin-Sticker](screens/Pd-Admin-Sticker.html) · [Calc-Sheet-Template](screens/Calc-Sheet-Template.html) · [Tpl-Sheet-Pdf](screens/Tpl-Sheet-Pdf.html)

Реалізація: `services/admin-v2/src/features/designer/`, «Шаблон PDF» — `model/templatePdf.ts`.

### 49. Одна картка людини з ролями
Логіка: [specs/49-people-profile.md](specs/49-people-profile.md)  
[Person-Card](screens/Person-Card.png) · [Person-Work](screens/Person-Work.png) · [Person-Company](screens/Person-Company.png) · [Person-Suppliers](screens/Person-Suppliers.png) · [Person-Task](screens/Person-Task.png) · [Mob-Person-Card](screens/Mob-Person-Card.png) · [Mob-Person-Work](screens/Mob-Person-Work.png) · [Mob-Person-Company](screens/Mob-Person-Company.png) · [Mob-Person-Suppliers](screens/Mob-Person-Suppliers.png) · [Mob-Person-Task](screens/Mob-Person-Task.png)

Реалізація: `services/admin-v2/src/features/clients/ClientScreen.tsx`, `features/employees/`, `features/production/TaskCard.tsx`.

## Глобальні правила каркаса

```
Каркас застосунку (глобально)
- ПОЛЯ ВВОДУ Й СЕЛЕКТИ (тема, усі екрани): підпис у розриві обводки вгорі зліва — лише текст, без іконки (для сегментів і чипів — підпис над ними тим самим шрифтом); числові поля з одиницею — одиниця всередині поля праворуч; підпис і обводка — трохи світліші за основний текст і межі; висота поля 40 px, внутрішній відступ 14 px; поле займає всю ширину рядка; допоміжний текст — під полем.
- СПЛИВАЮЧІ СПОВІЩЕННЯ: один контейнер внизу праворуч, вирівняний по правому краю контенту (right 48 px, bottom 24 px), ширина 380 px; не на всю ширину — щоб не перекривати таблиці й форми. Тост виділяється тінню, кольоровою смугою ліворуч, дуже світлим фоном того самого кольору (≈ 6 %) і анімацією: поява зі збільшення 1.15 → 1; перед згортанням у трей — пульсація і змахування праворуч.
- ЗНАЧЕННЯ ЗА ЗАМОВЧУВАННЯМ позначається сірою галочкою ✓ (з підказкою «За замовчуванням»), не текстом.
- СЕЛЕКТИ — той самий вигляд, що й поля вводу (підпис у розриві обводки, висота 40 px, відступ 14 px, світліша обводка). Кнопки в одному рядку з полями (пошук, ✕, відвʼязати) — 40 × 40 px, вирівняні з полем.
- БЕЗ ПОЯСНЮВАЛЬНИХ ПІДКАЗОК: інтерфейс сам показує логіку — жодних підписів на кшталт «видно 1–12», «прокрутка · підвантажується по 50», «↑↓ — вибір», «картки лише для перегляду». Стан передають елементи: кнопка «Завантажити ще» є / немає, неактивні кнопки, іконки, підсвітка.
- ЖУРНАЛ ЗМІН ДИЗАЙНУ: з 02.12.2026 кожна правка дизайну записується в борд «Журнал змін дизайну» (останній ряд полотна) і в жовту нотатку «Журнал змін» біля ряду: дата · борди · тип · що змінено · що зробити в коді. Базова версія 02.12.2026 = прототип агента.
- Платформа: поки ЛИШЕ десктоп (ширина 1280–1920 px, макети 1440 × 900). Планшетних макетів немає; телефон — розділ 45 (28.12.2026).
- Меню ліворуч (Sidebar, 240 / 48 px): групи Робота (з пунктом «Чати»), Аналітика, Каталоги, Цех, Система; пункти за матрицею доступу ролі. Згортання запамʼятовується.
- Шапка застосунку (App Header, 56 px), зліва направо: заголовок сторінки (text-xl, 600) · порожнє місце · пошук (іконка, розгортається в поле) · сповіщення (дзвіночок з лічильником, див. «Сповіщення») · перемикач теми · Довідка (?) · профіль (аватар, імʼя, роль) · вихід. Breadcrumb немає.
- Під шапкою — рядок дій сторінки. ПРАВИЛО ГОЛОВНОЇ КНОПКИ: головна дія (журнал — «+ Нове …»; форма — «Оформити / Зберегти»; документ — «Змінити стан») завжди крайня ліва кнопка рядка дій, в одній і тій самій позиції на всіх сторінках. Далі другорядні кнопки / чипи фільтрів, праворуч — іконки дій.
- Права панель відкривається вертикальною кнопкою «<» біля правого краю контенту (див. «Права панель (глобально)»).
- Довідка: кнопка в шапці або F1 → Sheet з інструкцією поточної сторінки (див. «Довідка»).
- Довгі дії: спінер у кнопці-ініціаторі або плашка зі спінером унизу праворуч, поки сервер не відповів (див. «Довгі дії — глобальний спінер», артборди Orders-Merge-Busy і Orders-Busy).
```
