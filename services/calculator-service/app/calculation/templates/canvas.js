// Результат розрахунку: усі поля видно в картці «Результат»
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
