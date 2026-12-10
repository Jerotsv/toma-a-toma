import { describe, expect, it } from 'vitest'
import { isData, prune, reduce } from './store'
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

  it('solo un administrador puede cambiar la hora de la próxima', () => {
    const d = data()
    const moved = reduce(d, { type: 'moveNext', medicineId: 'sintrom', at: '2026-07-14T18:00:00.000Z', setAt: now.toISOString() })
    expect(moved.medicines.find((m) => m.id === 'sintrom')?.nextOverride?.by).toBe('Papá')
    const notAdmin = reduce({ ...d, me: 'Marta' }, { type: 'moveNext', medicineId: 'sintrom', at: '2026-07-14T18:00:00.000Z', setAt: now.toISOString() })
    expect(notAdmin.medicines.find((m) => m.id === 'sintrom')?.nextOverride).toBeUndefined()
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
