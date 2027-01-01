/** Product Designer and «Лекала» on the real server: what leaves the mocks and what still waits. */
import type { RequestHandler } from 'msw'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

// every case loads all the mocks anew: 3–5 s on the CI machine, close to the usual limit of 5 s
vi.setConfig({ testTimeout: 20_000 })

const ALL = 'people,clients,catalog,products,orders,modules'

beforeEach(() => {
  vi.resetModules()
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined })
  vi.stubGlobal('location', { origin: 'http://localhost' })
})
afterEach(() => vi.unstubAllEnvs())
const left = async (words: string) => {
  vi.stubEnv('VITE_REAL_API', words)
  const { handlers } = await import('../handlers')
  const { withoutReal } = await import('../real')
  return withoutReal(handlers).map((h: RequestHandler) => String((h.info as { path?: unknown }).path).replace('/api/v1', ''))
}
const OURS = /^\/(designs|garment-templates|preflight|imposition)|\/run$/

it('files, designs and shirts are answered by the server', async () => {
  expect((await left(`${ALL},layouts`)).filter((p) => OURS.test(p))).toEqual([])
})
it('without the word, or without the modules, they stay samples', async () => {
  for (const words of [ALL, 'people,clients,catalog,products,orders,layouts']) {
    vi.resetModules()
    expect(await left(words)).toEqual(expect.arrayContaining(['/designs/files', '/designs/:id', '/garment-templates', '/modules/:id/run', '/preflight', '/imposition']))
  }
})
