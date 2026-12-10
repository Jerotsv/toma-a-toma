// Todos los cambios de los datos pasan por aquí, como «acciones» (dar una toma, deshacerla, añadir una
// medicina…). Es una función pura: los mismos datos y la misma acción dan siempre el mismo resultado.
// Así se puede probar sin pantalla, y en el paso 2 las mismas acciones se enviarán a la base de datos.
import type { Data, Dose, ID, Medicine, Patient } from '../domain/types'
import { DAY } from '../domain/schedule'

/** El historial se guarda 12 meses; lo anterior se borra solo (son datos de salud). */
export const HISTORY_DAYS = 365

export type Action =
  | { type: 'give'; dose: Dose }
  | { type: 'undo'; doseId: ID }
  | { type: 'addPatient'; patient: Patient }
  | { type: 'addMedicine'; medicine: Medicine }
  | { type: 'stopMedicine'; medicineId: ID; at: string }
  | { type: 'extend'; medicineId: ID; days: number }
  | { type: 'moveNext'; medicineId: ID; at: string; setAt: string }
  | { type: 'setMe'; name: string }
  | { type: 'replace'; data: Data }

export const groupOfMedicine = (data: Data, medicineId: ID): ID | undefined => {
  const med = data.medicines.find((m) => m.id === medicineId)
  return data.patients.find((p) => p.id === med?.patientId)?.groupId
}

/** ¿Este miembro eres tú? En los grupos reales se mira el usuario; en la demo, el nombre. */
export const isMe = (data: Data, m: { userId?: ID; name: string }): boolean => (m.userId && data.meId ? m.userId === data.meId : m.name === data.me)

export const isAdmin = (data: Data, groupId: ID | undefined): boolean =>
  !!groupId && data.members.some((m) => m.groupId === groupId && isMe(data, m) && m.admin)

export function reduce(data: Data, action: Action): Data {
  switch (action.type) {
    case 'give':
      if (!data.medicines.some((m) => m.id === action.dose.medicineId)) return data
      return { ...data, doses: [...data.doses, action.dose] }
    case 'undo':
      return { ...data, doses: data.doses.filter((d) => d.id !== action.doseId) }
    case 'addPatient':
      return { ...data, patients: [...data.patients, action.patient] }
    case 'addMedicine':
      if (!data.patients.some((p) => p.id === action.medicine.patientId)) return data
      {
        // Si se alterna con otra, el enlace va en las dos direcciones.
        const { id, alternateWith } = action.medicine
        const medicines = alternateWith ? data.medicines.map((m) => (m.id === alternateWith ? { ...m, alternateWith: id } : m)) : data.medicines
        return { ...data, medicines: [...medicines, action.medicine] }
      }
    case 'stopMedicine':
      return { ...data, medicines: data.medicines.map((m) => (m.id === action.medicineId ? { ...m, stoppedAt: action.at } : m)) }
    case 'extend':
      // Ampliar un tratamiento con fin: más días (y, si estaba parado, vuelve a contar).
      if (!(action.days > 0)) return data
      return {
        ...data,
        medicines: data.medicines.map((m) =>
          m.id === action.medicineId && m.days != null ? { ...m, days: m.days + action.days, stoppedAt: undefined } : m,
        ),
      }
    case 'moveNext':
      // Solo los administradores del grupo pueden cambiar la hora de la próxima toma.
      if (!isAdmin(data, groupOfMedicine(data, action.medicineId))) return data
      return {
        ...data,
        medicines: data.medicines.map((m) =>
          m.id === action.medicineId ? { ...m, nextOverride: { at: action.at, setAt: action.setAt, by: data.me } } : m,
        ),
      }
    case 'setMe': {
      const name = action.name.trim()
      if (!name) return data
      // Tu nombre cambia también en tus grupos y en las tomas que ya diste.
      const old = data.me
      return {
        ...data,
        me: name,
        members: data.members.map((m) => (isMe(data, m) ? { ...m, name } : m)),
        doses: data.doses.map((d) => ((d.byId && data.meId ? d.byId === data.meId : d.by === old) ? { ...d, by: name } : d)),
      }
    }
    case 'replace':
      return action.data
  }
}

/** Borra las tomas de hace más de 12 meses. */
export function prune(data: Data, now: Date): Data {
  const limit = now.getTime() - HISTORY_DAYS * DAY
  const doses = data.doses.filter((d) => new Date(d.at).getTime() >= limit)
  return doses.length === data.doses.length ? data : { ...data, doses }
}

/** Comprueba que lo guardado en el móvil tiene la forma esperada (si no, se empieza de cero). */
export function isData(v: unknown): v is Data {
  if (!v || typeof v !== 'object') return false
  const d = v as Record<string, unknown>
  return typeof d.me === 'string' && ['groups', 'members', 'patients', 'medicines', 'doses'].every((k) => Array.isArray(d[k]))
}

export const newId = (): ID =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : Math.random().toString(36).slice(2)
