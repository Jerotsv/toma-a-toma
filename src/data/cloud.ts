// Los grupos reales, en Supabase. Aquí se traducen las filas de la base de datos al modelo de la app
// (y al revés) y se definen las peticiones que corresponden a cada acción.
// Las reglas de quién puede hacer qué están en la base de datos (supabase/migrations): la app no se fía de sí misma.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Data, Dose, ID, Medicine, Patient, Tint } from '../domain/types'
import { HISTORY_DAYS, extendedDays, groupOfMedicine, type Action } from './store'
import { DAY } from '../domain/schedule'

// ─── Filas de la base de datos ───────────────────────────────────────────────────────────────────

export interface Rows {
  me: ID
  profiles: { id: ID; name: string }[]
  groups: { id: ID; name: string }[]
  members: { group_id: ID; user_id: ID; admin: boolean; joined_at: string }[]
  patients: { id: ID; group_id: ID; name: string; type: 'person' | 'pet'; tint: Tint }[]
  medicines: {
    id: ID; group_id: ID; patient_id: ID; name: string; amount: string; kind: 'fixed' | 'asNeeded'
    every_hours: number; max_per_day: number | null; starts_at: string; days: number | null; alternate_with: ID | null
    next_at: string | null; next_set_at: string | null; next_set_by: ID | null; stopped_at: string | null
  }[]
  doses: { id: ID; group_id: ID; medicine_id: ID; at: string; given_by: ID | null; by_name: string; early: boolean; logged_at: string | null }[]
}

/** Fecha del servidor («2026-12-10 15:09:00+00») en el mismo formato que las del móvil («…T15:09:00.000Z»). */
const iso = (v: string) => new Date(v).toISOString()

/** Filas → datos de la app. El nombre de cada miembro sale de su perfil (si lo cambia, cambia en todo). */
export function fromRows(r: Rows): Data {
  const names = new Map(r.profiles.map((p) => [p.id, p.name]))
  const nameOf = (id: ID | null, fallback = '') => (id && names.get(id)) || fallback
  return {
    me: nameOf(r.me),
    meId: r.me,
    groups: r.groups.map((g) => ({ id: g.id, name: g.name })),
    members: r.members
      .slice()
      .sort((a, b) => Date.parse(a.joined_at) - Date.parse(b.joined_at))
      .map((m) => ({ groupId: m.group_id, userId: m.user_id, name: nameOf(m.user_id, '—'), admin: m.admin, joinedAt: iso(m.joined_at) })),
    patients: r.patients.map((p): Patient => ({ id: p.id, groupId: p.group_id, name: p.name, type: p.type, tint: p.tint })),
    medicines: r.medicines.map((m): Medicine => ({
      id: m.id, patientId: m.patient_id, name: m.name, amount: m.amount, kind: m.kind, everyHours: Number(m.every_hours),
      ...(m.max_per_day ? { maxPerDay: m.max_per_day } : {}),
      startsAt: iso(m.starts_at), days: m.days,
      ...(m.alternate_with ? { alternateWith: m.alternate_with } : {}),
      ...(m.next_at && m.next_set_at ? { nextOverride: { at: iso(m.next_at), setAt: iso(m.next_set_at), by: nameOf(m.next_set_by, '—') } } : {}),
      ...(m.stopped_at ? { stoppedAt: iso(m.stopped_at) } : {}),
    })),
    doses: r.doses.map((d): Dose => ({
      id: d.id, medicineId: d.medicine_id, at: iso(d.at), by: nameOf(d.given_by, d.by_name),
      ...(d.given_by ? { byId: d.given_by } : {}),
      ...(d.early ? { early: true } : {}),
      ...(d.logged_at ? { loggedAt: iso(d.logged_at) } : {}),
    })),
  }
}

// ─── Acciones → peticiones ───────────────────────────────────────────────────────────────────────

