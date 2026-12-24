# Розрахунок виробу: кількості кодом, ціни системою (чернетка 23.12.2026, версія 4)

Код чорновий. Синтаксис і арифметику перевірено на тестових значеннях із замінниками методів і сталими цінами; «Наліпки» Ø 50, 1 000 шт дали 1 477,70 ₴, як на борді. На реальних замовленнях PaperFox ще не звірено.

## Дві задачі
1. **Кількість — код калькулятора.** Типові формули з шаблону; користувач може їх змінити. Код записує кількості в поля обʼєкта `result`: `result.material`, `result.print`, `result.cut`…
2. **Ціна — система, без коду.** Для кожного поля `result`, імʼя якого збігається з параметром або додатковою номенклатурою, і значення > 0: поріг за кількістю → ціна за одиницю → вартість = ціна × кількість → сума.

Результат — рядки: позиція · кількість · одиниця · поріг · ціна · вартість. Вони зберігаються знімком у виробі замовлення. Продаж — за вартістю зі знімка.

**Склад.** Стан «Очікує» (оплату) — кількість резервується. Стан «Готово» — резерв знімається, кількість списується. Скасування до «Друк» — резерв повертається. Скасування зі стану «Друк» і далі — система питає, скільки списати, і підставляє повну кількість; решта повертається. У калькуляторі менеджер бачить доступний залишок: на складі мінус резерв. Це замінює правило «списання при „Надруковано“», зокрема для рулонів. Резервуються й списуються лише складські позиції (матеріал, плівка, товар); друк, порізка й роботи — облік кількості й машини.

## Обʼєкт result
- Оголошується на початку коду з усіма полями; далі код змінює поля.
- Поле з імʼям параметра або додаткової номенклатури — кількість цієї позиції, система множить її на ціну.
- Інші поля (perSheet, sheets, items, area, meters, spine…) — довідкові, без ціни; можна додавати свої.
- Масиви `post`, `custom`, `shirts` — у тому ж порядку, що вибрані позиції. Багатосторінковий: `result.cover`, `result.block`, `result.insert` — вкладені обʼєкти.
- Картка «Результат» показує всі поля, зокрема нульові. У замовленні зберігаються і поля, і рядки з цінами.
- За 1 шт = разом ÷ усі вироби (кількість × комплекти; багатосторінковий — тираж).

## Правила
- Синтаксис: JavaScript з `let`, `const`, `if` / `else`, `for`, функціями й методами масивів (map, forEach, filter, reduce). Явні присвоєння; у шаблонах — звичайні `function`.
- Код належить калькулятору й нічого не змінює поза ним. Шаблон дає початковий код; зміна шаблону не чіпає наявні вироби. «Відновити за замовчуванням» повертає код шаблону.
- Поріг — за кількістю в одиниці виміру самої позиції (шт, арк, м², м). Виняток у системі: футболки з однієї таблиці розмірів мають спільний поріг за сумою таблиці.
- Різні плівки на лиці й звороті: по половині аркушів кожної, поріг кожної — за її кількістю.
- Поле з 0 або [] у ціну й замовлення не йде. Кількість для невибраного параметра — помилка.
- Додаткова номенклатура (`film`, `press`, `minCut`, `frame`…): позиція й імʼя; те саме імʼя — поле в `result`.
- Зарезервовані імена не можна перевизначити. Вимкнене поле в коді = помилка, калькулятор не вмикається.
- Виконує власний інтерпретатор на бекенді (AST, без eval), з лімітом кроків, без доступу до БД, мережі й файлів.
- Контрольні приклади: 2–3 на виріб, з очікуваною ціною. Розбіжність після зміни коду не дає ввімкнути виріб (рішення Володимира 23.12).

## Змінні
| Імʼя | Що це |
|---|---|
| width, height, diameter, radius | розмір, мм; radius — лише заокруглення кутів |
| quantity, sets | кількість; комплекти (у багатосторінковому — тираж) |
| material, print, cut | вибрані матеріал, друк, порізка |
| coatingFront, coatingBack | плівка на лиці й звороті; замкнено — однакові; холодна — лише лице |
| post[], custom[] | вибрані позиції груп постобробки й кастомізації (з групи — одна, напр. «2 згини»): count — 1, якщо кількість не вказують; per (item / sheet / order) |
| cover, block, insert, binding | частини (pages, material, print, coatingFront, coatingBack); скріплення: type (glue / staple / spring) |
| shirts[], places[] | рядки таблиці розмірів (quantity); положення друку (width, height) |
| cup, stretch, fixing | чашка; натяжка (так / ні); кріплення |
| bleed, gap, makeready | «Тех. вимоги»: виліт, відступ між виробами, приладка в аркушах |
| margin | поля аркуша з картки вибраної машини |
| wrap | підворот полотна, параметр «Натяжка» |

Властивості: .id; material.width, .height, .thickness; print.isRoll, .minUnits.

