/**
 * Default calculation code of the 7 templates — copied verbatim from docs/admin-design/specs/16-cnst-formulas.md
 * (чернетка 23.12.2026, версія 4). Do not edit by hand: a template change never changes existing products.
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
`,
  booklet: `// Результат розрахунку: усі поля видно в картці «Результат»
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

// Порізка, метри периметра
if (cut) {
  result.cut = contourLength(width, height, diameter, radius) * result.items;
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
`,
}
