# Design reference — Номенклатура (admin v2)

Exported from the Claude Design canvas «xprnt admin — адмін-панель», 16.12.2026 (v2: drying time in material, no low-stock colour, Equip-* boards added for reference). This is the source of truth for layout, sizes, colours, texts and states. Implement to match it; do not invent UI.

## Contents
- `boards/*.html` — each screen as static HTML + `boards/xprnt.css`. Open in a browser at 1440 px width. Inspect with DevTools to read exact sizes, paddings, font sizes, colours, borders and radii.
- `screens/*.png` — screenshots of the same boards (acceptance reference).
- `SPECS.md` — behaviour specs from the canvas (the same text is in an HTML comment at the top of each board).

## How to use
1. `xprnt.css` defines design tokens as CSS variables in `:root, .xp` (light) and the dark theme block (`--background`, `--foreground`, `--muted`, `--muted-foreground`, `--accent`, `--primary`, `--border`, `--input`, `--radius`, shadows, `--font-sans`…). Compare them with the admin-v2 Tailwind/shadcn theme; add any missing variables there. Do NOT import xprnt.css into the app.
2. Rebuild each board with the existing admin-v2 components (shadcn/ui + Tailwind). Class names in the HTML (e.g. `.nm-tr`, `.ce-col`, `.acc-item`) are reference only — reproduce their computed styles, not the names.
3. Texts: copy Ukrainian strings exactly from the boards.
4. Data in boards is mock data — use it for MSW mocks.
5. Elements marked «новий компонент» / spec comments are notes for the developer, not UI.
6. Acceptance: at 1440 × 900 the implemented screen matches the PNG (same structure, order, spacing scale, typography, states). List any deviation in the PR summary.

## Board → implementation map
| Board | Title | Implement as |
|---|---|---|
| Nom-List | Номенклатура · Журнал | /catalog/nomenclature — NomenclaturePage (table card + tree card) |
| Nom-List-Filters | Номенклатура · Журнал — фільтри й налаштування | NomenclatureFiltersSidebar |
| Nom-Tree-Menu | Номенклатура · Журнал — меню групи · перемістити в папку | TreeContextMenu (group) + MoveToFolder submenu |
| Nom-Tree-Menu-Folder | Номенклатура · Журнал — меню папки | TreeContextMenu (folder) |
| Nom-Tree-Drag | Номенклатура · Журнал — перетягування групи | Tree drag & drop states (dnd-kit) |
| Nom-Group-Collapsed | Номенклатура · Журнал — налаштування групи · перегляд, згорнуто | GroupPanel — view, sections collapsed |
| Nom-Group-View | Номенклатура · Журнал — налаштування групи · перегляд | GroupPanel — view, sections open |
| Nom-Group | Номенклатура · Журнал — налаштування групи · редагування | GroupPanel — edit |
| Nom-Group-Add-Equip | Номенклатура · Журнал — налаштування групи · додати обладнання | AddSourceDialog (print / cut) |
| Nom-Group-Add-Coat | Номенклатура · Журнал — налаштування групи · додати покриття | AddSourceDialog (coating) |
| Nom-Group-Confirm | Номенклатура · Журнал — налаштування групи · застосувати множники | ApplyGroupConfirmDialog |
| Nom-Material | Номенклатура · Картка матеріалу — складська, друк | /catalog/nomenclature/:id — ItemPage, sheet item, «Оздоблення» → Друк |
| Nom-Material-Indiv | Номенклатура · Картка матеріалу — індивідуальні множники, порізка | ItemPage — individual tiers on, «Оздоблення» → Порізка |
| Nom-Material-Roll | Номенклатура · Картка матеріалу — рулон | ItemPage — roll item |
| Nom-Roll-Stock | Номенклатура · Картка матеріалу — рулон · рух залишку | ItemPage tab «Рух залишку» (RollsCard + MovementsCard) |
| Nom-Roll-Close | Номенклатура · Картка матеріалу — рулон · закрити рулон | CloseRollDialog |
| Nom-List-Roll | Номенклатура · Журнал — рулонна група | NomenclaturePage — roll group selected (stock in м.п.) |
| Nom-Group-Roll | Номенклатура · Журнал — налаштування рулонної групи · перегляд | GroupPanel — roll group (unit m², block «Рулон») |
| Nom-Bulk | Номенклатура · Журнал — масове призначення | BulkAssignDialog |
| Help-Nomenclature | Номенклатура · Довідка | in-app help content (text only) |
| Equip-List | Обладнання · Журнал | reference only (equipment section is not in scope) |
| Equip-Print | Обладнання · Картка — друк · режими й норми часу | reference only — print modes / norms (no drying time) |
| Equip-Prices | Обладнання · Картка — ціни друку | reference only |
| Equip-Cut | Обладнання · Картка — порізка й постдрук | reference only |
