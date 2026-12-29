/** «Довідка»: answers only from the help and the published processes (specs/47-about.md). */
import { getResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { AskAnswer, OpenQuestion, Process } from '@/features/help/types'

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined })
vi.mock('msw', async (load) => ({ ...(await load<typeof import('msw')>()), delay: async () => undefined }))

const { handlers } = await import('../handlers')
const dbs = await import('../db')
const { helpStore } = await import('../helpStore')
const { settingsStore } = await import('../settingsStore')
const { chatStore } = await import('../chatStore')
const { makeToken } = await import('../handlers/utils')

async function call<T>(role: 'admin' | 'manager', method: string, path: string, body?: unknown): Promise<{ status: number; body: T }> {
  const r = await getResponse(handlers, new Request(`http://localhost/api/v1${path}`, { method, headers: { Authorization: `Bearer ${makeToken(dbs.userByRole(role).id)}` }, body: body === undefined ? undefined : JSON.stringify(body) }), { baseUrl: 'http://localhost' })
  return { status: r!.status, body: (await r!.json().catch(() => null)) as T }
}
const ask = async (question: string, page = 'Orders') => (await call<AskAnswer>('manager', 'POST', '/help/ask', { question, page })).body
const source = async (question: string) => {
  const a = await ask(question)
  return a.kind === 'answer' ? `${a.sources[0].key} ${a.sources[0].h}` : a.kind
}
const questions = async () => (await call<OpenQuestion[]>('admin', 'GET', '/help/questions')).body
const reset = () => {
  helpStore.reset()
  settingsStore.reset()
  chatStore.reset()
}
beforeEach(reset)
afterEach(reset)

describe('answers', () => {
  it('come from the help and the processes, with the topic they are taken from', async () => {
    expect(await source('Як вимкнути модуль?')).toBe('Modules Вимкнути модуль')
    expect(await source('Скільки чекати після холодної ламінації?')).toBe('p-drying Скільки чекати')
    expect(await source('Коли буде готове роздрібне замовлення?')).toBe('p-terms Роздрібне замовлення')
  })
  it('data of orders, clients and prices is refused and does not go to the admin', async () => {
    const was = (await questions()).length
    for (const q of ['Де замовлення W-0012?', 'Скільки коштує 100 візиток?', 'що з О-0007']) expect(await source(q)).toBe('data')
    expect(await questions()).toHaveLength(was)
  })
  it('a question the topics do not answer goes to the admin once, with a count', async () => {
    expect(await source('Чи можна приходити з собакою?')).toBe('none')
    expect(await source('чи можна приходити з собакою')).toBe('none')
    expect((await questions())[0]).toMatchObject({ text: 'Чи можна приходити з собакою?', count: 2, page: 'Журнал замовлень' })
    expect((await call('manager', 'GET', '/help/questions')).status).toBe(403)
  })
  it('stop with the AI module or with its function', async () => {
    chatStore.get().settings.ai.features.help = false
    expect((await call('manager', 'POST', '/help/ask', { question: 'Як вимкнути модуль?', page: 'Orders' })).status).toBe(409)
    chatStore.reset()
    await call('admin', 'PUT', '/modules/ai', { enabled: false })
    expect((await call('manager', 'POST', '/help/ask', { question: 'Як вимкнути модуль?', page: 'Orders' })).status).toBe(409)
    expect((await call('manager', 'GET', '/help/processes')).status).toBe(200)
  })
})

describe('processes', () => {
  const body = { title: 'Відвідувачі з тваринами', sections: [{ h: 'Собака в офісі', items: ['Можна приходити з собакою на повідку.', ' '] }] }
  it('a draft is seen only by the admin and is not used in the answers', async () => {
    const made = (await call<Process>('admin', 'POST', '/help/processes', { ...body, published: false })).body
    expect((await call<Process[]>('manager', 'GET', '/help/processes')).body.some((p) => !p.published)).toBe(false)
    expect(await source('Чи можна приходити з собакою?')).toBe('none')
    await call('admin', 'PUT', `/help/processes/${made.id}`, { ...body, published: true })
    expect(await source('Чи можна приходити з собакою?')).toBe(`p-${made.id} Собака в офісі`)
  })
  it('a new process closes its question; empty lines are dropped', async () => {
    const [q] = await questions()
    const made = (await call<Process>('admin', 'POST', '/help/processes', { ...body, published: true, questionId: q.id })).body
    expect(made.sections[0].items).toHaveLength(1)
    expect((await questions()).some((x) => x.id === q.id)).toBe(false)
  })
  it('only the admin writes them, a part needs a heading and a text', async () => {
    expect((await call('manager', 'POST', '/help/processes', { ...body, published: true })).status).toBe(403)
    expect((await call('admin', 'POST', '/help/processes', { ...body, sections: [{ h: 'Без тексту', items: [] }], published: true })).status).toBe(422)
  })
  it('no published first text holds a guess', () => {
    expect(helpStore.get().processes.filter((p) => p.published && JSON.stringify(p).includes('Припущення'))).toEqual([])
  })
})
