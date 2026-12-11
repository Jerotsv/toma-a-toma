// Activar y desactivar los avisos en este móvil (estándar de notificaciones web).
// La clave pública VITE_VAPID_PUBLIC_KEY identifica a la app ante el servicio de avisos del móvil;
// la privada solo la tiene el servidor (es la que firma los avisos).
import type { Avisos } from './cloud'

export type PushState =
  | 'not-ready' // la app aún no tiene su clave de avisos (no depende del móvil)
  | 'unsupported' // este navegador no puede
  | 'ios-install' // iPhone/iPad: solo con la app instalada en la pantalla de inicio
  | 'denied' // la persona los bloqueó: se cambian en los ajustes del navegador
  | 'off'
  | 'on'

const vapidKey = () => import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined

export function isIos(nav: Navigator = navigator): boolean {
  return /iPad|iPhone|iPod/.test(nav.userAgent) || (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1)
}

export function isInstalled(): boolean {
  return window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true
}

/** La zona horaria de este móvil («Europe/Madrid»). */
export const deviceTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Madrid'

const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

async function subscription(): Promise<PushSubscription | null> {
  const reg = await navigator.serviceWorker.getRegistration()
  return (await reg?.pushManager.getSubscription()) ?? null
}

export async function pushState(): Promise<PushState> {
  if (!supported()) return isIos() && !isInstalled() ? 'ios-install' : 'unsupported'
  if (!vapidKey()) return 'not-ready'
  if (Notification.permission === 'denied') return 'denied'
  return (await subscription()) ? 'on' : 'off'
}

/** La clave pública viene en base64 «para URL»; el navegador la quiere en bytes. */
export function keyBytes(b64url: string): Uint8Array<ArrayBuffer> {
  const b64 = (b64url + '='.repeat((4 - (b64url.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/')
  const raw = atob(b64)
  const out = new Uint8Array(new ArrayBuffer(raw.length))
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
  return out
}

function device(sub: PushSubscription) {
  const j = sub.toJSON()
  return { endpoint: j.endpoint!, p256dh: j.keys!.p256dh, auth: j.keys!.auth }
}

/** Pide permiso, se suscribe y se lo dice al servidor. Devuelve cómo ha quedado. */
export async function enablePush(avisos: Avisos, lang: 'es' | 'en'): Promise<PushState> {
  if (!supported() || !vapidKey()) return pushState()
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') return permission === 'denied' ? 'denied' : 'off'
  const reg = await navigator.serviceWorker.ready
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(vapidKey()!) }))
  await avisos.save(device(sub), lang)
  // Sin esto, las horas de los avisos («Tocaba a las 08:00») saldrían en la hora de Madrid.
  await avisos.setTz(deviceTimeZone())
  return 'on'
}

export async function disablePush(avisos: Avisos): Promise<PushState> {
  const sub = await subscription()
  if (sub) {
    await avisos.remove(sub.endpoint)
    await sub.unsubscribe()
  }
  return 'off'
}

/** Al borrar tus datos: este navegador deja de estar apuntado a los avisos (el servidor ya los ha olvidado). */
export async function forgetPushHere(): Promise<void> {
  if (!('serviceWorker' in navigator)) return
  await (await subscription())?.unsubscribe()
}

/** Si este móvil ya tenía los avisos, se lo recuerda al servidor (por si cambió el idioma, la sesión o la zona horaria). */
export async function syncPush(avisos: Avisos, lang: 'es' | 'en'): Promise<void> {
  if (!supported() || !vapidKey() || Notification.permission !== 'granted') return
  const sub = await subscription()
  if (!sub) return
  await avisos.save(device(sub), lang)
  await avisos.setTz(deviceTimeZone())
}
