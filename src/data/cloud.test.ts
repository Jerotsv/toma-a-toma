import { describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createCloud, fromRows, isOffline, toRequests, type Rows } from './cloud'
import { sampleData } from './sample'
import { notifyJoins } from './useCloud'
import type { Data } from '../domain/types'

const A = 'aaaaaaaa-0000-0000-0000-000000000000'
const B = 'bbbbbbbb-0000-0000-0000-000000000000'

const rows = (): Rows => ({
  me: A,
  profiles: [{ id: A, name: 'Jero' }, { id: B, name: 'Marta' }],
  groups: [{ id: 'g', name: 'Papás' }],
  members: [
    { group_id: 'g', user_id: B, admin: false, joined_at: '2026-12-02T10:00:00Z' },
    { group_id: 'g', user_id: A, admin: true, joined_at: '2026-12-01T10:00:00Z' },
  ],
  patients: [{ id: 'p', group_id: 'g', name: 'Abuelo', type: 'person', tint: 'butter' }],
  medicines: [{
    id: 'm', group_id: 'g', patient_id: 'p', name: 'Sintrom', amount: '1/2', kind: 'fixed', every_hours: 24, max_per_day: null,
    starts_at: '2026-12-01T20:00:00Z', days: null, alternate_with: null, next_at: '2026-12-10T19:00:00Z', next_set_at: '2026-12-10T12:00:00Z',
    next_set_by: A, stopped_at: null,
  }],
  doses: [
    { id: 'd1', group_id: 'g', medicine_id: 'm', at: '2026-12-09T20:00:00Z', given_by: B, by_name: 'Marta', early: false, logged_at: null },
    { id: 'd2', group_id: 'g', medicine_id: 'm', at: '2026-12-08T20:00:00Z', given_by: null, by_name: 'Luis', early: true, logged_at: '2026-12-08T21:00:00Z' },
  ],
})

describe('filas de la base de datos → app', () => {
  it('traduce grupos, miembros (por antigüedad), medicinas y tomas', () => {
    const d = fromRows(rows())
    expect(d.me).toBe('Jero')
    expect(d.meId).toBe(A)
    expect(d.members.map((m) => m.name)).toEqual(['Jero', 'Marta'])
    expect(d.medicines[0]).toMatchObject({ everyHours: 24, days: null, nextOverride: { by: 'Jero' } })
    expect(d.doses[0]).toMatchObject({ by: 'Marta', byId: B })
  })

  it('si quien dio una toma ya no está, se ve el nombre que tenía', () => {
    const d = fromRows(rows())
    expect(d.doses[1]).toMatchObject({ by: 'Luis', early: true, loggedAt: '2026-12-08T21:00:00.000Z' })
    expect(d.doses[1].byId).toBeUndefined()
  })
})

it('las fechas del servidor quedan en el mismo formato que las del móvil (para ordenarlas bien)', () => {
  const r = rows()
  r.doses[0].at = '2026-12-09 20:00:00+00'
  r.medicines[0].starts_at = '2026-12-01T21:00:00+01:00'
  const d = fromRows(r)
  expect(d.doses[0].at).toBe('2026-12-09T20:00:00.000Z')
  expect(d.medicines[0].startsAt).toBe('2026-12-01T20:00:00.000Z')
})

describe('acciones → peticiones', () => {
  const data = fromRows(rows())

  it('dar una toma: con el grupo, quién la da y su nombre', () => {
    const [r] = toRequests({ type: 'give', dose: { id: 'x', medicineId: 'm', at: '2026-12-10T20:00:00Z', by: 'Jero', early: true } }, data)
    expect(r).toEqual({ kind: 'insert', table: 'doses', values: expect.objectContaining({ id: 'x', group_id: 'g', given_by: A, by_name: 'Jero', early: true }) })
  })

  it('una medicina alterna se enlaza en las dos', () => {
    const reqs = toRequests({ type: 'addMedicine', medicine: { id: 'n', patientId: 'p', name: 'X', amount: '1', kind: 'asNeeded', everyHours: 6, startsAt: '2026-12-10T00:00:00Z', days: null, alternateWith: 'm' } }, data)
    expect(reqs).toHaveLength(2)
    expect(reqs[1]).toEqual({ kind: 'update', table: 'medicines', id: 'm', values: { alternate_with: 'n' } })
  })

  it('ampliar suma días a los que tenía; cambiar la hora y parar', () => {
    const withDays: Data = { ...data, medicines: [{ ...data.medicines[0], days: 7 }] }
    expect(toRequests({ type: 'extend', medicineId: 'm', days: 3 }, withDays)[0]).toMatchObject({ values: { days: 10, stopped_at: null } })
    // Terminó el 8 (empezó el 1 a las 20:00, 7 días): ampliado el 20, dura hasta 3 días después del 20.
    expect(toRequests({ type: 'extend', medicineId: 'm', days: 3, at: '2026-12-20T10:00:00Z' }, withDays)[0]).toMatchObject({ values: { days: 22 } })
    expect(toRequests({ type: 'moveNext', medicineId: 'm', at: 'A', setAt: 'B' }, data)[0]).toMatchObject({ values: { next_at: 'A', next_set_at: 'B' } })
    expect(toRequests({ type: 'stopMedicine', medicineId: 'm', at: 'A' }, data)[0]).toMatchObject({ values: { stopped_at: 'A' } })
  })

  it('deshacer, cambiar tu nombre y lo que no corresponde', () => {
    expect(toRequests({ type: 'undo', doseId: 'd1' }, data)).toEqual([{ kind: 'delete', table: 'doses', id: 'd1' }])
    expect(toRequests({ type: 'setMe', name: ' Jerónimo ' }, data)).toEqual([{ kind: 'rpc', fn: 'set_my_name', args: { p_name: 'Jerónimo' } }])
    expect(toRequests({ type: 'give', dose: { id: 'x', medicineId: 'no-existe', at: '', by: '' } }, data)).toEqual([])
  })
})

describe('conexión', () => {
  it('distingue un fallo de conexión (se reintenta) de un rechazo (no)', () => {
    expect(isOffline(new TypeError('Failed to fetch'))).toBe(true)
    expect(isOffline({ message: 'new row violates row-level security policy', code: '42501' })).toBe(false)
  })
})

describe('avisos de quién entra', () => {
  it('avisa solo de los nuevos en tus grupos, no de ti', () => {
    const before = fromRows({ ...rows(), members: rows().members.filter((m) => m.user_id === A) })
    const seen: string[] = []
    notifyJoins(before, fromRows(rows()), (name, group) => seen.push(`${name}@${group}`))
    expect(seen).toEqual(['Marta@Papás'])
    notifyJoins(sampleData(new Date()), sampleData(new Date()), (n) => seen.push(n))
    expect(seen).toHaveLength(1)
  })
})

describe('avisos: zona horaria', () => {
  it('guardar la zona horaria del móvil no borra las horas de silencio', async () => {
    const calls: unknown[] = []
    const sb = {
      auth: { getSession: async () => ({ data: { session: { user: { id: A } } } }) },
      from: (table: string) => ({ upsert: async (v: unknown) => { calls.push([table, v]); return { data: null, error: null } } }),
    }
    await createCloud(sb as unknown as SupabaseClient).avisos!.setTz('America/Bogota')
    expect(calls).toEqual([['notify_settings', { user_id: A, tz: 'America/Bogota' }]])
  })
})
