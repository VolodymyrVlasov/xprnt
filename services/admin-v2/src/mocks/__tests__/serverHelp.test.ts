/** The bot of order-service reads copies of the help: they must say what the section says. Write them anew with UPDATE_HELP=1. */
import { readFileSync, writeFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import { HELP } from '@/features/help/topics'

import { seedProcesses } from '../data/helpProcesses'

const topics = () =>
  Object.fromEntries(
    Object.entries(HELP).map(([key, t]) => [key, { title: t.title, intro: t.intro, note: t.note, sections: t.sections.map((s) => ({ h: s.h, items: s.items })) }]),
  )

describe('copies of the help in order-service', () => {
  it.each([
    ['help_topics.json', topics],
    ['help_processes.json', seedProcesses],
  ])('%s — run `UPDATE_HELP=1 npx vitest run serverHelp` if it differs', (name, make) => {
    const path = new URL(`../../../../order-service/src/${name}`, import.meta.url)
    const now = JSON.parse(JSON.stringify(make())) as unknown
    if (process.env.UPDATE_HELP) writeFileSync(path, `${JSON.stringify(now, null, 1)}\n`)
    expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual(now)
  })
})