/** Una petición pendiente: se guarda tal cual en el móvil y se envía cuando hay conexión. */
export type Request =
  | { kind: 'insert'; table: 'patients' | 'medicines' | 'doses'; values: Record<string, unknown> }
  | { kind: 'update'; table: 'medicines'; id: ID; values: Record<string, unknown> }
  | { kind: 'delete'; table: 'doses'; id: ID }
  | { kind: 'rpc'; fn: 'set_my_name'; args: Record<string, unknown> }

/** Qué hay que pedir a la base de datos para una acción. Se calcula con los datos de ese momento. */
export function toRequests(a: Action, data: Data): Request[] {
  switch (a.type) {
    case 'give': {
      const groupId = groupOfMedicine(data, a.dose.medicineId)
      if (!groupId) return []
      return [{ kind: 'insert', table: 'doses', values: {
        id: a.dose.id, group_id: groupId, medicine_id: a.dose.medicineId, at: a.dose.at,
        given_by: data.meId, by_name: data.me, early: !!a.dose.early, logged_at: a.dose.loggedAt ?? null,
      } }]
    }
    case 'undo':
      return [{ kind: 'delete', table: 'doses', id: a.doseId }]
    case 'addPatient': {
      const p = a.patient
      return [{ kind: 'insert', table: 'patients', values: { id: p.id, group_id: p.groupId, name: p.name, type: p.type, tint: p.tint } }]
    }
    case 'addMedicine': {
      const m = a.medicine
      // La persona puede ser nueva (aún sin guardar): se busca en los datos que ya la incluyen.
      const groupId = data.patients.find((p) => p.id === m.patientId)?.groupId
      if (!groupId) return []
      const out: Request[] = [{ kind: 'insert', table: 'medicines', values: {
        id: m.id, group_id: groupId, patient_id: m.patientId, name: m.name, amount: m.amount, kind: m.kind,
        every_hours: m.everyHours, max_per_day: m.maxPerDay ?? null, starts_at: m.startsAt, days: m.days,
        alternate_with: m.alternateWith ?? null,
      } }]
      if (m.alternateWith) out.push({ kind: 'update', table: 'medicines', id: m.alternateWith, values: { alternate_with: m.id } })
      return out
    }
    case 'stopMedicine':
      return [{ kind: 'update', table: 'medicines', id: a.medicineId, values: { stopped_at: a.at } }]
    case 'extend': {
      const m = data.medicines.find((x) => x.id === a.medicineId)
      if (!m || m.days == null || !(a.days > 0)) return []
      return [{ kind: 'update', table: 'medicines', id: a.medicineId, values: { days: extendedDays(m, a.days, a.at), stopped_at: null } }]
    }
    case 'moveNext':
      return [{ kind: 'update', table: 'medicines', id: a.medicineId, values: { next_at: a.at, next_set_at: a.setAt } }]
    case 'setMe':
      return a.name.trim() ? [{ kind: 'rpc', fn: 'set_my_name', args: { p_name: a.name.trim() } }] : []
    case 'replace':
      return []
  }
}

/** ¿El error es de conexión (se reintenta) o de la base de datos (no tiene sentido reintentar)? */
export function isOffline(e: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true
  const msg = e instanceof Error ? e.message : typeof e === 'object' && e && 'message' in e ? String((e as { message: unknown }).message) : String(e)
  return /fetch|network|load failed|timeout|ECONNREFUSED/i.test(msg)
}

// ─── Cliente ─────────────────────────────────────────────────────────────────────────────────────

/** Espera la respuesta y, si la base de datos devuelve un error, lo lanza. */
async function ok<T>(p: PromiseLike<{ data: unknown; error: unknown }>): Promise<T> {
  const { data, error } = await p
  if (error) throw error
  return data as T
}

