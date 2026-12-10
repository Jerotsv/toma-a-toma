// Versiones nuevas de la app. La nueva se descarga sola en segundo plano; cuando está lista, la app
// ofrece «Actualizar» (sin interrumpir: si no se pulsa, se usará la próxima vez que se abra).
import { useSyncExternalStore } from 'react'

let apply: (() => void) | null = null
const listeners = new Set<() => void>()

/** Lo llama el registro del service worker (main.tsx) cuando hay una versión nueva esperando. */
export function updateReady(fn: () => void) {
  apply = fn
  for (const l of listeners) l()
}

/** La función para pasar a la versión nueva, o null si no hay ninguna. */
export function useUpdate(): (() => void) | null {
  return useSyncExternalStore(
    (l) => { listeners.add(l); return () => listeners.delete(l) },
    () => apply,
  )
}
