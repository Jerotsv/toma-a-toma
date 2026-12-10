import { describe, expect, it } from 'vitest'
import { clock, isQuiet, planNotices, type GroupPref, type Listener, type PlanData } from './reminders'
import type { Dose, Medicine } from './types'

// En julio, Madrid va 2 horas por delante de UTC: las 07:00Z son las 09:00 en Madrid.
const z = (hhmm: string, day = 14) => new Date(`2026-07-${day}T${hhmm}:00Z`)

const amoxi = (over: Partial<Medicine> = {}): Medicine => ({
  id: 'amoxi', patientId: 'lucia', name: 'Amoxicilina', amount: '5 ml', kind: 'fixed', everyHours: 8,
  startsAt: z('07:00').toISOString(), days: 7, ...over,
})
const dalsy: Medicine = { id: 'dalsy', patientId: 'lucia', name: 'Dalsy', amount: '5 ml', kind: 'asNeeded', everyHours: 6, startsAt: z('00:00').toISOString(), days: null }

function family(meds: Medicine[] = [amoxi()], doses: Dose[] = []): PlanData {
  return {
    groups: [{ id: 'casa', name: 'Casa' }, { id: 'papas', name: 'Papás' }],
    members: [
      { groupId: 'casa', userId: 'jero', name: 'Papá', admin: true },
      { groupId: 'casa', userId: 'ana', name: 'Mamá', admin: true },
      { groupId: 'papas', userId: 'jero', name: 'Papá', admin: true },
    ],
    patients: [{ id: 'lucia', groupId: 'casa', name: 'Lucía', type: 'person', tint: 'rose' }],
    medicines: meds,
    doses,
  }
}
const jero: Listener = { device: 'jero-movil', userId: 'jero', lang: 'es', tz: 'Europe/Madrid' }
const ana: Listener = { device: 'ana-movil', userId: 'ana', lang: 'en', tz: 'Europe/Madrid' }
const dose = (at: Date, byId = 'ana', by = 'Mamá', over: Partial<Dose> = {}): Dose => ({ id: `d-${at.toISOString()}`, medicineId: 'amoxi', at: at.toISOString(), by, byId, ...over })

describe('aviso cuando toca', () => {
  it('a su hora avisa a todo el grupo, cada uno en su idioma', () => {
    const [n, ...rest] = planNotices(family(), [jero, ana], [], z('07:00'))
    expect(rest).toHaveLength(0)
    expect(n.ref).toBe(`due:amoxi:${z('07:00').toISOString()}`)
    expect(n.messages).toEqual([
      { device: 'jero-movil', userId: 'jero', title: 'Toca Amoxicilina a Lucía', body: '5 ml · Casa', tag: 'med:amoxi' },
      { device: 'ana-movil', userId: 'ana', title: 'Time for Amoxicilina for Lucía', body: '5 ml · Casa', tag: 'med:amoxi' },
    ])
  })

  it('a cada móvil de la misma persona, en el idioma de ese móvil', () => {
    const tablet: Listener = { ...jero, device: 'jero-tablet', lang: 'en' }
    const [n] = planNotices(family(), [jero, tablet], [], z('07:00'))
    expect(n.messages.map((m) => [m.device, m.title])).toEqual([['jero-movil', 'Toca Amoxicilina a Lucía'], ['jero-tablet', 'Time for Amoxicilina for Lucía']])
  })

  it('antes de la hora no avisa', () => {
    expect(planNotices(family(), [jero], [], z('06:59'))).toEqual([])
  })

  it('el mismo aviso tiene el mismo identificador cada minuto (el servidor no lo repite)', () => {
    const a = planNotices(family(), [jero], [], z('07:00'))[0].ref
    const b = planNotices(family(), [jero], [], z('07:10'))[0].ref
    expect(a).toBe(b)
  })

  it('la siguiente cuenta desde la toma real', () => {
    const doses = [dose(z('07:30'))] // se dio media hora tarde: la siguiente, a las 15:30Z
    expect(planNotices(family([amoxi()], doses), [jero], [], z('15:00'))).toEqual([])
    expect(planNotices(family([amoxi()], doses), [jero], [], z('15:30'))[0].ref).toBe(`due:amoxi:${z('15:30').toISOString()}`)
  })

  it('si alguien cambió la hora de la próxima, avisa a la nueva hora', () => {
    const med = amoxi({ nextOverride: { at: z('16:00').toISOString(), setAt: z('09:00').toISOString(), by: 'Mamá' } })
    const doses = [dose(z('07:00'))]
    expect(planNotices(family([med], doses), [jero], [], z('15:00'))).toEqual([])
    expect(planNotices(family([med], doses), [jero], [], z('16:00'))[0].ref).toBe(`due:amoxi:${z('16:00').toISOString()}`)
  })

  it('no avisa de medicinas paradas, terminadas ni «si hace falta»', () => {
    expect(planNotices(family([amoxi({ stoppedAt: z('06:00').toISOString() })]), [jero], [], z('07:00'))).toEqual([])
    expect(planNotices(family([amoxi({ days: 1 })]), [jero], [], z('07:00', 15))).toEqual([])
    expect(planNotices(family([dalsy]), [jero], [], z('07:00'))).toEqual([])
  })

  it('solo a quien tiene los avisos activados y es del grupo', () => {
    expect(planNotices(family(), [], [], z('07:00'))).toEqual([])
    const outsider: Listener = { device: 'marta-movil', userId: 'marta', lang: 'es', tz: 'Europe/Madrid' }
    expect(planNotices(family(), [outsider], [], z('07:00'))).toEqual([])
  })

  it('quien los ha quitado en ese grupo no los recibe', () => {
    const prefs: GroupPref[] = [{ userId: 'jero', groupId: 'casa', due: false, given: false }]
    const [n] = planNotices(family(), [jero, ana], prefs, z('07:00'))
    expect(n.messages.map((m) => m.userId)).toEqual(['ana'])
  })
})

