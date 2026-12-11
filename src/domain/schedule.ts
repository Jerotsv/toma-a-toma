// Las reglas de las tomas: cuándo toca la siguiente, si es demasiado pronto, en qué día del tratamiento
// vamos… Funciones puras (sin pantalla ni base de datos): reciben «ahora» y devuelven el resultado.
// La app nunca recomienda dosis: solo aplica lo que la familia ha apuntado.
import type { Dose, ID, Medicine } from './types.ts'

export const HOUR = 3_600_000
export const DAY = 24 * HOUR
/** Una toma de pauta fija se puede dar hasta 15 min antes de su hora sin que cuente como «antes de tiempo». */
export const EARLY_TOLERANCE_MS = 15 * 60_000
/** Pasados 15 min de su hora sin darla, la toma está «retrasada» (y se avisa otra vez). */
export const LATE_AFTER_MS = 15 * 60_000
/** Si alguien la ha dado hace menos de esto, se avisa antes de darla otra vez. */
export const RECENT_MS = 10 * 60_000

export type State =
  | 'wait' // todavía no toca
  | 'due' // toca ahora (pauta fija)
  | 'late' // tocaba hace más de 15 min
  | 'can' // si hace falta: ya se puede dar
  | 'finished' // tratamiento terminado
  | 'stopped' // parado a mano

export interface Status {
  state: State
  /** Fija: cuándo toca. Si hace falta: desde cuándo se puede (null = ya, sin límite). */
  nextAt: Date | null
  last?: Dose
  /** Tratamientos con fin: día actual y total. */
  day?: { n: number; total: number }
  /** Si hace falta: por qué hay que esperar. */
  reason?: 'gap' | 'maxPerDay'
  /** Alguien del grupo ha cambiado la hora de la próxima. */
  moved?: boolean
}

const t = (iso: string) => new Date(iso).getTime()

/** Tomas de una medicina, de la más reciente a la más antigua. */
export function dosesOf(medicineId: ID, doses: Dose[]): Dose[] {
  return doses.filter((d) => d.medicineId === medicineId).sort((a, b) => t(b.at) - t(a.at))
}

/** El cambio de hora (lo puede hacer cualquiera del grupo) vale mientras no se haya dado una toma después de hacerlo. */
function activeOverride(med: Medicine, last?: Dose) {
  const o = med.nextOverride
  if (!o) return undefined
  return !last || t(last.at) < t(o.setAt) ? o : undefined
}

export function statusOf(med: Medicine, doses: Dose[], now: Date): Status {
  const mine = dosesOf(med.id, doses)
  const last = mine[0]
  const nowMs = now.getTime()
  const start = t(med.startsAt)
  const every = med.everyHours * HOUR

  // Parada es parada, aunque la hora de quien la paró vaya unos segundos por delante de la de este móvil.
  if (med.stoppedAt) return { state: 'stopped', nextAt: null, last }

  const end = med.days == null ? null : start + med.days * DAY
  const day = med.days == null ? undefined : { n: Math.min(Math.max(Math.floor((nowMs - start) / DAY) + 1, 1), med.days), total: med.days }
  if (end !== null && nowMs >= end) return { state: 'finished', nextAt: null, last, day }

  const override = activeOverride(med, last)

  if (med.kind === 'fixed') {
    // La siguiente cuenta desde la toma real: si se dio tarde, la siguiente también se retrasa (nunca se juntan dos).
    let next = last ? t(last.at) + every : start
    if (override) next = t(override.at)
    if (end !== null && next >= end) return { state: 'finished', nextAt: null, last, day }
    const state: State = nowMs < next ? 'wait' : nowMs < next + LATE_AFTER_MS ? 'due' : 'late'
    return { state, nextAt: new Date(next), last, day, moved: !!override }
  }

  // Si hace falta: hay que esperar el mínimo de horas desde la última y, si hay máximo al día, no pasarlo.
  let earliest = last ? t(last.at) + every : -Infinity
  let reason: Status['reason'] = last ? 'gap' : undefined
  if (med.maxPerDay) {
    const inWindow = mine.filter((d) => t(d.at) > nowMs - DAY)
    if (inWindow.length >= med.maxPerDay) {
      const freesAt = t(inWindow[inWindow.length - 1].at) + DAY
      if (freesAt > earliest) { earliest = freesAt; reason = 'maxPerDay' }
    }
  }
  if (override) { earliest = t(override.at); reason = undefined }
  const nextAt = Number.isFinite(earliest) ? new Date(earliest) : null
  if (nowMs >= earliest) return { state: 'can', nextAt, last, day, moved: !!override }
  return { state: 'wait', nextAt, last, day, reason, moved: !!override }
}

