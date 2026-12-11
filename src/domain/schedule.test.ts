import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { alternateTurn, dayEnd, dayStart, dosesToday, isToday, isTooEarly, recentByOther, slotOf, statusOf, timeLeft } from './schedule'
import type { Dose, Medicine } from './types'

const at = (s: string) => new Date(`2026-07-14T${s}:00`)
const iso = (s: string) => at(s).toISOString()

const fixed = (over: Partial<Medicine> = {}): Medicine => ({
  id: 'm', patientId: 'p', name: 'Amoxicilina', amount: '5 ml', kind: 'fixed', everyHours: 8,
  startsAt: iso('09:00'), days: 7, ...over,
})
const asNeeded = (over: Partial<Medicine> = {}): Medicine => ({
  id: 'f', patientId: 'p', name: 'Dalsy', amount: '5 ml', kind: 'asNeeded', everyHours: 6,
  startsAt: iso('00:00'), days: null, ...over,
})
const dose = (time: string, by = 'Mamá', medicineId = 'm'): Dose => ({ id: `${medicineId}-${time}`, medicineId, at: iso(time), by })

describe('pauta fija', () => {
  it('la primera toma es la hora de inicio', () => {
    const s = statusOf(fixed(), [], at('08:00'))
    expect(s.state).toBe('wait')
    expect(s.nextAt).toEqual(at('09:00'))
  })

  it('la siguiente cuenta desde la toma real: si se dio tarde, se retrasa', () => {
    const s = statusOf(fixed(), [dose('10:00')], at('12:00'))
    expect(s.nextAt).toEqual(at('18:00')) // no a las 17:00
    expect(s.last?.by).toBe('Mamá')
  })

  it('toca ahora y, pasados 15 minutos, está retrasada', () => {
    expect(statusOf(fixed(), [dose('09:00')], at('17:05')).state).toBe('due')
    expect(statusOf(fixed(), [dose('09:00')], at('17:20')).state).toBe('late')
  })

  it('un administrador puede adelantar la próxima; vale hasta la siguiente toma', () => {
    const moved = fixed({ nextOverride: { at: iso('15:30'), setAt: iso('12:00'), by: 'Jero' } })
    const s = statusOf(moved, [dose('09:00')], at('12:30'))
    expect(s.nextAt).toEqual(at('15:30'))
    expect(s.moved).toBe(true)
    // Ya se dio después del cambio: vuelve a contar desde esa toma.
    const after = statusOf(moved, [dose('09:00'), dose('15:30')], at('16:00'))
    expect(after.nextAt).toEqual(at('23:30'))
    expect(after.moved).toBe(false)
  })

  it('un tratamiento con días dice en qué día va y termina solo', () => {
    const s = statusOf(fixed({ days: 7 }), [dose('09:00')], new Date(at('10:00').getTime() + 3 * 86_400_000))
    expect(s.day).toEqual({ n: 4, total: 7 })
    expect(statusOf(fixed({ days: 7 }), [], new Date(at('09:00').getTime() + 7 * 86_400_000)).state).toBe('finished')
  })

  it('las medicinas sin fin no terminan nunca', () => {
    const s = statusOf(fixed({ days: null }), [], new Date(at('09:00').getTime() + 400 * 86_400_000))
    expect(s.state).not.toBe('finished')
    expect(s.day).toBeUndefined()
  })

  it('una medicina parada no pide tomas', () => {
    expect(statusOf(fixed({ stoppedAt: iso('11:00') }), [], at('12:00')).state).toBe('stopped')
  })
})

describe('si hace falta', () => {
  it('sin tomas, se puede dar ya', () => {
    expect(statusOf(asNeeded(), [], at('03:00')).state).toBe('can')
  })

  it('hay que esperar el mínimo de horas desde la última', () => {
    const s = statusOf(asNeeded(), [dose('23:00', 'Mamá', 'f')].map((d) => ({ ...d, at: new Date(at('23:00').getTime() - 86_400_000).toISOString() })), at('03:00'))
    expect(s.state).toBe('wait')
    expect(s.reason).toBe('gap')
    expect(s.nextAt).toEqual(new Date(at('05:00')))
  })

  it('respeta el máximo de tomas al día', () => {
    const med = asNeeded({ everyHours: 4, maxPerDay: 3 })
    const doses = [dose('06:00', 'Mamá', 'f'), dose('10:00', 'Mamá', 'f'), dose('14:00', 'Mamá', 'f')]
    const s = statusOf(med, doses, at('18:30'))
    expect(s.state).toBe('wait')
    expect(s.reason).toBe('maxPerDay')
    expect(s.nextAt).toEqual(new Date(at('06:00').getTime() + 86_400_000))
  })
})