export interface Cloud {
  /** Entra sin registro (usuario anónimo) si aún no había sesión en este móvil. Devuelve tu usuario. */
  session(): Promise<ID>
  load(): Promise<Data>
  send(r: Request): Promise<void>
  createGroup(name: string, myName: string): Promise<ID>
  createInvite(groupId: ID): Promise<string>
  revokeInvites(groupId: ID): Promise<void>
  inviteInfo(token: string): Promise<{ groupName: string; valid: boolean; alreadyMember: boolean } | null>
  joinGroup(token: string, myName: string): Promise<ID>
  leaveGroup(groupId: ID): Promise<void>
  removeMember(groupId: ID, userId: ID): Promise<void>
  setAdmin(groupId: ID, userId: ID, admin: boolean): Promise<void>
  deleteGroup(groupId: ID): Promise<void>
  /** «Borrar mis datos»: sale de todos los grupos, borra el usuario en el servidor y cierra la sesión aquí. */
  deleteMyData(): Promise<void>
  /**
   * Avisa cuando otro móvil cambia algo en estos grupos (cada grupo tiene su canal privado: solo lo
   * escuchan sus miembros). Devuelve la función para dejar de escuchar.
   */
  listen(groupIds: ID[], onChange: () => void): () => void
  /** Avisos en el móvil (ver supabase/functions/avisos). */
  avisos?: Avisos
}

/** Un móvil con los avisos activados: su dirección y sus claves (las da el navegador). */
export interface PushDevice { endpoint: string; p256dh: string; auth: string }
/** Horas de silencio, «HH:MM» (pueden cruzar la medianoche). */
export interface Quiet { from: string; to: string }
/** Qué avisos quieres en un grupo. Si no has elegido: cuando toca, sí; cuando otro da una toma, no. */
export interface GroupNotify { due: boolean; given: boolean }
export const DEFAULT_GROUP_NOTIFY: GroupNotify = { due: true, given: false }

export interface Avisos {
  save(device: PushDevice, lang: 'es' | 'en'): Promise<void>
  remove(endpoint: string): Promise<void>
  quiet(): Promise<Quiet | null>
  setQuiet(quiet: Quiet | null, tz: string): Promise<void>
  /** La zona horaria del móvil: con ella salen bien las horas de los avisos (sin tocar las horas de silencio). */
  setTz(tz: string): Promise<void>
  group(groupId: ID): Promise<GroupNotify>
  setGroup(groupId: ID, value: GroupNotify): Promise<void>
}

