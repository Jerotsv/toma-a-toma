// Qué avisos hay que mandar ahora mismo. Lo usa la función del servidor que se ejecuta cada minuto
// (supabase/functions/avisos); aquí solo está la regla, sin base de datos ni red, para poder probarla.
// Usa las mismas cuentas que la pantalla (statusOf): hora real de la última toma, cambios de hora,
// tratamientos que terminan o se paran.
// Los imports llevan «.ts» para que el servidor (Deno) pueda usar este mismo archivo.
import { HOUR, statusOf } from './schedule.ts'
import type { Data, ID } from './types.ts'

/** Si nadie la ha apuntado en esta hora, ya no se insiste más (el segundo aviso es solo uno). */
export const LATE_UNTIL_MS = HOUR
/** Una toma apuntada hace más de esto ya no se avisa (por si el servidor estuvo parado un rato). */
export const GIVEN_WINDOW_MS = 10 * 60_000

export type Lang = 'es' | 'en'

/** Un móvil con los avisos activados, con lo que su dueño ha elegido para todos sus grupos. */
export interface Listener {
  /** El móvil (su dirección de avisos). Una persona puede tener varios, cada uno en su idioma. */
  device: string
  userId: ID
  lang: Lang
  /** Zona horaria del móvil, para las horas de silencio y la hora que sale en el aviso. */
  tz: string
  /** Horas de silencio, «HH:MM». Puede cruzar la medianoche (23:00 → 07:00). */
  quiet?: { from: string; to: string }
}

/** Lo que cada persona ha elegido para un grupo. Si no hay nada: avisos de las tomas sí, de quién las da no. */
export interface GroupPref {
  userId: ID
  groupId: ID
  due: boolean
  given: boolean
}

export interface Notice {
  /** Identificador único del aviso: el servidor lo apunta y nunca lo manda dos veces. */
  ref: string
  messages: { device: string; userId: ID; title: string; body: string; tag: string }[]
}

export type PlanData = Pick<Data, 'groups' | 'members' | 'patients' | 'medicines' | 'doses'>

const TEXT = {
  es: {
    due: (med: string, who: string) => `Toca ${med} a ${who}`,
    dueBody: (amount: string, group: string) => `${amount} · ${group}`,
    late: (med: string, who: string) => `Sin apuntar: ${med} a ${who}`,
    lateBody: (time: string) => `Tocaba a las ${time} y nadie lo ha apuntado. Si ya se la habéis dado, apuntadlo.`,
    given: (by: string, med: string, who: string) => `${by} le ha dado ${med} a ${who}`,
    givenBody: (time: string, group: string) => `A las ${time} · ${group}`,
  },
  en: {
    due: (med: string, who: string) => `Time for ${med} for ${who}`,
    dueBody: (amount: string, group: string) => `${amount} · ${group}`,
    late: (med: string, who: string) => `Not logged: ${med} for ${who}`,
    lateBody: (time: string) => `It was due at ${time} and nobody has logged it. If it was already given, log it.`,
    given: (by: string, med: string, who: string) => `${by} gave ${med} to ${who}`,
    givenBody: (time: string, group: string) => `At ${time} · ${group}`,
  },
} satisfies Record<Lang, unknown>

/** «HH:MM» en la zona horaria de esa persona. */
export function clock(d: Date, tz: string): string {
  try {
    return new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d)
  } catch {
    return new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d)
  }
}

/** ¿Es hora de silencio para esta persona? */
export function isQuiet(l: Listener, now: Date): boolean {
  if (!l.quiet || l.quiet.from === l.quiet.to) return false
  const t = clock(now, l.tz)
  const { from, to } = l.quiet
  return from < to ? t >= from && t < to : t >= from || t < to
}

/** Los avisos que tocan en este minuto. El servidor descarta los que ya mandó (por `ref`). */
export function planNotices(data: PlanData, listeners: Listener[], prefs: GroupPref[], now: Date): Notice[] {
  const pref = (userId: ID, groupId: ID) => prefs.find((p) => p.userId === userId && p.groupId === groupId) ?? { due: true, given: false }
  /** Quién del grupo quiere este tipo de aviso ahora (con los avisos activados y fuera de sus horas de silencio). */
  const audience = (groupId: ID, kind: 'due' | 'given', except?: ID) => {
    const inGroup = new Set(data.members.filter((m) => m.groupId === groupId && m.userId && m.userId !== except).map((m) => m.userId))
    return listeners.filter((l) => inGroup.has(l.userId) && pref(l.userId, groupId)[kind] && !isQuiet(l, now))
  }

  const out: Notice[] = []
  for (const med of data.medicines) {
    const patient = data.patients.find((p) => p.id === med.patientId)
    const group = patient && data.groups.find((g) => g.id === patient.groupId)
    if (!patient || !group) continue
    const tag = `med:${med.id}`

    // Las de pauta fija avisan a su hora y, si a los 15 min nadie la ha apuntado, una vez más.
    if (med.kind === 'fixed') {
      const s = statusOf(med, data.doses, now)
      const at = s.nextAt
      if (at && (s.state === 'due' || (s.state === 'late' && now.getTime() < at.getTime() + LATE_UNTIL_MS))) {
        const kind = s.state === 'due' ? 'due' : 'late'
        const who = audience(group.id, 'due')
        if (who.length) {
          out.push({
            ref: `${kind}:${med.id}:${at.toISOString()}`,
            messages: who.map((l) => {
              const tx = TEXT[l.lang]
              return kind === 'due'
                ? { device: l.device, userId: l.userId, title: tx.due(med.name, patient.name), body: tx.dueBody(med.amount, group.name), tag }
                : { device: l.device, userId: l.userId, title: tx.late(med.name, patient.name), body: tx.lateBody(clock(at, l.tz)), tag }
            }),
          })
        }
      }
    }

    // Quien lo ha pedido se entera de las tomas que dan los demás (de cualquier tipo de medicina).
    for (const d of data.doses) {
      if (d.medicineId !== med.id) continue
      const loggedAt = new Date(d.loggedAt ?? d.at).getTime()
      if (now.getTime() - loggedAt > GIVEN_WINDOW_MS || loggedAt > now.getTime() + 60_000) continue
      const who = audience(group.id, 'given', d.byId)
      if (!who.length) continue
      out.push({
        ref: `given:${d.id}`,
        messages: who.map((l) => {
          const tx = TEXT[l.lang]
          return { device: l.device, userId: l.userId, title: tx.given(d.by, med.name, patient.name), body: tx.givenBody(clock(new Date(d.at), l.tz), group.name), tag }
        }),
      })
    }
  }
  return out
}
