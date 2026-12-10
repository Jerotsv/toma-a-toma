// Lo que hace el servidor cada minuto: mira qué avisos tocan, apunta cada uno (para no repetirlo nunca)
// y lo manda a los móviles. La base de datos y el envío llegan desde fuera, para poder probarlo sin red.
import { planNotices, type GroupPref, type Listener, type PlanData } from '../domain/reminders.ts'
import type { Device, Send } from './push.ts'

export interface AvisosDb {
  /** Los móviles con los avisos activados, con lo que ha elegido su dueño. */
  listeners(): Promise<(Listener & Device)[]>
  prefs(userIds: string[]): Promise<GroupPref[]>
  /** Los grupos de esas personas: medicinas sin parar, la última toma de cada una y las tomas recientes. */
  data(userIds: string[], now: Date): Promise<PlanData>
  /** Apunta el aviso. Devuelve false si ya estaba apuntado (otra ejecución lo mandó). */
  claim(ref: string): Promise<boolean>
  forget(endpoint: string): Promise<void>
}

export interface AvisosResult {
  notices: number
  sent: number
  failed: number
  forgotten: number
}

export async function runAvisos(db: AvisosDb, send: Send, now: Date, appUrl: string): Promise<AvisosResult> {
  const result: AvisosResult = { notices: 0, sent: 0, failed: 0, forgotten: 0 }
  const listeners = await db.listeners()
  if (!listeners.length) return result
  const users = [...new Set(listeners.map((l) => l.userId))]
  const [prefs, data] = await Promise.all([db.prefs(users), db.data(users, now)])
  const devices = new Map(listeners.map((l) => [l.device, l]))

  for (const notice of planNotices(data, listeners, prefs, now)) {
    if (!(await db.claim(notice.ref))) continue
    result.notices++
    await Promise.all(notice.messages.map(async (m) => {
      const device = devices.get(m.device)
      if (!device) return
      const r = await send(device, { title: m.title, body: m.body, tag: m.tag, url: appUrl })
      if (r === 'ok') result.sent++
      else if (r === 'gone') { result.forgotten++; await db.forget(device.endpoint) }
      else result.failed++
    }))
  }
  return result
}
