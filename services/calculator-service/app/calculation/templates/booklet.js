// Результат розрахунку: усі поля видно в картці «Результат»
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
