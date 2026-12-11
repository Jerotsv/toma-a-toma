// Avisos de Toma a toma: lo carga el service worker de la app (vite.config.ts, workbox.importScripts).
// Muestra el aviso que manda el servidor y, al tocarlo, abre la app (o la trae al frente si ya está abierta).
self.addEventListener('push', (event) => {
  let data = {}
  try { data = event.data ? event.data.json() : {} } catch { data = {} }
  event.waitUntil(self.registration.showNotification(data.title || 'Toma a toma', {
    body: data.body || '',
    // Un aviso por medicina: el segundo aviso sustituye al primero en vez de amontonarse.
    // (renotify sin tag hace fallar showNotification en Chrome: sin tag, no se pide.)
    tag: data.tag || undefined,
    renotify: !!data.tag,
    // Se queda en pantalla hasta que lo tocas: es una medicina, no una noticia.
    requireInteraction: true,
    icon: 'icon-192.png',
    badge: 'icon-192.png',
    vibrate: [200, 100, 200],
    data: { url: data.url || self.registration.scope },
  }))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = (event.notification.data && event.notification.data.url) || self.registration.scope
  event.waitUntil((async () => {
    const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    const app = open.find((c) => c.url.startsWith(self.registration.scope))
    if (app) return app.focus()
    return self.clients.openWindow(url)
  })())
})
