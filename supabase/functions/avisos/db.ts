// Las consultas de la función «avisos». Va conectada directamente a la base de datos del proyecto.
import type { Sql } from 'postgres'
import type { AvisosDb } from '../../../src/server/avisos.ts'
import type { Kind, PatientType, Tint } from '../../../src/domain/types.ts'

/** Las tomas apuntadas en este rato cuentan para «X le ha dado…» (un poco más que la ventana del aviso). */
const RECENT = '15 minutes'
const iso = (d: Date | string | null) => (d == null ? undefined : new Date(d).toISOString())

export function makeDb(sql: Sql): AvisosDb {
  return {
    async listeners() {
      const rows = await sql<{ endpoint: string; p256dh: string; auth: string; user_id: string; lang: 'es' | 'en'; tz: string | null; qf: string | null; qt: string | null }[]>`
        select s.endpoint, s.p256dh, s.auth, s.user_id::text, s.lang, n.tz,
               to_char(n.quiet_from, 'HH24:MI') as qf, to_char(n.quiet_to, 'HH24:MI') as qt
        from public.push_subscriptions s
        left join public.notify_settings n on n.user_id = s.user_id`
      return rows.map((r) => ({
        device: r.endpoint, endpoint: r.endpoint, p256dh: r.p256dh, auth: r.auth, userId: r.user_id, lang: r.lang,
        tz: r.tz ?? 'Europe/Madrid', quiet: r.qf && r.qt ? { from: r.qf, to: r.qt } : undefined,
      }))
    },

    async prefs(users) {
      const rows = await sql<{ user_id: string; group_id: string; due: boolean; given: boolean }[]>`
        select user_id::text, group_id::text, due, given from public.notify_prefs where user_id = any(${users}::uuid[])`
      return rows.map((r) => ({ userId: r.user_id, groupId: r.group_id, due: r.due, given: r.given }))
    },

    async data(users) {
      const groups = await sql<{ id: string; name: string }[]>`
        select g.id::text, g.name from public.groups g
        where exists (select 1 from public.members m where m.group_id = g.id and m.user_id = any(${users}::uuid[]))`
      const ids = groups.map((g) => g.id)
      if (!ids.length) return { groups: [], members: [], patients: [], medicines: [], doses: [] }
      const [members, patients, medicines, doses] = await Promise.all([
        sql<{ group_id: string; user_id: string }[]>`select group_id::text, user_id::text from public.members where group_id = any(${ids}::uuid[])`,
        sql<{ id: string; group_id: string; name: string; type: PatientType; tint: Tint }[]>`
          select id::text, group_id::text, name, type, tint from public.patients where group_id = any(${ids}::uuid[])`,
        sql<{ id: string; patient_id: string; name: string; amount: string; kind: Kind; every_hours: string; max_per_day: number | null; starts_at: Date; days: number | null; next_at: Date | null; next_set_at: Date | null }[]>`
          select id::text, patient_id::text, name, amount, kind, every_hours::text, max_per_day, starts_at, days, next_at, next_set_at
          from public.medicines where group_id = any(${ids}::uuid[]) and stopped_at is null`,
        // La última toma de cada medicina (para saber cuándo toca la siguiente) y las apuntadas hace poco.
        sql<{ id: string; medicine_id: string; at: Date; given_by: string | null; by_name: string; logged_at: Date | null }[]>`
          select * from (
            select distinct on (medicine_id) id::text, medicine_id::text, at, given_by::text, by_name, logged_at
            from public.doses where group_id = any(${ids}::uuid[]) order by medicine_id, at desc
          ) last
          union
          select id::text, medicine_id::text, at, given_by::text, by_name, logged_at
          from public.doses where group_id = any(${ids}::uuid[]) and coalesce(logged_at, at) > now() - ${RECENT}::interval`,
      ])
      return {
        groups,
        members: members.map((m) => ({ groupId: m.group_id, userId: m.user_id, name: '', admin: false })),
        patients: patients.map((p) => ({ id: p.id, groupId: p.group_id, name: p.name, type: p.type, tint: p.tint })),
        medicines: medicines.map((m) => ({
          id: m.id, patientId: m.patient_id, name: m.name, amount: m.amount, kind: m.kind, everyHours: Number(m.every_hours),
          maxPerDay: m.max_per_day ?? undefined, startsAt: iso(m.starts_at)!, days: m.days,
          nextOverride: m.next_at && m.next_set_at ? { at: iso(m.next_at)!, setAt: iso(m.next_set_at)!, by: '' } : undefined,
        })),
        doses: doses.map((d) => ({ id: d.id, medicineId: d.medicine_id, at: iso(d.at)!, by: d.by_name, byId: d.given_by ?? undefined, loggedAt: iso(d.logged_at) })),
      }
    },

    async claim(ref) {
      const rows = await sql`insert into public.notices_sent (ref) values (${ref}) on conflict do nothing returning ref`
      return rows.length > 0
    },

    async forget(endpoint) {
      await sql`delete from public.push_subscriptions where endpoint = ${endpoint}`
    },
  }
}
