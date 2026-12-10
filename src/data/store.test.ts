import { describe, expect, it } from 'vitest'
import { extendedDays, isData, newId, prune, reduce } from './store'
import { sampleData } from './sample'
import { alternateTurn, statusOf } from '../domain/schedule'

const now = new Date('2026-07-14T14:40:00')
const data = () => sampleData(now)

describe('familia de ejemplo', () => {
  it('tiene dos grupos, una mascota y medicinas de todos los tipos', () => {
    const d = data()
    expect(d.groups.map((g) => g.name)).toEqual(['Casa', 'Papás'])
    expect(d.patients.some((p) => p.type === 'pet')).toBe(true)
    expect(new Set(d.medicines.map((m) => m.kind))).toEqual(new Set(['fixed', 'asNeeded']))
    expect(d.medicines.some((m) => m.days === null && m.kind === 'fixed')).toBe(true)
    expect(isData(d)).toBe(true)
  })

  it('cuenta una historia coherente: Dalsy ya se puede dar y le toca frente a Apiretal', () => {
    const d = data()
    const dalsy = d.medicines.find((m) => m.id === 'dalsy')!
    const apiretal = d.medicines.find((m) => m.id === 'apiretal')!
    expect(statusOf(dalsy, d.doses, now).state).toBe('can')
    expect(statusOf(apiretal, d.doses, now).state).toBe('wait')
    expect(alternateTurn(dalsy, apiretal, d.doses)).toBe('dalsy')
  })

  it('ninguna toma de ejemplo está en el futuro y los tratamientos van por el día 4', () => {
    const d = data()
    for (const x of d.doses) expect(new Date(x.at).getTime()).toBeLessThan(now.getTime())
    const amox = d.medicines.find((m) => m.id === 'amoxicilina')!
    expect(statusOf(amox, d.doses, now).day).toEqual({ n: 4, total: 7 })
  })
})

describe('acciones', () => {
  it('dar una toma y deshacerla', () => {
    const d = data()
    const given = reduce(d, { type: 'give', dose: { id: 'x', medicineId: 'dalsy', at: now.toISOString(), by: 'Papá' } })
    expect(given.doses).toHaveLength(d.doses.length + 1)
    expect(statusOf(given.medicines[0], given.doses, now).last?.id).toBe('x')
    expect(reduce(given, { type: 'undo', doseId: 'x' }).doses).toHaveLength(d.doses.length)
  })

  it('no acepta tomas de medicinas que no existen', () => {
    const d = data()
    expect(reduce(d, { type: 'give', dose: { id: 'x', medicineId: 'nada', at: now.toISOString(), by: 'Papá' } })).toBe(d)
  })

  it('cualquier miembro puede cambiar la hora de la próxima, y queda a su nombre', () => {
    const d = data()
    const moved = reduce(d, { type: 'moveNext', medicineId: 'sintrom', at: '2026-07-14T18:00:00.000Z', setAt: now.toISOString() })
    expect(moved.medicines.find((m) => m.id === 'sintrom')?.nextOverride?.by).toBe('Papá')
    const byMember = reduce({ ...d, me: 'Marta' }, { type: 'moveNext', medicineId: 'sintrom', at: '2026-07-14T18:00:00.000Z', setAt: now.toISOString() })
    expect(byMember.medicines.find((m) => m.id === 'sintrom')?.nextOverride?.by).toBe('Marta')
  })

  it('cambiar tu nombre lo cambia en tus grupos y en tus tomas', () => {
    const d = reduce(data(), { type: 'setMe', name: '  Jero ' })
    expect(d.me).toBe('Jero')
    expect(d.members.filter((m) => m.name === 'Jero')).toHaveLength(2)
    expect(d.doses.some((x) => x.by === 'Papá')).toBe(false)
    expect(reduce(d, { type: 'setMe', name: '   ' })).toBe(d)
  })

  it('añadir una medicina alterna enlaza las dos', () => {
    const d = reduce(data(), { type: 'addPatient', patient: { id: 'n', groupId: 'casa', name: 'Nico', type: 'person', tint: 'mint' } })
    const base = { patientId: 'n', amount: '5 ml', kind: 'asNeeded' as const, everyHours: 6, startsAt: now.toISOString(), days: null }
    const one = reduce(d, { type: 'addMedicine', medicine: { ...base, id: 'a', name: 'A' } })
    const two = reduce(one, { type: 'addMedicine', medicine: { ...base, id: 'b', name: 'B', alternateWith: 'a' } })
    expect(two.medicines.find((m) => m.id === 'a')?.alternateWith).toBe('b')
    expect(two.medicines.filter((m) => m.patientId === 'n')).toHaveLength(2)
  })

  it('parar una medicina', () => {
    const d = reduce(data(), { type: 'stopMedicine', medicineId: 'apoquel', at: now.toISOString() })
    expect(statusOf(d.medicines.find((m) => m.id === 'apoquel')!, d.doses, now).state).toBe('stopped')
  })
})

