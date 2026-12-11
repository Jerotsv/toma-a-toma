// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AppContext, type AppApi } from '../app-context'
import { dicts } from '../i18n'
import { sampleData } from '../data/sample'
import type { Cloud } from '../data/cloud'
import { Settings } from './Settings'
import { PrivacyDetails } from './Privacy'

function openSettings(cloud: Partial<Cloud> | null, notify = vi.fn(), afterDelete = vi.fn()) {
  const api: AppApi = {
    t: dicts.es, data: sampleData(new Date()), now: new Date(), dispatch: () => {}, give: () => {}, openMedicine: () => {},
    cloud: cloud as Cloud | null, reload: async () => {}, notify,
  }
  render(
    <AppContext.Provider value={api}>
      <Settings onClose={() => {}} lang="es" setLang={() => {}} theme="auto" setTheme={() => {}} afterDelete={afterDelete} />
    </AppContext.Provider>,
  )
  return { notify, afterDelete }
}

describe('política de privacidad', () => {
  it.each(['es', 'en'] as const)('dice quién es el responsable, que son datos de salud, cuánto se guardan y dónde reclamar (%s)', (lang) => {
    const text = dicts[lang].privacySections.map(([h, p]) => `${h} ${p}`).join(' ')
    expect(text).toContain('jeronimotsv@gmail.com')
    expect(text).toMatch(/9\.2\.a/)
    expect(text).toMatch(/12 (meses|months)/)
    expect(text).toMatch(/Supabase/)
    expect(text).toContain('aepd.es')
    expect(text).toMatch(/14/)
  })

  it('se lee entera con un toque', async () => {
    render(<PrivacyDetails t={dicts.es} />)
    await userEvent.setup().click(screen.getByText('Leer la política de privacidad'))
    expect(screen.getByText(/Datos de salud\./)).toBeVisible()
  })

  it('ya no promete que todo sean apodos: los recomienda', () => {
    expect(dicts.es.privacy).not.toMatch(/usan apodos/)
    expect(dicts.en.privacy).not.toMatch(/they use nicknames/)
  })
})

describe('borrar mis datos', () => {
  it('pide confirmación, borra en el servidor y empieza de cero en este móvil', async () => {
    const user = userEvent.setup()
    const deleteMyData = vi.fn(async () => {})
    const { notify, afterDelete } = openSettings({ deleteMyData })
    await user.click(screen.getByRole('button', { name: 'Borrar mis datos' }))
    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent('No se puede deshacer')
    expect(deleteMyData).not.toHaveBeenCalled()
    await user.click(within(alert).getByRole('button', { name: 'Borrar mis datos' }))
    expect(deleteMyData).toHaveBeenCalledOnce()
    expect(notify).toHaveBeenCalledWith(dicts.es.deleteMyDataDone)
    expect(afterDelete).toHaveBeenCalled()
  })

  it('si falla, lo dice y no borra nada de este móvil', async () => {
    const user = userEvent.setup()
    const { notify, afterDelete } = openSettings({ deleteMyData: async () => { throw new Error('sin conexión') } })
    await user.click(screen.getByRole('button', { name: 'Borrar mis datos' }))
    await user.click(within(screen.getByRole('alert')).getByRole('button', { name: 'Borrar mis datos' }))
    expect(notify).toHaveBeenCalledWith(dicts.es.error)
    expect(afterDelete).not.toHaveBeenCalled()
  })

  it('con la familia de ejemplo no aparece: no hay nada en el servidor', () => {
    openSettings(null)
    expect(screen.queryByRole('button', { name: 'Borrar mis datos' })).not.toBeInTheDocument()
  })
})
