/**
 * Default calculation code of the 7 templates — copied verbatim from docs/admin-design/specs/16-cnst-formulas.md
 * (версія від 26.12.2026). Do not edit by hand: a template change never changes existing products.
 */
export type TemplateKey = 'sheet' | 'booklet' | 'sticker' | 'wide' | 'tshirt' | 'cup' | 'canvas'

export const TEMPLATE_CODE: Record<TemplateKey, string> = {
  sheet: `// Результат розрахунку: усі поля видно в картці «Результат»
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

// Приладка, аркуші: лише якщо є двосторонній друк, покриття або постобробка
let extraSheets = 0;
if (print.sides === 2 || coatingFront || post.length > 0) {
  extraSheets = makeready;
}

// Аркушів і виробів на тираж
result.sheets = (Math.ceil(quantity / result.perSheet) + extraSheets) * sets;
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
`,
  booklet: `// Результат розрахунку: усі поля видно в картці «Результат»
const result = {
  items: 0,
  spine: 0,
  cover: {},
  block: {},
  inserts: [],
  binding: 0,
  post: [],
  custom: []
};

// Примірників на тираж
result.items = sets;

// Корінець, мм: лише для клею
if (binding.type === "glue") {
  result.spine = block.pages / 2 * block.material.thickness;
  inserts.forEach(function (part) {
    result.spine = result.spine + part.pages / 2 * part.material.thickness;
  });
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
  // Приладка: лише якщо є двосторонній друк, покриття або постобробка
  let extraSheets = 0;
  if (part.print.sides === 2 || part.coatingFront || post.length > 0) {
    extraSheets = makeready;
  }
  partResult.sheets = Math.ceil(pieces / partResult.perSheet) + extraSheets;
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
result.inserts = inserts.map(function (part) {
  return countPart(part, pieceWidth, height, part.pages / pagesInPiece * sets);
});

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
`,
  sticker: `// Результат розрахунку: усі поля видно в картці «Результат»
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

// Прямокутні kiss-cut: наліпки впритул, сусідні мають спільну лінію різу
let grid = null;
if (cut && cut.type === "kiss" && !diameter && !radius) {
  grid = gridPerSheet(width, height, material, bleed, margin);
  result.perSheet = grid.columns * grid.rows;
}

// Приладка, аркуші: лише якщо є двосторонній друк або покриття
let extraSheets = 0;
if (print.sides === 2 || coatingFront) {
  extraSheets = makeready;
}

// Аркушів і наліпок на тираж
result.sheets = (Math.ceil(quantity / result.perSheet) + extraSheets) * sets;
const printedItems = Math.ceil(quantity / result.perSheet) * result.perSheet * sets;
result.items = quantity * sets;
if (cut && cut.type === "kiss") {
  // Kiss-cut видають аркушами: кількість кратна аркушу, вгору
  result.items = printedItems;
}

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
  let itemMeters = 0;
  if (cut.type === "pack") {
    // Стікерпак: метри на пак за сумою сторін
    const sides = width + height;
    itemMeters = 1.4;
    if (sides >= 255) { itemMeters = 1.8; }
    if (sides >= 360) { itemMeters = 2.2; }
    if (sides >= 510) { itemMeters = 2.8; }
    if (sides >= 720) { itemMeters = 3.5; }
  } else if (grid) {
    // Лінії сітки виходять за крайні наліпки на 1 мм з кожного боку; метри на одну наліпку
    const vertical = (grid.columns + 1) * (grid.rows * grid.height + 2);
    const horizontal = (grid.rows + 1) * (grid.columns * grid.width + 2);
    itemMeters = (vertical + horizontal) / 1000 / result.perSheet;
  } else {
    itemMeters = contourLength(width, height, diameter, radius);
    if (cut.type === "die") {
      // Другий контур: підкладка, на 1 мм далі з кожного боку
      if (diameter) {
        itemMeters += contourLength(0, 0, diameter + 2, 0);
      } else {
        itemMeters += contourLength(width + 2, height + 2, 0, radius ? radius + 1 : 0);
      }
    }
  }
  // Ріжуться повні аркуші. Вгору до 1 м; round прибирає похибку дробів, щоб рівні 140 м не стали 141
  const cutMeters = Math.ceil(Math.round(itemMeters * printedItems * 1000) / 1000);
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
`,
  wide: `// Результат розрахунку: усі поля видно в картці «Результат»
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

// Порізка, метри периметра: вгору до 1 м
if (cut) {
  const cutMeters = contourLength(width, height, diameter, radius) * result.items;
  result.cut = Math.ceil(Math.round(cutMeters * 1000) / 1000);
}
`,
  tshirt: `// Результат розрахунку: усі поля видно в картці «Результат»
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

// Друк: без жодного положення футболка без друку
if (places.length === 0) {
  result.print = 0;
} else if (print.isRoll) {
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
`,
  cup: `// Результат розрахунку: усі поля видно в картці «Результат»
const result = {
  cup: 0
};

// Чашки, штуки: ціна чашки вже з друком
result.cup = quantity;
`,
  canvas: `// Результат розрахунку: усі поля видно в картці «Результат»
const result = {
  items: 0,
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
result.items = quantity * sets;
result.meters = rollLength(material, printWidth, printHeight, result.items);
result.area = result.meters * material.width / 1000;

// Полотно, м²
result.material = result.area;

// Друк, м²
result.print = result.area;

// Підрамник (метри) і кріплення (штуки): лише з натяжкою
if (stretch) {
  result.frame = (width + height) * 2 / 1000 * result.items;
  if (fixing) {
    result.fixing = result.items;
  }
}
`,
}