## Перевірені норми
Порізка листового: стоси по 25 аркушів, безкоштовно до 2 виробів на аркуші. Приладка: 2 аркуші на комплект, у багатосторінковому — на кожну частину. Підтвердив Володимир 23.12.
Порізка широкоформату — за метр контуру, одиниця опції «м». Підтвердив Володимир 24.12.

## Методи
| Метод | Повертає |
|---|---|
| itemsPerSheet(width, height, material, gap, margin) | виробів на аркуші, краща з двох орієнтацій |
| clicksPerSheet(print, material) | кліків на аркуш: сторони × одиниці за довжиною |
| contourLength(width, height, diameter, radius) | довжину контуру одного виробу, м |
| rollLength(material, width, height, amount) | метри рулону з відходами |
| rollLengthMixed(material, places, amount) | метри рулону для кількох різних розмірів |
| getPrice(item, amount) | ціну за одиницю на порозі для кількості amount — лише для порівнянь (мінімальна порізка) |
| Math.ceil, floor, round, max, min, abs, PI | як у JS |

## Нові поля, яких ще немає в номенклатурі й обладнанні
Товщина паперу (мм); характеристики групи; кількість сторін у групі покриттів; мінімальна кількість в опції обладнання (minUnits); тип скріплення; «на що рахувати» в постобробці й кастомізації.

## 1. Листовий
```js
// Результат розрахунку: усі поля видно в картці «Результат»
const result = {
  perSheet: 0,
  sheets: 0,
  items: 0,
  material: 0,
  print: 0,
  coatingFront: 0,
  coatingBack: 0,
  cut: 0,
  post: [],
  custom: []
};

// Виробів на аркуші
const itemWidth = width + bleed * 2;
const itemHeight = height + bleed * 2;
result.perSheet = itemsPerSheet(itemWidth, itemHeight, material, gap, margin);

// Аркушів і виробів на тираж
result.sheets = (Math.ceil(quantity / result.perSheet) + makeready) * sets;
result.items = quantity * sets;

// Матеріал, аркуші
result.material = result.sheets;

// Друк, кліки
result.print = result.sheets * clicksPerSheet(print, material);

// Покриття, аркуші: різні плівки — по половині
if (coatingFront) {
  result.coatingFront = result.sheets;
  if (coatingBack && coatingBack.id !== coatingFront.id) {
    result.coatingFront = result.sheets / 2;
    result.coatingBack = result.sheets / 2;
  }
}

// Порізка, стоси по 25 аркушів: до 2 виробів на аркуші безкоштовно
if (cut && result.perSheet > 2) {
  result.cut = Math.ceil(result.sheets / 25);
}

// Постобробка: на виріб, на аркуш або на замовлення
result.post = post.map(function (item) {
  if (item.per === "sheet") { return item.count * result.sheets; }
  if (item.per === "order") { return item.count; }
  return item.count * result.items;
});

// Кастомізація: на виріб або на замовлення
result.custom = custom.map(function (item) {
  if (item.per === "order") { return item.count; }
  return item.count * result.items;
});
```

## 2. Багатосторінковий
```js
// Результат розрахунку: усі поля видно в картці «Результат»
const result = {
  items: 0,
  spine: 0,
  cover: {},
  block: {},
  insert: {},
  binding: 0,
  post: [],
  custom: []
};

// Примірників на тираж
result.items = sets;

// Корінець, мм: лише для клею
if (binding.type === "glue") {
  result.spine = block.pages / 2 * block.material.thickness;
  if (insert) {
    result.spine = result.spine + insert.pages / 2 * insert.material.thickness;
  }
}

// Кількості для однієї частини: матеріал, друк, покриття
function countPart(part, partWidth, partHeight, pieces) {
  const partResult = {
    perSheet: 0,
    sheets: 0,
    material: 0,
    print: 0,
    coatingFront: 0,
    coatingBack: 0
  };
  partResult.perSheet = itemsPerSheet(partWidth + bleed * 2, partHeight + bleed * 2, part.material, gap, margin);
  partResult.sheets = Math.ceil(pieces / partResult.perSheet) + makeready;
  partResult.material = partResult.sheets;
  partResult.print = partResult.sheets * clicksPerSheet(part.print, part.material);
  if (part.coatingFront) {
    partResult.coatingFront = partResult.sheets;
    if (part.coatingBack && part.coatingBack.id !== part.coatingFront.id) {
      partResult.coatingFront = partResult.sheets / 2;
      partResult.coatingBack = partResult.sheets / 2;
    }
  }
  return partResult;
}

// Обкладинка: розворот з корінцем, для пружини — два окремі листи
if (binding.type === "spring") {
  result.cover = countPart(cover, width, height, sets * 2);
} else {
  result.cover = countPart(cover, width * 2 + result.spine, height, sets);
}

// Блок і вставка: скоба — розвороти по 4 сторінки, інакше — листи по 2
let pieceWidth = width;
let pagesInPiece = 2;
if (binding.type === "staple") {
  pieceWidth = width * 2;
  pagesInPiece = 4;
}
result.block = countPart(block, pieceWidth, height, block.pages / pagesInPiece * sets);
if (insert) {
  result.insert = countPart(insert, pieceWidth, height, insert.pages / pagesInPiece * sets);
}

// Скріплення, штуки
result.binding = sets;

// Постобробка: на примірник або на замовлення
result.post = post.map(function (item) {
  if (item.per === "order") { return item.count; }
  return item.count * result.items;
});

// Кастомізація: на примірник або на замовлення
result.custom = custom.map(function (item) {
  if (item.per === "order") { return item.count; }
  return item.count * result.items;
});
```

