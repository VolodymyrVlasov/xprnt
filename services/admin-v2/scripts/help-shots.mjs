/**
 * Pictures of «Довідка»: opens the program on sample data and saves public/help/<name>.webp (computer)
 * and <name>-phone.webp. Run after a screen changes:
 *   npx vite --port 3009            (in one terminal, with mocks)
 *   node scripts/help-shots.mjs     (all pictures) or: node scripts/help-shots.mjs mod-np bank
 * Needs Playwright with Chromium on the machine; it is not a dependency of the app.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'

const { chromium } = createRequire(import.meta.url)('playwright')
const BASE = process.env.BASE_URL ?? 'http://localhost:3009'
const OUT = path.resolve(import.meta.dirname, '../public/help')

const MODULES = ['kasa', 'privat', 'mono', 'liqpay', 'monopay', 'terminal', 'np', 'telegram', 'email', 'sms', 'edo', 'ai', 'google', 'baf']
/** name → address, and what to do there before the picture */
const SHOTS = {
  ...Object.fromEntries(MODULES.map((id) => [`mod-${id}`, { to: `/system/modules/${id}` }])),
  bank: { to: '/bank' },
  'sc-client-section': { to: '/clients', act: (p) => p.getByRole('button', { name: 'Новий контакт' }).click() },
  'sc-client-order': { to: '/orders/new', act: (p) => p.getByText('Контакт · Платник').first().click() },
  'sc-client-chat': { to: '/chats', act: (p) => p.getByText('@ranok.coffee').first().click() },
  'sc-order-new': { to: '/orders/new' },
  'sc-pay-cash': { to: '/cash', act: (p) => p.getByText('W-2479').first().click() },
  'sc-pay-order': { to: '/orders/W-2479', act: (p) => p.getByText('Оплата', { exact: true }).first().click() },
  'sc-fiscal-errors': { to: '/cash', act: (p) => p.getByText(/^Помилки/).first().click() },
  'sc-flow-journal': { to: '/orders', act: (p) => p.getByText('W-2481').first().waitFor() },
  'sc-flow-order': { to: '/orders/W-2479' },
}

const only = process.argv.slice(2)
const names = Object.keys(SHOTS).filter((n) => !only.length || only.includes(n))
const SIZES = [
  { suffix: '', viewport: { width: 1440, height: 900 }, width: 1440 },
  { suffix: '-phone', viewport: { width: 390, height: 844 }, width: 585, hasTouch: true, isMobile: true },
]

mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch()
for (const { suffix, width, ...size } of SIZES) {
  const page = await browser.newPage({ ...size, deviceScaleFactor: size.isMobile ? 1.5 : 1, locale: 'uk-UA' })
  page.setDefaultTimeout(8000)
  await page.goto(`${BASE}/login`)
  await page.locator('input').first().fill('admin@xprnt.ua')
  await page.locator('input[type=password]').fill('password-of-the-sample')
  await page.keyboard.press('Enter')
  await page.waitForURL((u) => !u.pathname.startsWith('/login'))
  for (const name of names) {
    const { to, act } = SHOTS[name]
    // inside the app, so that the sample data made on the way stays
    await page.evaluate((to) => (history.pushState({}, '', to), dispatchEvent(new PopStateEvent('popstate'))), to)
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(900)
    if (act)
      try {
        await act(page)
        await page.waitForTimeout(700)
      } catch (e) {
        console.error(`${name + suffix}: ${e.message.split('\n')[0]}`)
        process.exitCode = 1
        continue
      }
    await page.mouse.move(0, 0)
    const png = await page.screenshot()
    // the browser itself makes webp of it
    const data = await page.evaluate(
      async ([src, w]) => {
        const img = new Image()
        img.src = src
        await img.decode()
        const c = document.createElement('canvas')
        c.width = w
        c.height = Math.round((img.height * w) / img.width)
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height)
        return c.toDataURL('image/webp', 0.82)
      },
      [`data:image/png;base64,${png.toString('base64')}`, width],
    )
    writeFileSync(path.join(OUT, `${name}${suffix}.webp`), Buffer.from(data.split(',')[1], 'base64'))
    console.log(name + suffix)
  }
  await page.close()
}
await browser.close()
