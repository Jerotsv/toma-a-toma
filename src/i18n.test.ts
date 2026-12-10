import { describe, expect, it } from 'vitest'
import { dicts } from './i18n'

function keys(o: object, prefix = ''): string[] {
  return Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? keys(v, `${prefix}${k}.`) : [`${prefix}${k}`]))
}

describe('textos', () => {
  it('español e inglés tienen las mismas claves y ninguna vacía', () => {
    expect(keys(dicts.en).sort()).toEqual(keys(dicts.es).sort())
    for (const d of Object.values(dicts)) {
      for (const [k, v] of Object.entries(d)) if (typeof v === 'string') expect(v.trim(), k).not.toBe('')
    }
  })

  it('el tiempo que falta se lee bien', () => {
    expect(dicts.es.in(5, 7)).toBe('en 5 h 07')
    expect(dicts.es.in(0, 40)).toBe('en 40 min')
    expect(dicts.en.in(1, 0)).toBe('in 1 h 00')
  })

  it('las horas van en formato de 24 h', () => {
    const d = new Date('2026-07-14T20:05:00')
    expect(dicts.es.clock(d)).toBe('20:05')
    expect(dicts.en.clock(d)).toBe('20:05')
  })
})
