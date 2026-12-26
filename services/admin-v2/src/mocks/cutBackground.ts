/** Mock of «Видалити фон»: clears what is connected to the edges and close to their colour. The real one is a service. */
const NEAR = 42

/** returns the share of cleared pixels; changes `data` in place */
export function cutBackground(data: Uint8ClampedArray, width: number, height: number): number {
  const seen = new Uint8Array(width * height)
  const stack: number[] = []
  // the usual colour of the four corners
  const corners = [0, width - 1, (height - 1) * width, height * width - 1].map((i) => [data[i * 4], data[i * 4 + 1], data[i * 4 + 2]])
  const near = (i: number) => data[i * 4 + 3] < 16 || corners.some((c) => Math.hypot(data[i * 4] - c[0], data[i * 4 + 1] - c[1], data[i * 4 + 2] - c[2]) < NEAR)
  const push = (x: number, y: number) => {
    const i = y * width + x
    if (x < 0 || y < 0 || x >= width || y >= height || seen[i] || !near(i)) return
    seen[i] = 1
    stack.push(i)
  }
  for (let x = 0; x < width; x++) {
    push(x, 0)
    push(x, height - 1)
  }
  for (let y = 0; y < height; y++) {
    push(0, y)
    push(width - 1, y)
  }
  let cleared = 0
  while (stack.length) {
    const i = stack.pop()!
    data[i * 4 + 3] = 0
    cleared++
    const x = i % width
    const y = (i - x) / width
    push(x + 1, y)
    push(x - 1, y)
    push(x, y + 1)
    push(x, y - 1)
  }
  return cleared / (width * height)
}
