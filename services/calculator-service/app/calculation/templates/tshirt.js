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