## 3. Наліпки
```js
// Результат розрахунку: усі поля видно в картці «Результат»
const result = {
  perSheet: 0,
  sheets: 0,
  items: 0,
  material: 0,
  print: 0,
  coatingFront: 0,
  cut: 0,
  minCut: 0,
  custom: []
};

// Наліпок на аркуші: для кола ширина і висота дорівнюють діаметру
let itemWidth = width + bleed * 2;
let itemHeight = height + bleed * 2;
if (diameter) {
  itemWidth = diameter + bleed * 2;
  itemHeight = diameter + bleed * 2;
}
result.perSheet = itemsPerSheet(itemWidth, itemHeight, material, gap, margin);

// Аркушів і наліпок на тираж
result.sheets = (Math.ceil(quantity / result.perSheet) + makeready) * sets;
result.items = quantity * sets;

// Матеріал, аркуші
result.material = result.sheets;

// Друк, кліки
result.print = result.sheets * clicksPerSheet(print, material);

// Покриття, аркуші: лише лице
if (coatingFront) {
  result.coatingFront = result.sheets;
}

// Порізка, метри контуру: якщо дешевше мінімальної — береться мінімальна
if (cut) {
  const cutMeters = contourLength(width, height, diameter, radius) * result.items;
  const cutCost = getPrice(cut, cutMeters) * cutMeters;
  const minCutCost = getPrice(minCut, sets) * sets;
  if (cutCost < minCutCost) {
    result.minCut = sets;
  } else {
    result.cut = cutMeters;
  }
}

// Кастомізація: на виріб або на замовлення
result.custom = custom.map(function (item) {
  if (item.per === "order") { return item.count; }
  return item.count * result.items;
});
```

## 4. Широкоформат
```js
// Результат розрахунку: усі поля видно в картці «Результат»
const result = {
  items: 0,
  meters: 0,
  area: 0,
  material: 0,
  print: 0,
  coatingFront: 0,
  cut: 0
};

// Метри рулону з відходами і площа
result.items = quantity * sets;
result.meters = rollLength(material, width + bleed * 2, height + bleed * 2, result.items);
result.area = result.meters * material.width / 1000;

// Матеріал, м²
result.material = result.area;

// Друк, м²
result.print = result.area;

// Покриття, м²: лише лице
if (coatingFront) {
  result.coatingFront = result.area;
}

// Порізка, метри периметра
if (cut) {
  result.cut = contourLength(width, height, diameter, radius) * result.items;
}
```

## 5. Футболка
```js
// Результат розрахунку: усі поля видно в картці «Результат»
const result = {
  items: 0,
  shirts: [],
  film: 0,
  print: 0,
  press: 0
};

// Футболки, штуки за таблицею розмірів
result.shirts = shirts.map(function (row) {
  return row.quantity;
});
result.items = shirts.reduce(function (sum, row) {
  return sum + row.quantity;
}, 0);

// Друк
if (print.isRoll) {
  // DTF: метри плівки, не менше мінімуму обладнання
  const meters = rollLengthMixed(film, places, result.items);
  result.film = Math.max(meters, print.minUnits);
  result.print = result.film;
} else {
  // DTG: площа всіх друків, м²
  result.print = places.reduce(function (sum, place) {
    return sum + place.width * place.height / 1000000 * result.items;
  }, 0);
}

// Прес-принт, штуки: за кожне положення друку
result.press = places.length * result.items;
```

## 6. Чашка
```js
// Результат розрахунку: усі поля видно в картці «Результат»
const result = {
  cup: 0
};

// Чашки, штуки: ціна чашки вже з друком
result.cup = quantity;
```

## 7. Полотно
```js
// Результат розрахунку: усі поля видно в картці «Результат»
const result = {
  meters: 0,
  area: 0,
  material: 0,
  print: 0,
  frame: 0,
  fixing: 0
};

// Розмір друку: з натяжкою додаються підвороти
let printWidth = width;
let printHeight = height;
if (stretch) {
  printWidth = width + wrap * 2;
  printHeight = height + wrap * 2;
}
result.meters = rollLength(material, printWidth, printHeight, quantity);
result.area = result.meters * material.width / 1000;

// Полотно, м²
result.material = result.area;

// Друк, м²
result.print = result.area;

// Підрамник (метри) і кріплення (штуки): лише з натяжкою
if (stretch) {
  result.frame = (width + height) * 2 / 1000 * quantity;
  if (fixing) {
    result.fixing = quantity;
  }
}
```

