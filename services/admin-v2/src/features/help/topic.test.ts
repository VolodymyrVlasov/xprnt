import { expect, it } from 'vitest'

import { HELP } from './content'
import { HELP_GROUPS } from './topic'

it('every topic stands once in the section; «Про програму» has its own place', () => {
  expect([...HELP_GROUPS.flatMap((g) => g.keys), 'About'].sort()).toEqual(Object.keys(HELP).sort())
})
