import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// Supabase (plan gratis) pausa el proyecto tras 7 días sin uso: una tarea diaria lo evita.
const workflow = readFileSync('.github/workflows/despertar.yml', 'utf8')
const migrations = ['20261212100000_despertar.sql'].map((f) => readFileSync(`supabase/migrations/${f}`, 'utf8')).join('\n')

describe('despertador de Supabase', () => {
  it('se ejecuta cada día y también a mano', () => {
    expect(workflow).toMatch(/cron: '0 6 \* \* \*'/)
    expect(workflow).toMatch(/workflow_dispatch:/)
  })

  it('usa la dirección y la clave pública del repositorio, nunca la clave secreta', () => {
    expect(workflow).toContain('vars.VITE_SUPABASE_URL')
    expect(workflow).toContain('vars.VITE_SUPABASE_KEY')
    expect(workflow).not.toMatch(/secrets\.|service_role|sb_secret_/i)
    expect(workflow).toMatch(/permissions: \{\}/)
  })

  it('llama a una función que no lee datos y falla si no responde «ok»', () => {
    expect(workflow).toContain('/rest/v1/rpc/ping')
    expect(workflow).toMatch(/!= '"ok"'/)
    expect(migrations).toMatch(/function public\.ping\(\) returns text/)
    expect(migrations).not.toMatch(/from public\./)
  })
})
