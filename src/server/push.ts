// Enviar un aviso a un móvil con el estándar de notificaciones web (Web Push).
// El contenido va cifrado para ese móvil: el servicio que lo entrega (Google, Apple, Mozilla) no lo puede leer.
// La librería solo prepara la petición; la enviamos con fetch, que funciona igual en Node y en el servidor (Deno).
import webpush from 'web-push'

export interface Device {
  endpoint: string
  p256dh: string
  auth: string
}

export interface Payload {
  title: string
  body: string
  tag: string
  /** Página que se abre al tocar el aviso. */
  url: string
}

/** 'gone': el móvil ya no acepta avisos (los desactivó o desinstaló la app); hay que olvidarlo. */
export type SendResult = 'ok' | 'gone' | 'error'
export type Send = (device: Device, payload: Payload) => Promise<SendResult>

export interface Vapid {
  publicKey: string
  privateKey: string
  /** Contacto para los servicios de avisos: una dirección https o mailto. */
  subject: string
}

export function makeSender(vapid: Vapid, fetchFn: typeof fetch = fetch): Send {
  return async (device, payload) => {
    try {
      const req = webpush.generateRequestDetails(
        { endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } },
        JSON.stringify(payload),
        // Si el móvil está apagado, el aviso espera como mucho una hora: después ya no sirve.
        { vapidDetails: vapid, TTL: 3600, urgency: 'high' },
      )
      const headers = Object.fromEntries(Object.entries(req.headers).map(([k, v]) => [k, String(v)]))
      const res = await fetchFn(req.endpoint, { method: req.method, headers, body: req.body as BodyInit | null })
      if (res.status === 404 || res.status === 410) return 'gone'
      return res.ok ? 'ok' : 'error'
    } catch {
      return 'error'
    }
  }
}
