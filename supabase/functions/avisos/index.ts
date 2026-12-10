// Función «avisos» (Supabase Edge Functions, Deno). pg_cron la llama cada minuto con la clave del Vault;
// mira qué tomas tocan y manda los avisos (ver src/server/avisos.ts y src/domain/reminders.ts).
// Claves: VAPID_PUBLIC_KEY y VAPID_PRIVATE_KEY (secretos de la función, los pone GitHub Actions al publicar).
import postgres from 'postgres'
import { runAvisos } from '../../../src/server/avisos.ts'
import { makeSender } from '../../../src/server/push.ts'
import { makeDb } from './db.ts'

const sql = postgres(Deno.env.get('SUPABASE_DB_URL')!, { prepare: false, max: 2 })
const APP_URL = Deno.env.get('APP_URL') ?? 'https://jerotsv.github.io/toma-a-toma/'

Deno.serve(async (req) => {
  // Solo el reloj de la base de datos sabe la clave: así nadie de fuera puede dispararla.
  const [{ ok }] = await sql<{ ok: boolean }[]>`select public.avisos_clave_ok(${req.headers.get('x-avisos') ?? ''}) as ok`
  if (!ok) return new Response('No autorizado', { status: 401 })

  const publicKey = Deno.env.get('VAPID_PUBLIC_KEY')
  const privateKey = Deno.env.get('VAPID_PRIVATE_KEY')
  if (!publicKey || !privateKey) return new Response('Faltan las claves VAPID', { status: 500 })

  const send = makeSender({ publicKey, privateKey, subject: 'https://github.com/Jerotsv/toma-a-toma' })
  const result = await runAvisos(makeDb(sql), send, new Date(), APP_URL)
  return Response.json(result)
})
