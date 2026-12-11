// El modelo de datos de la app. Es el mismo para la demo (guardada en el móvil) y para los grupos reales
// (en la base de datos): solo cambia dónde se guarda.

export type ID = string

/** Pauta fija («cada 8 h») o si hace falta («como mínimo cada 6 h»). */
export type Kind = 'fixed' | 'asNeeded'

/** Persona o mascota. Solo cambia el icono y algunos textos. */
export type PatientType = 'person' | 'pet'

/** Color de cada ficha (ver index.css). */
export const TINTS = ['rose', 'butter', 'aqua', 'peach', 'lilac', 'mint'] as const
export type Tint = (typeof TINTS)[number]

export interface Group {
  id: ID
  name: string
}

export interface Member {
  groupId: ID
  /** En los grupos reales: el usuario de la app. En la demo no hay usuarios y basta el nombre. */
  userId?: ID
  name: string
  admin: boolean
  joinedAt?: string
}

/** Quien toma la medicina: no es un usuario de la app (un niño o el perro no tienen móvil). */
export interface Patient {
  id: ID
  groupId: ID
  name: string
  type: PatientType
  tint: Tint
}

/** Alguien del grupo ha cambiado la hora de la próxima toma. Vale hasta que se da una toma después. */
export interface NextOverride {
  at: string
  setAt: string
  by: string
}

export interface Medicine {
  id: ID
  patientId: ID
  name: string
  /** Texto libre: «5 ml», «1 comprimido». La app no calcula dosis. */
  amount: string
  kind: Kind
  /** Fija: cada cuántas horas. Si hace falta: mínimo de horas entre tomas. */
  everyHours: number
  /** Solo «si hace falta»: máximo de tomas en 24 h (opcional). */
  maxPerDay?: number
  startsAt: string
  /** Días de tratamiento; null = sin fin (de por vida). */
  days: number | null
  /** Otra medicina con la que se alterna (p. ej. paracetamol e ibuprofeno). */
  alternateWith?: ID
  nextOverride?: NextOverride
  stoppedAt?: string
}

export interface Dose {
  id: ID
  medicineId: ID
  at: string
  by: string
  byId?: ID
  /** Se dio antes de la hora (después de confirmar el aviso). */
  early?: boolean
  /** Se apuntó más tarde de cuando se dio. */
  loggedAt?: string
}

export interface Data {
  /** Cómo te llamas en la app (sale en tus tomas). */
  me: string
  /** En los grupos reales: tu usuario. */
  meId?: ID
  groups: Group[]
  members: Member[]
  patients: Patient[]
  medicines: Medicine[]
  doses: Dose[]
}
