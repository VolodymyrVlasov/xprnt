import { describe, expect, it } from 'vitest'

import { ConfigError, num, parseConfig, SAMPLE } from '../format'

describe('base configuration file', () => {
  it('reads the sample: a row per section by the names of the columns', () => {
    const c = parseConfig(SAMPLE)
    expect(c['ОБЛАДНАННЯ'][0].get('Назва')).toBe('Принтер')
    expect(c['НАЦІНКИ'].map((r) => r.get('1'))).toEqual(['8', '5'])
    expect(c['КЛІЄНТИ'][0].get('Телефон')).toBe('+380 50 000 00 00')
  })
  it('refuses another file and an unknown section', () => {
    expect(() => parseConfig('Код;Назва\n1;a')).toThrow(ConfigError)
    expect(() => parseConfig('[СКЛАД]\na;b')).toThrow(ConfigError)
  })
  it('reads numbers with a decimal comma', () => {
    expect(num('1 840,50')).toBe(1840.5)
    expect(num('')).toBeNull()
    expect(num('abc')).toBeNaN()
  })
})