describe('avisos', () => {
  it('avisa si es demasiado pronto, con 15 min de margen en la pauta fija', () => {
    const med = fixed()
    const s = statusOf(med, [dose('09:00')], at('12:00'))
    expect(isTooEarly(med, s, at('12:00'))).toBe(true)
    expect(isTooEarly(med, s, at('16:50'))).toBe(false)
  })

  it('si hace falta: es pronto hasta que pasa el mínimo', () => {
    const med = asNeeded()
    const s = statusOf(med, [dose('08:00', 'Mamá', 'f')], at('10:00'))
    expect(isTooEarly(med, s, at('10:00'))).toBe(true)
    const ok = statusOf(med, [dose('08:00', 'Mamá', 'f')], at('14:10'))
    expect(isTooEarly(med, ok, at('14:10'))).toBe(false)
  })

  it('avisa si otra persona la acaba de dar, no si fuiste tú', () => {
    const s = statusOf(fixed(), [dose('09:00', 'Mamá')], at('09:04'))
    expect(recentByOther(s, (d) => d.by === 'Papá', at('09:04'))?.by).toBe('Mamá')
    expect(recentByOther(s, (d) => d.by === 'Mamá', at('09:04'))).toBeUndefined()
    expect(recentByOther(s, (d) => d.by === 'Papá', at('09:30'))).toBeUndefined()
  })
})

describe('medicinas alternas', () => {
  it('toca la que hace más que no se da', () => {
    const a = asNeeded({ id: 'a', alternateWith: 'b' })
    const b = asNeeded({ id: 'b', alternateWith: 'a' })
    expect(alternateTurn(a, b, [])).toBe('a')
    expect(alternateTurn(a, b, [dose('08:00', 'M', 'a')])).toBe('b')
    expect(alternateTurn(a, b, [dose('08:00', 'M', 'a'), dose('11:00', 'M', 'b')])).toBe('a')
  })
})

describe('pastillero', () => {
  it('franjas: mañana 6–14, tarde 14–21, noche 21–6', () => {
    expect(slotOf(at('06:00'))).toBe('morning')
    expect(slotOf(at('14:00'))).toBe('afternoon')
    expect(slotOf(at('21:00'))).toBe('night')
    expect(slotOf(at('03:00'))).toBe('night')
  })

  it('a las 3 de la mañana, el día sigue siendo el de ayer', () => {
    expect(dayStart(at('03:00')).getDate()).toBe(13)
    expect(dayStart(at('10:00'))).toEqual(at('06:00'))
  })

  it('reparte las tomas de hoy por franja', () => {
    const today = dosesToday('m', [dose('09:00'), dose('17:00'), dose('05:00')], at('18:00'))
    expect(today.morning).toHaveLength(1)
    expect(today.afternoon).toHaveLength(1)
    expect(today.night).toHaveLength(0) // la de las 05:00 era de la noche anterior
  })

  it('tiempo que falta, en horas y minutos', () => {
    expect(timeLeft(at('14:40'), at('20:00'))).toEqual({ h: 5, m: 20 })
    expect(timeLeft(at('20:00'), at('14:40'))).toEqual({ h: 0, m: 0 })
  })
})

describe('medicinas paradas', () => {
  it('se ven paradas al momento, aunque el reloj de quien la paró vaya por delante', () => {
    const now = new Date('2026-12-10T15:00:00Z')
    const med = { id: 'm', patientId: 'p', name: 'X', amount: '1', kind: 'fixed' as const, everyHours: 8, startsAt: '2026-12-01T08:00:00Z', days: null, stoppedAt: '2026-12-10T15:00:40Z' }
    expect(statusOf(med, [], now).state).toBe('stopped')
  })
})

describe('cambio de hora (Europa/Madrid)', () => {
  // El 25 de octubre de 2026 a las 03:00 vuelve a ser las 02:00: ese «día» del pastillero dura 25 horas.
  const tz = process.env.TZ
  beforeAll(() => { process.env.TZ = 'Europe/Madrid' })
  afterAll(() => { if (tz === undefined) delete process.env.TZ; else process.env.TZ = tz })

  it('la noche del cambio, una toma de las 05:30 sigue en la noche de ese día', () => {
    const now = new Date('2026-10-25T05:45:00+01:00')
    const given: Dose = { id: 'x', medicineId: 'm', at: '2026-10-25T05:30:00+01:00', by: 'Mamá' }
    expect(dayStart(now)).toEqual(new Date('2026-10-24T06:00:00+02:00'))
    expect(dayEnd(now)).toEqual(new Date('2026-10-25T06:00:00+01:00'))
    expect(dosesToday('m', [given], now).night).toHaveLength(1)
    expect(isToday(new Date('2026-10-25T05:50:00+01:00'), now)).toBe(true)
  })

  it('y el día que se adelanta la hora (23 horas), lo de las 06:30 ya es del día siguiente', () => {
    const now = new Date('2026-03-29T05:30:00+02:00')
    expect(isToday(new Date('2026-03-29T06:30:00+02:00'), now)).toBe(false)
  })
})
