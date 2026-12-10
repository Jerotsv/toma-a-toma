// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AppContext, type AppApi } from '../app-context'
import { dicts } from '../i18n'
import { sampleData } from '../data/sample'
import type { Cloud } from '../data/cloud'
import type { Data } from '../domain/types'
import { GroupSheet } from './GroupSheet'

function open(data: Data, groupId: string) {
  const api: AppApi = {
    t: dicts.es, data, now: new Date(), dispatch: () => {}, give: () => {}, openMedicine: () => {},
    cloud: {} as Cloud, reload: async () => {}, notify: () => {},
  }
  return render(<AppContext.Provider value={api}><GroupSheet groupId={groupId} onClose={() => {}} onLeft={() => {}} /></AppContext.Provider>)
}

describe('si alguien pierde el móvil', () => {
  it('si eres el único admin de un grupo con más gente, sugiere nombrar a otro', () => {
    open(sampleData(new Date()), 'papas') // tú eres admin y Marta no
    expect(screen.getByText(dicts.es.secondAdmin)).toBeInTheDocument()
  })

  it('con dos admins no hace falta', () => {
    open(sampleData(new Date()), 'casa') // tú y Mamá
    expect(screen.queryByText(dicts.es.secondAdmin)).not.toBeInTheDocument()
  })

  it('estando solo en el grupo, o sin ser admin, tampoco', () => {
    const data = sampleData(new Date())
    open({ ...data, members: data.members.filter((m) => !(m.groupId === 'papas' && m.name === 'Marta')) }, 'papas')
    expect(screen.queryByText(dicts.es.secondAdmin)).not.toBeInTheDocument()
    open({ ...data, members: data.members.map((m) => (m.groupId === 'papas' ? { ...m, admin: m.name === 'Marta' } : m)) }, 'papas')
    expect(screen.queryByText(dicts.es.secondAdmin)).not.toBeInTheDocument()
  })

  it('explica los pasos a cualquiera del grupo', async () => {
    const data = sampleData(new Date())
    open({ ...data, members: data.members.map((m) => ({ ...m, admin: m.name === 'Marta' })) }, 'papas') // no eres admin
    await userEvent.setup().click(screen.getByText(dicts.es.lostPhone))
    for (const step of dicts.es.lostPhoneSteps) expect(screen.getByText(step)).toBeVisible()
  })
})
