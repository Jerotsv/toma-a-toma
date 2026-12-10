import { createECDH, randomBytes } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import webpush from 'web-push'
// @ts-expect-error: la librería de cifrado que usa web-push no trae tipos.
import ece from 'http_ece'
import { makeSender, type Device, type Payload, type Send } from './push'
import { runAvisos, type AvisosDb } from './avisos'
import type { PlanData } from '../domain/reminders'

const b64url = (b: Buffer) => b.toString('base64url')

/** Un móvil de mentira: sus claves para descifrar los avisos que le lleguen. */
function fakePhone(endpoint = 'https://push.example/movil-1') {
  const ecdh = createECDH('prime256v1')
  ecdh.generateKeys()
  const auth = randomBytes(16)
  const device: Device = { endpoint, p256dh: b64url(ecdh.getPublicKey()), auth: b64url(auth) }
  const read = (body: Buffer) => JSON.parse(ece.decrypt(body, { version: 'aes128gcm', privateKey: ecdh, authSecret: b64url(auth) }).toString())
  return { device, read }
}

const vapid = { ...webpush.generateVAPIDKeys(), subject: 'https://github.com/Jerotsv/toma-a-toma' }
const payload: Payload = { title: 'Toca Amoxicilina a Lucía', body: '5 ml · Casa', tag: 'med:amoxi', url: 'https://jerotsv.github.io/toma-a-toma/' }

describe('enviar un aviso', () => {
  it('va cifrado para ese móvil, firmado por la app y con caducidad de una hora', async () => {
    const phone = fakePhone()
    const fetchFn = vi.fn(async (_url: string, _init: RequestInit) => new Response(null, { status: 201 }))
    const send = makeSender(vapid, fetchFn as unknown as typeof fetch)
    expect(await send(phone.device, payload)).toBe('ok')
    const [url, init] = fetchFn.mock.calls[0]
    expect(url).toBe(phone.device.endpoint)
    const headers = init.headers as Record<string, string>
    expect(headers['Content-Encoding']).toBe('aes128gcm')
    expect(headers.TTL).toBe('3600')
    expect(headers.Authorization).toMatch(new RegExp(`^vapid t=.+, k=${vapid.publicKey}$`))
    const body = Buffer.from(init.body as Uint8Array)
    expect(body.toString()).not.toContain('Amoxicilina') // nadie por el camino puede leerlo
    expect(phone.read(body)).toEqual(payload)
  })

  it('si el móvil ya no acepta avisos, hay que olvidarlo; otros fallos no', async () => {
    const { device } = fakePhone()
    const answer = (status: number) => makeSender(vapid, (async () => new Response(null, { status })) as unknown as typeof fetch)
    expect(await answer(410)(device, payload)).toBe('gone')
    expect(await answer(404)(device, payload)).toBe('gone')
    expect(await answer(500)(device, payload)).toBe('error')
    expect(await makeSender(vapid, (async () => { throw new Error('sin red') }) as unknown as typeof fetch)(device, payload)).toBe('error')
  })
})

describe('cada minuto', () => {
  const now = new Date('2026-07-14T07:00:00Z')
  const data: PlanData = {
    groups: [{ id: 'casa', name: 'Casa' }],
    members: [{ groupId: 'casa', userId: 'jero', name: 'Papá', admin: true }],
    patients: [{ id: 'lucia', groupId: 'casa', name: 'Lucía', type: 'person', tint: 'rose' }],
    medicines: [{ id: 'amoxi', patientId: 'lucia', name: 'Amoxicilina', amount: '5 ml', kind: 'fixed', everyHours: 8, startsAt: now.toISOString(), days: 7 }],
    doses: [],
  }
  const listener = (endpoint: string) => ({ device: endpoint, endpoint, p256dh: 'k', auth: 'a', userId: 'jero', lang: 'es' as const, tz: 'Europe/Madrid' })

  function fakeDb(endpoints: string[]): AvisosDb & { claimed: Set<string>; forgotten: string[] } {
    const claimed = new Set<string>()
    const forgotten: string[] = []
    return {
      claimed, forgotten,
      listeners: async () => endpoints.map(listener),
      prefs: async () => [],
      data: async () => data,
      claim: async (ref) => (claimed.has(ref) ? false : (claimed.add(ref), true)),
      forget: async (e) => { forgotten.push(e) },
    }
  }

  it('manda el aviso a cada móvil una sola vez, aunque se ejecute otra vez', async () => {
    const db = fakeDb(['https://push.example/movil', 'https://push.example/tablet'])
    const send = vi.fn<Send>(async () => 'ok')
    expect(await runAvisos(db, send, now, 'https://app')).toEqual({ notices: 1, sent: 2, failed: 0, forgotten: 0 })
    expect(send.mock.calls[0][1]).toEqual({ title: 'Toca Amoxicilina a Lucía', body: '5 ml · Casa', tag: 'med:amoxi', url: 'https://app' })
    expect(await runAvisos(db, send, new Date(now.getTime() + 60_000), 'https://app')).toEqual({ notices: 0, sent: 0, failed: 0, forgotten: 0 })
    expect(send).toHaveBeenCalledTimes(2)
  })

  it('olvida los móviles que ya no aceptan avisos', async () => {
    const db = fakeDb(['https://push.example/viejo'])
    expect(await runAvisos(db, async () => 'gone', now, 'https://app')).toMatchObject({ forgotten: 1 })
    expect(db.forgotten).toEqual(['https://push.example/viejo'])
  })

  it('sin móviles con avisos, ni mira las medicinas', async () => {
    const db = fakeDb([])
    const spy = vi.spyOn(db, 'data')
    expect(await runAvisos(db, async () => 'ok', now, 'https://app')).toEqual({ notices: 0, sent: 0, failed: 0, forgotten: 0 })
    expect(spy).not.toHaveBeenCalled()
  })
})
