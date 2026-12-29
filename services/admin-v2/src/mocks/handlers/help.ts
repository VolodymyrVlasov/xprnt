import { http, HttpResponse } from 'msw'

import { HELP } from '@/features/help/content'
import type { OpenQuestion, Process, ProcessInput } from '@/features/help/types'
import { ROLE_LABEL } from '@/lib/permissions'
import type { User } from '@/types'

import { answerHelp } from '../helpModel'
import { helpStore } from '../helpStore'
import { activeModules } from '../moduleStore'
import { API, error, handle } from './utils'

const isAdmin = (u: User) => u.role.role === 'admin'
const admin = (resolver: Parameters<typeof handle>[0]) => handle((ctx) => (isAdmin(ctx.user) ? resolver(ctx) : error(403, 'Недостатньо прав')))
const same = (a: string, b: string) => a.trim().toLowerCase().replace(/[?!.\s]+$/, '') === b.trim().toLowerCase().replace(/[?!.\s]+$/, '')

/** what is saved, or why not */
function read(b: ProcessInput): Pick<Process, 'title' | 'sections' | 'published'> | string {
  const title = b.title.trim()
  const sections = b.sections.map((s) => ({ h: s.h.trim(), items: s.items.map((x) => x.trim()).filter(Boolean) })).filter((s) => s.h || s.items.length)
  if (!title) return 'Вкажіть назву'
  if (!sections.length) return 'Додайте текст'
  if (sections.some((s) => !s.h || !s.items.length)) return 'У кожній частині потрібні заголовок і текст'
  return { title, sections, published: b.published }
}
const close = (id: string | undefined) => helpStore.get().questions.filter((q) => q.id !== id)

export const helpHandlers = [
  http.get(`${API}/help/processes`, handle(({ user }) => HttpResponse.json(helpStore.get().processes.filter((p) => p.published || isAdmin(user))))),
  http.post(
    `${API}/help/processes`,
    admin(async ({ request }) => {
      const b = (await request.json()) as ProcessInput
      const v = read(b)
      if (typeof v === 'string') return error(422, v)
      const next: Process = { ...v, id: crypto.randomUUID().slice(0, 8), updatedAt: new Date().toISOString() }
      helpStore.set({ processes: [...helpStore.get().processes, next], questions: close(b.questionId) })
      return HttpResponse.json(next, { status: 201 })
    }),
  ),
  http.put(
    `${API}/help/processes/:id`,
    admin(async ({ params, request }) => {
      const { processes } = helpStore.get()
      if (!processes.some((p) => p.id === params.id)) return error(404, 'Процес не знайдено')
      const v = read((await request.json()) as ProcessInput)
      if (typeof v === 'string') return error(422, v)
      const next: Process = { ...v, id: String(params.id), updatedAt: new Date().toISOString() }
      helpStore.set({ processes: processes.map((p) => (p.id === next.id ? next : p)) })
      return HttpResponse.json(next)
    }),
  ),
  http.delete(
    `${API}/help/processes/:id`,
    admin(({ params }) => {
      helpStore.set({ processes: helpStore.get().processes.filter((p) => p.id !== params.id) })
      return new HttpResponse(null, { status: 204 })
    }),
  ),

  http.post(
    `${API}/help/ask`,
    handle(async ({ request, user }) => {
      if (!activeModules().includes('ai.help')) return error(409, 'Відповіді ШІ вимкнено')
      const { question, page } = (await request.json()) as { question: string; page: string }
      const text = question.trim()
      if (text.length < 3) return error(422, 'Напишіть питання')
      const a = answerHelp(text, page, helpStore.get().processes)
      if (a.kind === 'none') {
        const { questions } = helpStore.get()
        const was = questions.find((q) => same(q.text, text))
        const at = new Date().toISOString()
        const q: OpenQuestion = was ? { ...was, at, count: was.count + 1 } : { id: crypto.randomUUID(), text, page: HELP[page]?.title ?? HELP.Layout.title, author: ROLE_LABEL[user.role.role], at, count: 1 }
        helpStore.set({ questions: [q, ...questions.filter((x) => x !== was)] })
      }
      return HttpResponse.json(a)
    }),
  ),
  http.get(`${API}/help/questions`, admin(() => HttpResponse.json(helpStore.get().questions))),
  http.delete(
    `${API}/help/questions/:id`,
    admin(({ params }) => {
      helpStore.set({ questions: close(String(params.id)) })
      return new HttpResponse(null, { status: 204 })
    }),
  ),
]
