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