describe('tratamientos terminados', () => {
  it('se pueden ampliar unos días más', () => {
    const later = new Date(now.getTime() + 4 * 86_400_000)
    const d = data()
    const amox = (x: typeof d) => x.medicines.find((m) => m.id === 'amoxicilina')!
    expect(statusOf(amox(d), d.doses, later).state).toBe('finished')
    const extended = reduce(d, { type: 'extend', medicineId: 'amoxicilina', days: 3 })
    expect(amox(extended).days).toBe(10)
    expect(statusOf(amox(extended), extended.doses, later).state).not.toBe('finished')
    expect(reduce(d, { type: 'extend', medicineId: 'amoxicilina', days: 0 })).toBe(d)
  })

  it('si terminó hace días, ampliar cuenta desde hoy (no desde el final)', () => {
    const weekLater = new Date(now.getTime() + 14 * 86_400_000)
    const d = data()
    const amox = (x: typeof d) => x.medicines.find((m) => m.id === 'amoxicilina')!
    const extended = reduce(d, { type: 'extend', medicineId: 'amoxicilina', days: 3, at: weekLater.toISOString() })
    const m = amox(extended)
    expect(statusOf(m, extended.doses, weekLater).state).not.toBe('finished')
    expect(statusOf(m, extended.doses, new Date(weekLater.getTime() + 2.9 * 86_400_000)).state).not.toBe('finished')
    expect(statusOf(m, extended.doses, new Date(weekLater.getTime() + 4.1 * 86_400_000)).state).toBe('finished')
  })

  it('uno parado antes de tiempo también vuelve a contar desde hoy', () => {
    const m = { id: 'x', patientId: 'p', name: 'X', amount: '1', kind: 'fixed' as const, everyHours: 8, startsAt: '2026-07-01T08:00:00Z', days: 10, stoppedAt: '2026-07-03T08:00:00Z' }
    expect(extendedDays(m, 3, '2026-07-05T08:00:00Z')).toBe(7)
    expect(extendedDays(m, 3)).toBe(13)
    expect(extendedDays({ ...m, days: null }, 3, '2026-07-05T08:00:00Z')).toBeNull()
  })
})

describe('identificadores', () => {
  it('son UUID v4, también en navegadores sin crypto.randomUUID', () => {
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
    expect(newId()).toMatch(uuid)
    const original = crypto.randomUUID
    try {
      Object.defineProperty(crypto, 'randomUUID', { value: undefined, configurable: true })
      const ids = new Set(Array.from({ length: 50 }, newId))
      expect(ids.size).toBe(50)
      for (const id of ids) expect(id).toMatch(uuid)
    } finally {
      Object.defineProperty(crypto, 'randomUUID', { value: original, configurable: true })
    }
  })
})

describe('historial', () => {
  it('borra solo lo de hace más de 12 meses', () => {
    const d = data()
    const old = { id: 'old', medicineId: 'sintrom', at: '2025-01-01T20:00:00.000Z', by: 'Marta' }
    const pruned = prune({ ...d, doses: [...d.doses, old] }, now)
    expect(pruned.doses.some((x) => x.id === 'old')).toBe(false)
    expect(pruned.doses).toHaveLength(d.doses.length)
    expect(prune(d, now)).toBe(d)
  })

  it('reconoce datos guardados válidos y descarta los rotos', () => {
    expect(isData(null)).toBe(false)
    expect(isData({ me: 'x', groups: [] })).toBe(false)
  })
})
