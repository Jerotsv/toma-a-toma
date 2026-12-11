// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AppContext, type AppApi } from '../app-context'
import { dicts } from '../i18n'
import { sampleData } from '../data/sample'
import type { Avisos, Cloud, GroupNotify, Quiet } from '../data/cloud'
import { GroupNotifySection, NotifySettings } from './Notifications'
import { syncPush } from '../data/push'

function fakeAvisos() {
  const state = { saved: [] as unknown[], removed: [] as string[], quiet: null as Quiet | null, tz: '', group: null as GroupNotify | null }
  const avisos: Avisos = {
    save: async (d, lang) => { state.saved.push({ ...d, lang }) },
    remove: async (e) => { state.removed.push(e) },
    quiet: async () => state.quiet,
    setQuiet: async (q, tz) => { state.quiet = q; state.tz = tz },
    setTz: async (tz) => { state.tz = tz },
    group: async () => state.group ?? { due: true, given: false },
    setGroup: async (_g, v) => { state.group = v },
  }
  return { avisos, state }
}

function renderWith(ui: React.ReactNode, avisos?: Avisos) {
  const api: AppApi = {
    t: dicts.es, data: sampleData(new Date()), now: new Date(), dispatch: () => {}, give: () => {}, openMedicine: () => {},
    cloud: avisos ? ({ avisos } as unknown as Cloud) : null, reload: async () => {}, notify: () => {},
  }
  return render(<AppContext.Provider value={api}>{ui}</AppContext.Provider>)
}

/** Un navegador con avisos: permiso, service worker y suscripción de mentira. */
function browserWithPush(permission: NotificationPermission = 'default') {
  let current: PushSubscription | null = null
  const sub = {
    endpoint: 'https://push.example/movil',
    toJSON: () => ({ endpoint: 'https://push.example/movil', keys: { p256dh: 'clave-p256dh', auth: 'clave-auth' } }),
    unsubscribe: vi.fn(async () => { current = null; return true }),
  } as unknown as PushSubscription
  const pushManager = { getSubscription: async () => current, subscribe: vi.fn(async () => (current = sub)) }
  const reg = { pushManager }
  Object.defineProperty(navigator, 'serviceWorker', { value: { getRegistration: async () => reg, ready: Promise.resolve(reg) }, configurable: true })
  vi.stubGlobal('PushManager', class {})
  const requestPermission = vi.fn(async () => 'granted' as NotificationPermission)
  vi.stubGlobal('Notification', { permission, requestPermission })
  vi.stubEnv('VITE_VAPID_PUBLIC_KEY', 'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U')
  return { pushManager, requestPermission, sub }
}

beforeEach(() => { vi.unstubAllEnvs() })
afterEach(() => {
  delete (navigator as unknown as Record<string, unknown>).serviceWorker
  vi.unstubAllEnvs()
})

describe('avisos en Ajustes', () => {
  it('con la familia de ejemplo explica que llegan con los grupos reales', () => {
    renderWith(<NotifySettings lang="es" />)
    expect(screen.getByText(dicts.es.notifyDemo)).toBeInTheDocument()
  })

  it('activarlos pide permiso, se suscribe y lo guarda en el servidor; luego deja poner horas de silencio', async () => {
    const user = userEvent.setup()
    const { requestPermission, pushManager } = browserWithPush()
    const { avisos, state } = fakeAvisos()
    renderWith(<NotifySettings lang="es" />, avisos)
    await user.click(await screen.findByRole('button', { name: 'Activar avisos en este móvil' }))
    expect(requestPermission).toHaveBeenCalled()
    expect(pushManager.subscribe).toHaveBeenCalledWith(expect.objectContaining({ userVisibleOnly: true }))
    expect(state.saved).toEqual([{ endpoint: 'https://push.example/movil', p256dh: 'clave-p256dh', auth: 'clave-auth', lang: 'es' }])
    expect(await screen.findByText('Avisos activados en este móvil.')).toBeInTheDocument()
    // La zona horaria se guarda ya al activarlos (las horas de los avisos salen en la hora de este móvil).
    expect(state.tz).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone)
    expect(state.quiet).toBeNull()

    await user.click(await screen.findByRole('checkbox', { name: 'Horas de silencio' }))
    await waitFor(() => expect(state.quiet).toEqual({ from: '23:00', to: '07:00' }))
    expect(state.tz).not.toBe('')
    expect(screen.getByLabelText('Desde')).toHaveValue('23:00')
  })

  it('desactivarlos en este móvil lo quita del servidor', async () => {
    const user = userEvent.setup()
    const { sub } = browserWithPush('granted')
    const { avisos, state } = fakeAvisos()
    await (navigator.serviceWorker.ready as Promise<{ pushManager: { subscribe: () => Promise<unknown> } }>).then((r) => r.pushManager.subscribe())
    renderWith(<NotifySettings lang="es" />, avisos)
    await user.click(await screen.findByRole('button', { name: 'Desactivar en este móvil' }))
    expect(state.removed).toEqual(['https://push.example/movil'])
    expect(sub.unsubscribe).toHaveBeenCalled()
    expect(await screen.findByRole('button', { name: 'Activar avisos en este móvil' })).toBeInTheDocument()
  })

  it('al abrir la app, un móvil con avisos le recuerda al servidor su idioma y su zona horaria', async () => {
    browserWithPush('granted')
    const { avisos, state } = fakeAvisos()
    await (navigator.serviceWorker.ready as Promise<{ pushManager: { subscribe: () => Promise<unknown> } }>).then((r) => r.pushManager.subscribe())
    await syncPush(avisos, 'en')
    expect(state.saved).toEqual([expect.objectContaining({ endpoint: 'https://push.example/movil', lang: 'en' })])
    expect(state.tz).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone)
  })

  it('si la app aún no tiene su clave de avisos, no culpa al navegador', async () => {
    browserWithPush()
    vi.stubEnv('VITE_VAPID_PUBLIC_KEY', '')
    renderWith(<NotifySettings lang="es" />, fakeAvisos().avisos)
    expect(await screen.findByText(dicts.es.notifyNotReady)).toBeInTheDocument()
  })

  it('si los bloqueó, explica dónde activarlos', async () => {
    browserWithPush('denied')
    renderWith(<NotifySettings lang="es" />, fakeAvisos().avisos)
    expect(await screen.findByText(dicts.es.notifyDenied)).toBeInTheDocument()
  })

  it('en un iPhone sin la app instalada, explica cómo instalarla', async () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)')
    renderWith(<NotifySettings lang="es" />, fakeAvisos().avisos)
    expect(await screen.findByText(dicts.es.notifyIosInstall)).toBeInTheDocument()
  })
})