describe('segundo aviso', () => {
  it('a los 15 minutos sin apuntarla, avisa otra vez con la hora a la que tocaba', () => {
    const [n] = planNotices(family(), [jero], [], z('07:15'))
    expect(n.ref).toBe(`late:amoxi:${z('07:00').toISOString()}`)
    expect(n.messages[0].title).toBe('Sin apuntar: Amoxicilina a Lucía')
    expect(n.messages[0].body).toMatch(/^Tocaba a las 09:00/)
  })

  it('si ya la han dado, no hay segundo aviso', () => {
    expect(planNotices(family([amoxi()], [dose(z('07:05'))]), [jero], [], z('07:20')).filter((n) => n.ref.startsWith('late'))).toEqual([])
  })

  it('pasada una hora ya no insiste', () => {
    expect(planNotices(family(), [jero], [], z('08:00'))).toEqual([])
  })
})

describe('horas de silencio', () => {
  const quiet: Listener = { ...jero, quiet: { from: '23:00', to: '07:00' } }

  it('cruzan la medianoche, en la hora del móvil', () => {
    expect(isQuiet(quiet, z('21:30'))).toBe(true) // 23:30 en Madrid
    expect(isQuiet(quiet, z('04:59'))).toBe(true) // 06:59
    expect(isQuiet(quiet, z('05:00'))).toBe(false) // 07:00
    expect(isQuiet(quiet, z('20:59'))).toBe(false) // 22:59
    expect(isQuiet({ ...jero, quiet: { from: '14:00', to: '16:00' } }, z('12:30'))).toBe(true)
    expect(isQuiet(jero, z('01:00'))).toBe(false)
  })

  it('en horas de silencio no se avisa a esa persona', () => {
    const med = amoxi({ startsAt: z('22:00').toISOString() }) // medianoche en Madrid
    const [n] = planNotices(family([med]), [quiet, ana], [], z('22:00'))
    expect(n.messages.map((m) => m.userId)).toEqual(['ana'])
  })

  it('cada uno con su zona horaria', () => {
    expect(clock(z('07:00'), 'Europe/Madrid')).toBe('09:00')
    expect(clock(z('07:00'), 'Atlantic/Canary')).toBe('08:00')
    expect(clock(z('07:00'), 'no/existe')).toBe('09:00')
  })
})

describe('aviso de que alguien la ha dado', () => {
  const wantsGiven: GroupPref[] = [{ userId: 'jero', groupId: 'casa', due: true, given: true }]

  it('está apagado si no se pide', () => {
    expect(planNotices(family([amoxi({ startsAt: z('12:00').toISOString() })], [dose(z('07:00'))]), [jero], [], z('07:01'))).toEqual([])
  })

  it('quien lo pide se entera de quién la dio y a qué hora', () => {
    const doses = [dose(z('07:00'))]
    const ns = planNotices(family([amoxi({ startsAt: z('12:00').toISOString() })], doses), [jero, ana], wantsGiven, z('07:01'))
    expect(ns).toEqual([{ ref: `given:${doses[0].id}`, messages: [{ device: 'jero-movil', userId: 'jero', title: 'Mamá le ha dado Amoxicilina a Lucía', body: 'A las 09:00 · Casa', tag: 'med:amoxi' }] }])
  })

  it('no te avisa de las que das tú', () => {
    const doses = [dose(z('07:00'), 'jero', 'Papá')]
    expect(planNotices(family([amoxi({ startsAt: z('12:00').toISOString() })], doses), [jero], wantsGiven, z('07:01'))).toEqual([])
  })

  it('una toma apuntada hace rato ya no se avisa; una apuntada ahora con hora anterior, sí', () => {
    const med = amoxi({ startsAt: z('12:00').toISOString() })
    expect(planNotices(family([med], [dose(z('06:00'))]), [jero], wantsGiven, z('07:00'))).toEqual([])
    const late = dose(z('06:00'), 'ana', 'Mamá', { loggedAt: z('06:58').toISOString() })
    expect(planNotices(family([med], [late]), [jero], wantsGiven, z('07:00'))).toHaveLength(1)
  })
})
