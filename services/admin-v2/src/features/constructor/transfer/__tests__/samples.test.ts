/** The sample calculators of the prototype as files to import, one per product. WRITE=1 renews them. */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'

import { expect, it, vi } from 'vitest'


import { buildFile, fileName } from '../model'

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined })
const { seedConstructorProducts } = await import('@/mocks/data/products')
const { productSources } = await import('@/mocks/products')

const DIR = 'samples/calculators'

it('the sample files are the sample products', () => {
  const src = productSources()
  const files = new Map(seedConstructorProducts(new Date('2026-12-30T12:00:00Z')).map((p) => [fileName(p.name), `${JSON.stringify(buildFile(p, src), null, 1)}\n`]))
  if (process.env.WRITE) {
    mkdirSync(DIR, { recursive: true })
    for (const [name, text] of files) writeFileSync(`${DIR}/${name}`, text)
  }
  expect(readdirSync(DIR).sort()).toEqual([...files.keys()].sort())
  for (const [name, text] of files) expect(JSON.parse(readFileSync(`${DIR}/${name}`, 'utf8')), name).toEqual(JSON.parse(text))
})
