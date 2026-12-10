// Los datos de los grupos reales en la app: lo último que llegó del servidor (guardado también en el móvil,
// para abrir sin conexión) más lo que has hecho y aún no se ha enviado (la «bandeja de salida»).
// Lo que haces se ve al momento; se envía en orden cuando hay conexión. Lo que hacen los demás llega solo.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Data, ID } from '../domain/types'
import { isData, newId, reduce, type Action } from './store'
import { isOffline, toRequests, type Cloud, type Request } from './cloud'
import { useStoredState, type Codec } from '../hooks/useStoredState'

export interface Pending {
  id: ID
  action: Action
  requests: Request[]
  /** Ya enviada: se sigue aplicando hasta que llegue del servidor, pero no se vuelve a enviar. */
  sent?: boolean
}

/** «error»: el servidor ha fallado por algo que no es la conexión (se reintenta al volver a la app). */
export type SyncState = 'loading' | 'synced' | 'saving' | 'offline' | 'error'

const cacheCodec: Codec<Data | null> = {
  read: (raw) => { try { const v = JSON.parse(raw); return isData(v) ? v : null } catch { return null } },
  write: (v) => JSON.stringify(v),
}

export interface CloudEvents {
  /** Alguien nuevo ha entrado en uno de tus grupos. */
  onJoined?: (name: string, groupName: string) => void
  /** La base de datos ha rechazado un cambio (p. ej. ya no eres del grupo): se descarta. */
  onRejected?: (action: Action) => void
}

export function useCloud(cloud: Cloud | null, events: CloudEvents = {}) {
  const [base, setBase] = useStoredState<Data | null>('toma.cloud', null, cacheCodec)
  const [outbox, setOutbox] = useStoredState<Pending[]>('toma.outbox', [])
  const [sync, setSync] = useState<SyncState>(base ? 'saving' : 'loading')
  const ev = useRef(events)
  useEffect(() => { ev.current = events })

  // Lo que se ve: el servidor + lo pendiente, aplicado en orden.
  const data = useMemo(() => (base ? outbox.reduce((d, p) => reduce(d, p.action), base) : null), [base, outbox])
  const dataRef = useRef(data)
  dataRef.current = data
  const outboxRef = useRef(outbox)
  outboxRef.current = outbox

  const busy = useRef(false)
  const again = useRef(false)

  /** Envía lo pendiente y vuelve a cargar del servidor. Si ya está en marcha, se repite al acabar. */
  const flush = useCallback(async () => {
    if (!cloud) return
    if (busy.current) { again.current = true; return }
    busy.current = true
    try {
      do {
        again.current = false
        setSync('saving')
        let offline = false
        for (const p of outboxRef.current.filter((x) => !x.sent)) {
          try {
            for (const r of p.requests) await cloud.send(r)
            setOutbox((o) => o.map((x) => (x.id === p.id ? { ...x, sent: true } : x)))
            outboxRef.current = outboxRef.current.map((x) => (x.id === p.id ? { ...x, sent: true } : x))
          } catch (e) {
            if (isOffline(e)) { offline = true; break }
            setOutbox((o) => o.filter((x) => x.id !== p.id))
            outboxRef.current = outboxRef.current.filter((x) => x.id !== p.id)
            ev.current.onRejected?.(p.action)
          }
        }
        if (offline) {
          // Si mientras tanto alguien ha pedido reintentar (p. ej. ha vuelto la conexión), otra vuelta.
          if (again.current) continue
          setSync('offline')
          return
        }
        const fresh = await cloud.load()
        const sent = new Set(outboxRef.current.filter((x) => x.sent).map((x) => x.id))
        setBase((old) => {
          if (old) notifyJoins(old, fresh, ev.current.onJoined)
          return fresh
        })
        setOutbox((o) => o.filter((x) => !sent.has(x.id)))
        outboxRef.current = outboxRef.current.filter((x) => !sent.has(x.id))
      } while (again.current)
      setSync(outboxRef.current.length ? 'saving' : 'synced')
    } catch (e) {
      const offline = isOffline(e)
      setSync(offline ? 'offline' : 'error')
      if (!offline) console.error(e)
    } finally {
      busy.current = false
    }
  }, [cloud, setBase, setOutbox])

  // Varios avisos seguidos (p. ej. alguien añade una persona y su medicina) se juntan en una sola carga.
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const soon = useCallback(() => { clearTimeout(timer.current); timer.current = setTimeout(() => void flush(), 300) }, [flush])
  useEffect(() => () => clearTimeout(timer.current), [])

  // Al abrir, al recuperar la conexión y al volver a la app.
  useEffect(() => {
    if (!cloud) return
    void flush()
    const onVisible = () => { if (document.visibilityState === 'visible') soon() }
    window.addEventListener('online', soon)
    document.addEventListener('visibilitychange', onVisible)
    return () => { window.removeEventListener('online', soon); document.removeEventListener('visibilitychange', onVisible) }
  }, [cloud, flush, soon])

  // Cuando otro móvil cambia algo en tus grupos (se escucha el canal de cada grupo; si cambian, se vuelve a escuchar).
  const groupIds = base?.groups.map((g) => g.id).sort().join(',') ?? ''
  useEffect(() => {
    if (!cloud || !groupIds) return
    return cloud.listen(groupIds.split(','), soon)
  }, [cloud, groupIds, soon])

  const dispatch = useCallback((a: Action) => {
    const current = dataRef.current
    if (!current) return
    const p: Pending = { id: newId(), action: a, requests: toRequests(a, current) }
    // Se aplica ya en pantalla; los datos de referencia para la siguiente acción también.
    dataRef.current = reduce(current, a)
    outboxRef.current = [...outboxRef.current, p]
    setOutbox((o) => [...o, p])
    void flush()
  }, [flush, setOutbox])

  return { data, sync, dispatch, reload: flush, pending: outbox.filter((p) => !p.sent).length }
}

/** Avisa de quién ha entrado nuevo en tus grupos (comparando con lo que había antes). */
export function notifyJoins(before: Data, after: Data, onJoined?: (name: string, group: string) => void) {
  if (!onJoined) return
  const known = new Set(before.members.map((m) => `${m.groupId}:${m.userId}`))
  const myGroups = new Set(before.groups.map((g) => g.id))
  for (const m of after.members) {
    if (!myGroups.has(m.groupId) || known.has(`${m.groupId}:${m.userId}`) || m.userId === after.meId) continue
    const g = after.groups.find((x) => x.id === m.groupId)
    if (g) onJoined(m.name, g.name)
  }
}