/** ¿Darla a esta hora sería antes de tiempo? Se avisa, pero no se impide. */
export function isTooEarly(med: Medicine, status: Status, at: Date): boolean {
  if (!status.nextAt || (status.state !== 'wait' && status.state !== 'due' && status.state !== 'late')) return false
  const tolerance = med.kind === 'fixed' ? EARLY_TOLERANCE_MS : 0
  return at.getTime() < status.nextAt.getTime() - tolerance
}

/** Si alguien que no eres tú la ha dado hace muy poco (para no dar dos veces la misma toma). */
export function recentByOther(status: Status, isMine: (d: Dose) => boolean, now: Date): Dose | undefined {
  const last = status.last
  if (!last || isMine(last)) return undefined
  return now.getTime() - t(last.at) < RECENT_MS ? last : undefined
}

/** De dos medicinas alternas, a cuál le toca: a la que hace más que no se da (o nunca se ha dado). */
export function alternateTurn(a: Medicine, b: Medicine, doses: Dose[]): ID {
  const la = dosesOf(a.id, doses)[0]
  const lb = dosesOf(b.id, doses)[0]
  if (!la) return a.id
  if (!lb) return b.id
  return t(la.at) <= t(lb.at) ? a.id : b.id
}

/** Franjas del pastillero. El «día» va de 06:00 a 06:00: lo de las 3 de la mañana es la noche de hoy. */
export type Slot = 'morning' | 'afternoon' | 'night'
export const SLOTS: Slot[] = ['morning', 'afternoon', 'night']

export function slotOf(d: Date): Slot {
  const h = d.getHours()
  if (h >= 6 && h < 14) return 'morning'
  if (h >= 14 && h < 21) return 'afternoon'
  return 'night'
}

/** Inicio del «día» del pastillero (las 06:00 de hoy, o de ayer si aún no son las 6). */
export function dayStart(now: Date): Date {
  const d = new Date(now)
  if (d.getHours() < 6) d.setDate(d.getDate() - 1)
  d.setHours(6, 0, 0, 0)
  return d
}

/**
 * Fin del «día» del pastillero (las 06:00 del día siguiente). Se cuenta en el calendario, no sumando 24 h:
 * el día del cambio de hora dura 23 o 25 horas.
 */
export function dayEnd(now: Date): Date {
  const d = dayStart(now)
  d.setDate(d.getDate() + 1)
  d.setHours(6, 0, 0, 0)
  return d
}

/** Tomas de una medicina en el día del pastillero, por franja. */
export function dosesToday(medicineId: ID, doses: Dose[], now: Date): Record<Slot, Dose[]> {
  const from = dayStart(now).getTime()
  const to = dayEnd(now).getTime()
  const out: Record<Slot, Dose[]> = { morning: [], afternoon: [], night: [] }
  for (const d of dosesOf(medicineId, doses).reverse()) {
    const ms = t(d.at)
    if (ms >= from && ms < to) out[slotOf(new Date(ms))].push(d)
  }
  return out
}

/** ¿La próxima toma cae dentro del día del pastillero que se ve? */
export function isToday(d: Date, now: Date): boolean {
  return d.getTime() >= dayStart(now).getTime() && d.getTime() < dayEnd(now).getTime()
}

/** Tiempo que falta, redondeado al minuto hacia arriba: «1 h 05 min». */
export function timeLeft(from: Date, to: Date): { h: number; m: number } {
  const mins = Math.max(0, Math.ceil((to.getTime() - from.getTime()) / 60_000))
  return { h: Math.floor(mins / 60), m: mins % 60 }
}
