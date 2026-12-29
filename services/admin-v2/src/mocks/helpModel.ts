/**
 * Stands in for the model of the server: finds the section of the help that shares most words with the question.
 * It does not understand the question, so it is only good for examples.
 */
import { HELP } from '@/features/help/content'
import { processKey } from '@/features/help/topic'
import type { AskAnswer, AskSource, Process } from '@/features/help/types'

/** words that say nothing about the subject */
const STOP = new Set('або але без був буде вже від він вона вони все всі для його коли куди можна мені моя нам нас наш ніж під при про прошу раз саме свій скільки собі таке також там тут треба хто цей цього чого чому чи що щоб яка який якій якого яких якщо яку як зробити зробить потрібно робити роблю хочу програма програмі'.split(' '))
const wordsOf = (s: string) => [...new Set(s.toLowerCase().replace(/[ʼ'’`]/g, '').match(/[а-яіїєґa-z0-9]+/g) ?? [])].filter((w) => w.length > 2 && !STOP.has(w))
/** endings change, so words are compared by their beginning */
function alike(a: string, b: string): boolean {
  const need = Math.max(3, Math.min(5, Math.min(a.length, b.length) - 1))
  return a.slice(0, need) === b.slice(0, need)
}

/** the bot sees no orders, clients or prices */
const DATA = /(?:^|[^\p{L}])(?:[woо]|зв)-?\d{2,}|скільки (?:коштує|коштуватиме|винен|винна|заборгував)|(?:яка|яку) ціна|де (?:моє |зараз )?замовлення/iu

interface Part extends AskSource {
  items: string[]
  words: string[]
  head: string[]
}
function partsOf(processes: Process[]): Part[] {
  const topics = [...processes.filter((p) => p.published).map((p) => ({ key: processKey(p.id), title: p.title, sections: p.sections })), ...Object.entries(HELP).map(([key, t]) => ({ key, title: t.title, sections: t.sections }))]
  return topics.flatMap((t) => t.sections.map((s) => ({ key: t.key, title: t.title, h: s.h, items: s.items, head: wordsOf(`${t.title} ${s.h}`), words: wordsOf([t.title, s.h, ...s.items].join(' ')) })))
}

export function answerHelp(question: string, page: string, processes: Process[]): AskAnswer {
  if (DATA.test(question)) return { kind: 'data' }
  const parts = partsOf(processes)
  const asked = wordsOf(question)
  const has = (list: string[], w: string) => list.some((x) => alike(x, w))
  // a rare word says more than a frequent one
  const weights = asked.map((w) => Math.log((parts.length + 1) / (1 + parts.filter((p) => has(p.words, w)).length)))
  const all = weights.reduce((n, x) => n + x, 0)
  const found = parts.map((p) => {
    const hit = asked.reduce((n, w, i) => n + (has(p.words, w) ? weights[i] : 0), 0)
    const head = asked.reduce((n, w, i) => n + (has(p.head, w) ? weights[i] : 0), 0)
    return { p, hit, score: ((hit + head) / (1 + p.words.length / 120)) * (p.key === page ? 1.15 : 1), head }
  })
  const best = found.reduce((a, b) => (b.score > a.score ? b : a))
  // most of the question must be there, and its subject in the heading
  if (!all || best.hit / all < 0.7 || !best.head) return { kind: 'none' }
  const { key, title, h, items } = best.p
  // a long section: only the lines with words of the question
  const lines = items.length > 5 ? items.filter((x) => asked.some((w) => has(wordsOf(x), w))).slice(0, 5) : items
  return { kind: 'answer', steps: key in HELP, lines, sources: [{ key, title, h }] }
}
