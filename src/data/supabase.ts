// Conexión con Supabase. La dirección y la clave pública vienen de la configuración al compilar
// (VITE_SUPABASE_URL y VITE_SUPABASE_KEY). Son públicas por diseño: lo que protege los datos son las
// reglas de la base de datos. Sin ellas, la app funciona solo con la familia de ejemplo.
import { createClient } from '@supabase/supabase-js'
import { createCloud, type Cloud } from './cloud'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_KEY as string | undefined

export const cloud: Cloud | null = url && key
  ? createCloud(createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true, storageKey: 'toma.auth' } }))
  : null
