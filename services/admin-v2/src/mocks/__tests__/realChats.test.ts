/** «Чати» on the real server: what leaves the mocks and what still waits. */
import { http, type RequestHandler } from 'msw'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const ALL = 'people,clients,catalog,products,orders,modules,settings'
const paths = (l: RequestHandler[]) => l.map((h) => String((h.info as { path?: unknown }).path).replace('/api/v1', ''))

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
  const { SERVER_MODULES } = await import('../bridge')
  return { paths: paths(withoutReal(handlers)), modules: SERVER_MODULES }
}

it('conversations, the bell and the queue of messages are answered by the server', async () => {
  const r = await left(`${ALL},chats`)
  expect(r.paths.filter((p) => /^\/(chats|notifications|outbox)|client-message/.test(p))).toEqual([])
  expect(r.modules).toEqual(expect.arrayContaining(['telegram', 'email', 'viber']))
})
it('without the word the chats are samples, the queue is of the real orders', async () => {
  const r = await left(ALL)
  expect(r.paths).toContain('/chats')
  expect(r.paths).toContain('/notifications')
  expect(r.paths).not.toContain('/outbox')
  expect(r.modules).not.toContain('telegram')
})
it('chats without the orders stay samples', async () => {
  expect((await left('people,modules,settings,chats')).paths).toContain('/chats')
})
it('the menu counts unread messages of the server', async () => {
  vi.stubEnv('VITE_REAL_API', `${ALL},chats`)
  const { getResponse } = await import('msw')
  const { orderBridge } = await import('../bridge')
  const { userByRole } = await import('../db')
  const { makeToken } = await import('../handlers/utils')
  vi.stubGlobal('fetch', async (r: Request) => Response.json(r.url.includes('/chats/unread') ? { clients: 2, internal: 3 } : { total: 7, items: [] }))
  const r = await getResponse([...orderBridge, http.all('*', () => Response.json({}))], new Request('http://localhost/api/v1/nav/counters', { headers: { Authorization: `Bearer ${makeToken(userByRole('admin').id)}` } }), { baseUrl: 'http://localhost' })
  expect(await r!.json()).toMatchObject({ orders: 7, chats: 5 })
})
