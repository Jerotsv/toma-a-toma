import { useEffect, useState, type Dispatch, type SetStateAction } from 'react'

/** Cómo se guarda un valor en localStorage: por defecto, en JSON. */
export interface Codec<T> { read: (raw: string) => T | undefined; write: (v: T) => string }

const json = <T>(): Codec<T> => ({
  read: (raw) => { try { return JSON.parse(raw) as T } catch { return undefined } },
  write: (v) => JSON.stringify(v),
})

/** Lee un valor guardado; si no hay (o el navegador no deja), el valor inicial. */
export function readStored<T>(key: string, initial: T, codec: Codec<T> = json<T>()): T {
  try {
    const raw = localStorage.getItem(key)
    if (raw === null) return initial
    return codec.read(raw) ?? initial
  } catch {
    return initial
  }
}

export function writeStored<T>(key: string, v: T, codec: Codec<T> = json<T>()) {
  try { localStorage.setItem(key, codec.write(v)) } catch { /* modo privado o sin espacio: no se recuerda */ }
}

/** Estado que se recuerda entre visitas (en este dispositivo). */
export function useStoredState<T>(key: string, initial: T, codec?: Codec<T>): [T, Dispatch<SetStateAction<T>>] {
  const [v, setV] = useState<T>(() => readStored(key, initial, codec))
  useEffect(() => { writeStored(key, v, codec) }, [key, v]) // eslint-disable-line react-hooks/exhaustive-deps -- el codec no cambia
  return [v, setV]
}

/** Un sí/no guardado como «1» o «0». */
export const flag: Codec<boolean> = { read: (raw) => raw === '1', write: (v) => (v ? '1' : '0') }
