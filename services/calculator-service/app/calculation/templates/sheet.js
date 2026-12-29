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