export function createCloud(sb: SupabaseClient): Cloud {
  const session = async () => {
    const { data } = await sb.auth.getSession()
    if (data.session) return data.session.user.id
    const res = await sb.auth.signInAnonymously()
    if (res.error || !res.data.user) throw res.error ?? new Error('Sin sesión')
    return res.data.user.id
  }

  /** Las tomas de los últimos 12 meses, de 1000 en 1000 (el límite de cada petición). */
  async function allDoses(): Promise<Rows['doses']> {
    const since = new Date(Date.now() - HISTORY_DAYS * DAY).toISOString()
    const out: Rows['doses'] = []
    for (let from = 0; ; from += 1000) {
      const page = await ok<Rows['doses']>(sb.from('doses').select('id,group_id,medicine_id,at,given_by,by_name,early,logged_at').gte('at', since).order('at').order('id').range(from, from + 999))
      out.push(...page)
      if (page.length < 1000) return out
    }
  }

  const rpc = <T = void>(fn: string, args: Record<string, unknown>) => ok<T>(sb.rpc(fn, args))

  return {
    session,
    async load() {
      const me = await session()
      const [profiles, groups, members, patients, medicines, doses] = await Promise.all([
        ok<Rows['profiles']>(sb.from('profiles').select('id,name')),
        ok<Rows['groups']>(sb.from('groups').select('id,name').order('created_at')),
        ok<Rows['members']>(sb.from('members').select('group_id,user_id,admin,joined_at')),
        ok<Rows['patients']>(sb.from('patients').select('id,group_id,name,type,tint').order('created_at')),
        ok<Rows['medicines']>(sb.from('medicines').select('id,group_id,patient_id,name,amount,kind,every_hours,max_per_day,starts_at,days,alternate_with,next_at,next_set_at,next_set_by,stopped_at').order('created_at')),
        allDoses(),
      ])
      return fromRows({ me, profiles, groups, members, patients, medicines, doses })
    },
    async send(r) {
      if (r.kind === 'insert') {
        // upsert sin cambios si ya existe: reenviar una toma guardada sin conexión no la duplica.
        await ok(sb.from(r.table).upsert(r.values, { onConflict: 'id', ignoreDuplicates: true }))
      } else if (r.kind === 'update') await ok(sb.from(r.table).update(r.values).eq('id', r.id))
      else if (r.kind === 'delete') await ok(sb.from(r.table).delete().eq('id', r.id))
      else await rpc(r.fn, r.args)
    },
    createGroup: (name, myName) => rpc<ID>('create_group', { p_name: name, p_my_name: myName }),
    createInvite: (groupId) => rpc<string>('create_invite', { p_group: groupId }),
    revokeInvites: (groupId) => rpc('revoke_invites', { p_group: groupId }),
    async inviteInfo(token) {
      const rows = await rpc<{ group_name: string; valid: boolean; already_member: boolean }[]>('invite_info', { p_token: token })
      const r = rows[0]
      return r ? { groupName: r.group_name, valid: r.valid, alreadyMember: r.already_member } : null
    },
    joinGroup: (token, myName) => rpc<ID>('join_group', { p_token: token, p_my_name: myName }),
    leaveGroup: (groupId) => rpc('leave_group', { p_group: groupId }),
    removeMember: (groupId, userId) => rpc('remove_member', { p_group: groupId, p_user: userId }),
    setAdmin: (groupId, userId, admin) => rpc('set_admin', { p_group: groupId, p_user: userId, p_admin: admin }),
    deleteGroup: (groupId) => rpc('delete_group', { p_group: groupId }),
    async deleteMyData() {
      await rpc('delete_my_data', {})
      await sb.auth.signOut({ scope: 'local' })
    },
    listen(groupIds, onChange) {
      let stopped = false
      const channels: ReturnType<SupabaseClient['channel']>[] = []
      // El canal es privado: primero se le pasa la sesión al tiempo real para que compruebe que eres del grupo.
      void sb.realtime.setAuth().then(() => {
        if (stopped) return
        for (const id of groupIds) {
          channels.push(sb.channel(`grupo:${id}`, { config: { private: true } }).on('broadcast', { event: 'cambio' }, onChange).subscribe())
        }
      }, () => {})
      return () => { stopped = true; for (const c of channels) void sb.removeChannel(c) }
    },
    avisos: {
      save: (d, lang) => rpc('save_push', { p_endpoint: d.endpoint, p_p256dh: d.p256dh, p_auth: d.auth, p_lang: lang }),
      remove: (endpoint) => rpc('delete_push', { p_endpoint: endpoint }),
      async quiet() {
        const rows = await ok<{ quiet_from: string | null; quiet_to: string | null }[]>(sb.from('notify_settings').select('quiet_from,quiet_to'))
        const r = rows[0]
        return r?.quiet_from && r.quiet_to ? { from: r.quiet_from.slice(0, 5), to: r.quiet_to.slice(0, 5) } : null
      },
      async setQuiet(quiet, tz) {
        const me = await session()
        await ok(sb.from('notify_settings').upsert({ user_id: me, quiet_from: quiet?.from ?? null, quiet_to: quiet?.to ?? null, tz }))
      },
      async setTz(tz) {
        const me = await session()
        await ok(sb.from('notify_settings').upsert({ user_id: me, tz }))
      },
      async group(groupId) {
        const rows = await ok<GroupNotify[]>(sb.from('notify_prefs').select('due,given').eq('group_id', groupId))
        return rows[0] ?? DEFAULT_GROUP_NOTIFY
      },
      async setGroup(groupId, value) {
        const me = await session()
        await ok(sb.from('notify_prefs').upsert({ user_id: me, group_id: groupId, due: value.due, given: value.given }))
      },
    },
  }
}
