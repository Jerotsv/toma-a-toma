import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const workflow = readFileSync('.github/workflows/publicar.yml', 'utf8')
const job = workflow.slice(workflow.indexOf('funcion-avisos:'), workflow.indexOf('\n  deploy:'))
const config = readFileSync('supabase/config.jsonc', 'utf8')
const programar = readFileSync('supabase/produccion/programar-avisos.sql', 'utf8')

describe('publicación de la función de avisos', () => {
  it('se publica solo después de pasar todas las pruebas', () => {
    expect(job).toMatch(/needs: \[build, base-de-datos\]/)
  })

  it('usa las claves secretas desde los secretos de GitHub, nunca escritas en el código', () => {
    expect(job).toContain('secrets.SUPABASE_ACCESS_TOKEN')
    expect(job).toContain('secrets.VAPID_PRIVATE_KEY')
    expect(workflow + programar).not.toMatch(/sb_secret_|service_role|eyJhbGci/)
  })

  it('la función no pide sesión de usuario: la protege la clave del Vault que solo conoce el reloj', () => {
    expect(job).toContain('--no-verify-jwt')
    expect(job).toMatch(/secrets set --yes/) // en GitHub no hay nadie para confirmar
    expect(job).toMatch(/deploy avisos --yes/)
    expect(config).toMatch(/"avisos": \{ "verify_jwt": false \}/)
    expect(programar).toMatch(/vault\.create_secret\(/)
    expect(programar).toMatch(/'x-avisos', \(select decrypted_secret from vault\.decrypted_secrets where name = 'avisos_clave'\)/)
    expect(programar).toMatch(/cron\.schedule\('avisos', '\* \* \* \* \*'/)
  })

  it('la app publicada recibe la clave pública de los avisos', () => {
    expect(workflow).toContain('VITE_VAPID_PUBLIC_KEY: ${{ vars.VITE_VAPID_PUBLIC_KEY }}')
  })
})
