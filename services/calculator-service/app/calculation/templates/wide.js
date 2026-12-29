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

// Порізка, метри периметра: вгору до 1 м
if (cut) {
  const cutMeters = contourLength(width, height, diameter, radius) * result.items;
  result.cut = Math.ceil(Math.round(cutMeters * 1000) / 1000);
}
