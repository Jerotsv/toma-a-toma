import { createContext, useContext } from 'react'
import type { Data, ID } from './domain/types'
import type { Action } from './data/store'
import type { Dict } from './i18n'
import type { Cloud } from './data/cloud'

export interface AppApi {
  t: Dict
  data: Data
  now: Date
  dispatch: (a: Action) => void
  /** Dar una toma (con los avisos de «antes de tiempo» y «ya la dio otra persona»). */
  give: (medicineId: ID, at?: Date) => void
  openMedicine: (medicineId: ID) => void
  /** Solo en los grupos reales (en la demo, null). */
  cloud: Cloud | null
  /** Vuelve a cargar del servidor (tras crear, unirse, salir…). */
  reload: () => Promise<void>
  notify: (text: string) => void
}

export const AppContext = createContext<AppApi | null>(null)

export function useApp(): AppApi {
  const v = useContext(AppContext)
  if (!v) throw new Error('useApp fuera de <AppContext.Provider>')
  return v
}