describe('avisos de cada grupo', () => {
  it('de entrada: cuando toca, sí; cuando otro da una toma, no. Se cambia con un toque', async () => {
    const user = userEvent.setup()
    browserWithPush('granted')
    const { avisos, state } = fakeAvisos()
    renderWith(<GroupNotifySection groupId="casa" />, avisos)
    const due = await screen.findByRole('checkbox', { name: 'Cuando toca una toma' })
    const given = screen.getByRole('checkbox', { name: 'Cuando otra persona da una toma' })
    expect(due).toBeChecked()
    expect(given).not.toBeChecked()
    await user.click(given)
    expect(state.group).toEqual({ due: true, given: true })
    expect(screen.getByText(dicts.es.notifyNeedsDevice)).toBeInTheDocument() // este móvil aún no los tiene activados
  })
})

describe('el aviso en el móvil (push-sw.js)', () => {
  function loadWorker() {
    const listeners: Record<string, (e: unknown) => void> = {}
    const showNotification = vi.fn(async () => {})
    const focus = vi.fn()
    const openWindow = vi.fn()
    const self = {
      addEventListener: (name: string, fn: (e: unknown) => void) => { listeners[name] = fn },
      registration: { scope: 'https://jerotsv.github.io/toma-a-toma/', showNotification },
      clients: { matchAll: vi.fn(async () => [] as unknown[]), openWindow },
    }
    new Function('self', readFileSync('public/push-sw.js', 'utf8'))(self)
    return { listeners, showNotification, self, focus, openWindow }
  }
  const run = async (fn: (e: unknown) => void, e: Record<string, unknown>) => {
    let wait: Promise<unknown> = Promise.resolve()
    fn({ ...e, waitUntil: (p: Promise<unknown>) => { wait = p } })
    await wait
  }

  it('muestra el aviso, que se queda en pantalla y sustituye al anterior de la misma medicina', async () => {
    const w = loadWorker()
    await run(w.listeners.push, { data: { json: () => ({ title: 'Toca Amoxicilina a Lucía', body: '5 ml · Casa', tag: 'med:amoxi', url: 'https://jerotsv.github.io/toma-a-toma/' }) } })
    expect(w.showNotification).toHaveBeenCalledWith('Toca Amoxicilina a Lucía', expect.objectContaining({ body: '5 ml · Casa', tag: 'med:amoxi', renotify: true, requireInteraction: true }))
  })

  it('un aviso sin etiqueta también se muestra (Chrome no deja «renotify» sin etiqueta)', async () => {
    const w = loadWorker()
    await run(w.listeners.push, { data: { json: () => ({ title: 'Toma a toma', body: 'Hola' }) } })
    expect(w.showNotification).toHaveBeenCalledWith('Toma a toma', expect.objectContaining({ renotify: false, tag: undefined }))
  })

  it('al tocarlo abre la app, o la trae al frente si ya estaba abierta', async () => {
    const w = loadWorker()
    const close = vi.fn()
    await run(w.listeners.notificationclick, { notification: { close, data: { url: 'https://jerotsv.github.io/toma-a-toma/' } } })
    expect(close).toHaveBeenCalled()
    expect(w.openWindow).toHaveBeenCalledWith('https://jerotsv.github.io/toma-a-toma/')

    const focus = vi.fn()
    w.self.clients.matchAll.mockResolvedValue([{ url: 'https://jerotsv.github.io/toma-a-toma/#/', focus }])
    await run(w.listeners.notificationclick, { notification: { close, data: {} } })
    expect(focus).toHaveBeenCalled()
  })
})
