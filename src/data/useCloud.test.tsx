// @vitest-environment jsdom
// La bandeja de salida con un servidor de mentira en memoria: sin conexión se guarda, al volver se envía.
import { describe, expect, it, vi } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import { useCloud } from './useCloud'
import type { Cloud, Request } from './cloud'
import type { Data } from '../domain/types'

function fakeCloud(initial: Data) {
  const server = structuredClone(initial)
  let online = true
  const sent: Request[] = []
  let listener = () => {}
  let listening: string[] = []
  let broken = false
  const cloud: Cloud = {
    session: async () => 'me',
    deleteMyData: async () => {},
    load: async () => {
      if (!online) throw new TypeError('Failed to fetch')
      if (broken) throw { message: 'JWT expired', code: 'PGRST301' }
      return structuredClone(server)
    },
    async send(r) {
      if (!online) throw new TypeError('Failed to fetch')
      if (r.kind === 'insert' && r.table === 'doses' && r.values.medicine_id === 'prohibida') throw { message: 'row-level security', code: '42501' }
      sent.push(r)
      if (r.kind === 'insert' && r.table === 'doses') {
        const v = r.values
        if (!server.doses.some((d) => d.id === v.id)) server.doses.push({ id: String(v.id), medicineId: String(v.medicine_id), at: String(v.at), by: String(v.by_name), byId: 'me' })
      }
      if (r.kind === 'delete') server.doses = server.doses.filter((d) => d.id !== r.id)
    },
    createGroup: vi.fn(), createInvite: vi.fn(), revokeInvites: vi.fn(), inviteInfo: vi.fn(), joinGroup: vi.fn(),
    leaveGroup: vi.fn(), removeMember: vi.fn(), setAdmin: vi.fn(), deleteGroup: vi.fn(),
    listen: (ids, fn) => { listening = ids; listener = fn; return () => { listening = [] } },
  }
  return {
    cloud, sent,
    setOnline: (v: boolean) => { online = v },
    setBroken: (v: boolean) => { broken = v },
    listening: () => listening,
    /** Otro móvil cambia algo en el servidor. */
    otherPhone: (fn: (d: Data) => void) => { fn(server); listener() },
  }
}

const base = (): Data => ({
  me: 'Jero', meId: 'me',
  groups: [{ id: 'g', name: 'Papás' }],
  members: [{ groupId: 'g', userId: 'me', name: 'Jero', admin: true }],
  patients: [{ id: 'p', groupId: 'g', name: 'Abuelo', type: 'person', tint: 'butter' }],
  medicines: [
    { id: 'm', patientId: 'p', name: 'Sintrom', amount: '1/2', kind: 'fixed', everyHours: 24, startsAt: '2026-12-01T20:00:00Z', days: null },
    { id: 'prohibida', patientId: 'p', name: 'X', amount: '1', kind: 'fixed', everyHours: 24, startsAt: '2026-12-01T20:00:00Z', days: null },
  ],
  doses: [],
})
const dose = (id: string, medicineId = 'm') => ({ type: 'give' as const, dose: { id, medicineId, at: '2026-12-10T20:00:00Z', by: 'Jero', byId: 'me' } })

describe('sincronización', () => {
  it('carga del servidor y lo guarda en el móvil para abrir sin conexión', async () => {
    const f = fakeCloud(base())
    const { result } = renderHook(() => useCloud(f.cloud))
    await waitFor(() => expect(result.current.data?.groups[0].name).toBe('Papás'))
    expect(result.current.sync).toBe('synced')
    expect(JSON.parse(localStorage.getItem('toma.cloud')!).groups).toHaveLength(1)
  })

  it('sin conexión, la toma se ve al momento y se envía al volver (una sola vez)', async () => {
    const f = fakeCloud(base())
    const { result } = renderHook(() => useCloud(f.cloud))
    await waitFor(() => expect(result.current.sync).toBe('synced'))

    f.setOnline(false)
    act(() => result.current.dispatch(dose('d1')))
    expect(result.current.data?.doses.map((d) => d.id)).toEqual(['d1'])
    await waitFor(() => expect(result.current.sync).toBe('offline'))
    expect(result.current.pending).toBe(1)

    f.setOnline(true)
    await act(() => result.current.reload())
    await waitFor(() => expect(result.current.pending).toBe(0))
    expect(result.current.data?.doses.map((d) => d.id)).toEqual(['d1'])
    expect(f.sent.filter((r) => r.kind === 'insert')).toHaveLength(1)
  })

  it('dar y deshacer sin conexión: al volver, la toma no aparece', async () => {
    const f = fakeCloud(base())
    const { result } = renderHook(() => useCloud(f.cloud))
    await waitFor(() => expect(result.current.sync).toBe('synced'))
    f.setOnline(false)
    act(() => result.current.dispatch(dose('d1')))
    act(() => result.current.dispatch({ type: 'undo', doseId: 'd1' }))
    expect(result.current.data?.doses).toEqual([])
    f.setOnline(true)
    await act(() => result.current.reload())
    await waitFor(() => expect(result.current.pending).toBe(0))
    expect(result.current.data?.doses).toEqual([])
    expect(f.sent.map((r) => r.kind)).toEqual(['insert', 'delete'])
  })

  it('si la base de datos rechaza un cambio, se descarta y se avisa', async () => {
    const f = fakeCloud(base())
    const onRejected = vi.fn()
    const { result } = renderHook(() => useCloud(f.cloud, { onRejected }))
    await waitFor(() => expect(result.current.sync).toBe('synced'))
    act(() => result.current.dispatch(dose('d1', 'prohibida')))
    await waitFor(() => expect(onRejected).toHaveBeenCalled())
    await waitFor(() => expect(result.current.data?.doses).toEqual([]))
  })

  it('lo que hace otro móvil llega solo, y avisa de quien entra', async () => {
    const f = fakeCloud(base())
    const onJoined = vi.fn()
    const { result } = renderHook(() => useCloud(f.cloud, { onJoined }))
    await waitFor(() => expect(result.current.sync).toBe('synced'))
    act(() => f.otherPhone((d) => {
      d.members.push({ groupId: 'g', userId: 'marta', name: 'Marta', admin: false })
      d.doses.push({ id: 'x', medicineId: 'm', at: '2026-12-10T08:00:00Z', by: 'Marta', byId: 'marta' })
    }))
    await waitFor(() => expect(result.current.data?.doses.map((d) => d.by)).toEqual(['Marta']))
    expect(onJoined).toHaveBeenCalledWith('Marta', 'Papás')
  })

  it('escucha el canal de cada uno de tus grupos (y de los nuevos)', async () => {
    const f = fakeCloud(base())
    const { result } = renderHook(() => useCloud(f.cloud))
    await waitFor(() => expect(f.listening()).toEqual(['g']))
    act(() => f.otherPhone((d) => { d.groups.push({ id: 'h', name: 'Casa' }) }))
    await waitFor(() => expect(f.listening()).toEqual(['g', 'h']))
    expect(result.current.data?.groups).toHaveLength(2)
  })

  it('si el servidor falla por otra cosa, lo dice (no se queda «cargando»)', async () => {
    const f = fakeCloud(base())
    f.setBroken(true)
    const { result } = renderHook(() => useCloud(f.cloud))
    await waitFor(() => expect(result.current.sync).toBe('error'))
    expect(result.current.data).toBeNull()
    f.setBroken(false)
    await act(() => result.current.reload())
    expect(result.current.sync).toBe('synced')
    expect(result.current.data?.groups).toHaveLength(1)
  })
})
