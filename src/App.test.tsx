// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from './App'
import { sampleData } from './data/sample'
import { timeToDate } from './components/MedicineSheet'
import { inviteUrl } from './components/GroupSheet'
import { tokenFromHash } from './components/Onboarding'
import type { Cloud } from './data/cloud'
import type { Data } from './domain/types'
import { updateReady } from './update'

function start(seed?: (d: ReturnType<typeof sampleData>) => void) {
  localStorage.setItem('toma.lang', '"es"')
  if (seed) {
    const d = sampleData(new Date())
    seed(d)
    localStorage.setItem('toma.data', JSON.stringify(d))
  }
  const user = userEvent.setup()
  render(<App cloud={null} />)
  return user
}

const openTab = (user: ReturnType<typeof userEvent.setup>, name: string) =>
  user.click(within(screen.getByRole('navigation', { name: 'Grupos' })).getByRole('button', { name }))

describe('primera vez', () => {
  it('explica la app, avisa de que no recomienda dosis y abre la familia de ejemplo', async () => {
    const user = start()
    expect(screen.getByText(/no recomienda dosis/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Probar con una familia de ejemplo' }))
    expect(screen.getByRole('heading', { name: 'Si hace falta, ya se puede' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Dar ahora Dalsy a Lucía' })).toBeInTheDocument()
    expect(JSON.parse(localStorage.getItem('toma.data')!).me).toBe('Papá')
  })
})

describe('dar una toma', () => {
  it('se apunta, se puede deshacer y la siguiente pasa a la alterna', async () => {
    const user = start((d) => d)
    await user.click(screen.getByRole('button', { name: 'Dar ahora Dalsy a Lucía' }))
    expect(screen.getByText('Dalsy dada a Lucía')).toBeInTheDocument()
    const saved = () => JSON.parse(localStorage.getItem('toma.data')!).doses as { medicineId: string; by: string }[]
    const before = saved().length
    expect(saved().at(-1)).toMatchObject({ medicineId: 'dalsy', by: 'Papá' })

    await openTab(user, 'Casa')
    const lucia = screen.getByRole('region', { name: 'Lucía' })
    expect(within(lucia).getByRole('button', { name: 'Apiretal de Lucía' })).toHaveTextContent('le toca')

    await user.click(screen.getByRole('button', { name: 'Deshacer' }))
    expect(screen.getByText('Toma deshecha')).toBeInTheDocument()
    expect(saved()).toHaveLength(before - 1)
  })

  it('avisa si es antes de tiempo y lo marca en el historial', async () => {
    // La di yo hace una hora: la siguiente es dentro de 7 h, a cualquier hora del día que se pase la prueba.
    const user = start((d) => {
      const hourAgo = Date.now() - 3_600_000
      d.doses = d.doses.filter((x) => x.medicineId !== 'amoxicilina' || Date.parse(x.at) < hourAgo)
      d.doses.push({ id: 'hace-1h', medicineId: 'amoxicilina', at: new Date(hourAgo).toISOString(), by: 'Papá' })
    })
    await openTab(user, 'Casa')
    await user.click(screen.getByRole('button', { name: 'Amoxicilina de Lucía' }))
    await user.click(within(screen.getByRole('dialog', { name: 'Amoxicilina' })).getByRole('button', { name: 'Dar ahora' }))
    const alert = screen.getByRole('alertdialog', { name: 'Es antes de tiempo' })
    await user.click(within(alert).getByRole('button', { name: 'Darla igualmente' }))
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Historial' }))
    const history = screen.getByRole('dialog', { name: 'Historial de Casa' })
    expect(within(history).getAllByText('antes de tiempo')).toHaveLength(1)
  })

  it('avisa si otra persona la acaba de dar', async () => {
    const user = start((d) => {
      d.doses.push({ id: 'reciente', medicineId: 'dalsy', at: new Date(Date.now() - 2 * 60_000).toISOString(), by: 'Mamá' })
    })
    await openTab(user, 'Casa')
    await user.click(screen.getByRole('button', { name: 'Dalsy de Lucía' }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Dar ahora' }))
    expect(screen.getByRole('alertdialog', { name: 'Mamá la dio hace 2 min' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(JSON.parse(localStorage.getItem('toma.data')!).doses.filter((x: { by: string; medicineId: string }) => x.by === 'Papá' && x.medicineId === 'dalsy')).toHaveLength(0)
  })

  it('se puede apuntar una toma que se dio antes', async () => {
    const user = start((d) => d)
    await openTab(user, 'Papás')
    await user.click(screen.getByRole('button', { name: 'Sintrom de Abuelo Antonio' }))
    await user.click(screen.getByRole('button', { name: 'Apuntar una toma anterior' }))
    await user.click(screen.getByRole('button', { name: 'Apuntar toma' }))
    const last = JSON.parse(localStorage.getItem('toma.data')!).doses.at(-1)
    expect(last).toMatchObject({ medicineId: 'sintrom', by: 'Papá' })
    expect(last.loggedAt).toBeDefined()
  })
})

describe('alternar dos medicinas', () => {
  it('si la otra se ha dejado de dar, «Ahora» sigue ofreciendo esta', () => {
    // Apiretal nunca se dio y se paró: ya no hay con quién alternar, y Dalsy (dada hace 6 h 30) se puede dar.
    start((d) => {
      d.doses = d.doses.filter((x) => x.medicineId !== 'apiretal')
      d.medicines.find((m) => m.id === 'apiretal')!.stoppedAt = new Date(Date.now() - 3_600_000).toISOString()
    })
    expect(screen.getByRole('button', { name: 'Dar ahora Dalsy a Lucía' })).toBeInTheDocument()
  })

  it('al añadir una medicina, solo se ofrece alternar con otra en marcha de la misma persona', async () => {
    const dayAgo = new Date(Date.now() - 86_400_000).toISOString()
    const user = start((d) => {
      d.medicines.push(
        { id: 'parada', patientId: 'toby', name: 'Parada', amount: '1', kind: 'asNeeded', everyHours: 8, startsAt: dayAgo, days: null, stoppedAt: new Date(Date.now() - 3_600_000).toISOString() },
        { id: 'gotas', patientId: 'toby', name: 'Gotas', amount: '1', kind: 'asNeeded', everyHours: 8, startsAt: dayAgo, days: null },
      )
    })
    await openTab(user, 'Casa')
    await user.click(screen.getByRole('button', { name: '+ Añadir medicina' }))
    const form = screen.getByRole('dialog', { name: 'Añadir medicina' })
    await user.selectOptions(within(form).getByLabelText('¿Para quién?'), 'Toby')
    await user.click(within(form).getByLabelText('Si hace falta'))
    const alternate = within(form).getByLabelText('Alternar con (opcional)')
    expect(within(alternate).queryByRole('option', { name: 'Parada' })).not.toBeInTheDocument()
    await user.selectOptions(alternate, 'Gotas')
    // Se cambia de persona después de elegir: lo elegido era de Toby y ya no vale.
    await user.selectOptions(within(form).getByLabelText('¿Para quién?'), 'Lucía')
    await user.type(within(form).getByLabelText('Medicina'), 'Nueva')
    await user.type(within(form).getByLabelText('Cantidad'), '1')
    await user.click(within(form).getByRole('button', { name: 'Añadir medicina' }))
    const saved = JSON.parse(localStorage.getItem('toma.data')!).medicines as { name: string; alternateWith?: string }[]
    expect(saved.find((m) => m.name === 'Nueva')?.alternateWith).toBeUndefined()
    expect(saved.find((m) => m.name === 'Gotas')?.alternateWith).toBeUndefined()
  })
})

describe('pautas de varios días', () => {
  it('si la próxima es dentro de más de un día, no dice «mañana»', async () => {
    // Cada 72 h, dada hace 1 h: la próxima es dentro de 71 h, a cualquier hora que se pase la prueba.
    const hourAgo = new Date(Date.now() - 3_600_000).toISOString()
    const user = start((d) => {
      d.medicines.push({ id: 'vitamina', patientId: 'antonio', name: 'Vitamina D', amount: '1', kind: 'fixed', everyHours: 72, startsAt: hourAgo, days: null })
      d.doses.push({ id: 'vit-1', medicineId: 'vitamina', at: hourAgo, by: 'Papá' })
    })
    await openTab(user, 'Papás')
    const row = screen.getByRole('button', { name: 'Vitamina D de Abuelo Antonio' })
    expect(row).not.toHaveTextContent('mañana')
    expect(row).toHaveTextContent(new Date(Date.now() + 71 * 3_600_000).toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric' }))
  })
})

describe('cambiar la hora de la próxima', () => {
  it('vale aunque el reloj de quien dio la última vaya un poco por delante', async () => {
    const user = start((d) => {
      d.doses.push({ id: 'adelantada', medicineId: 'sintrom', at: new Date(Date.now() + 60_000).toISOString(), by: 'Marta' })
    })
    await openTab(user, 'Papás')
    await user.click(screen.getByRole('button', { name: 'Sintrom de Abuelo Antonio' }))
    await user.click(screen.getByRole('button', { name: 'Cambiar la hora de la próxima' }))
    await user.click(screen.getByRole('button', { name: 'Cambiar hora' }))
    expect(screen.getByText('Hora cambiada por Papá')).toBeInTheDocument()
  })

  it('un administrador puede cambiarla, y tiene que confirmarlo', async () => {
    const user = start((d) => d)
    await openTab(user, 'Papás')
    await user.click(screen.getByRole('button', { name: 'Sintrom de Abuelo Antonio' }))
    await user.click(screen.getByRole('button', { name: 'Cambiar la hora de la próxima' }))
    expect(screen.getByText(/¿Seguro que quieres cambiar la hora/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Cambiar hora' }))
    const sintrom = JSON.parse(localStorage.getItem('toma.data')!).medicines.find((m: { id: string }) => m.id === 'sintrom')
    expect(sintrom.nextOverride.by).toBe('Papá')
  })

  it('cualquier miembro del grupo también puede, y queda a su nombre', async () => {
    const user = start((d) => { d.me = 'Marta'; d.members = d.members.filter((m) => m.name !== 'Papá') })
    await openTab(user, 'Papás')
    await user.click(screen.getByRole('button', { name: 'Sintrom de Abuelo Antonio' }))
    await user.click(screen.getByRole('button', { name: 'Cambiar la hora de la próxima' }))
    await user.click(screen.getByRole('button', { name: 'Cambiar hora' }))
    const sintrom = JSON.parse(localStorage.getItem('toma.data')!).medicines.find((m: { id: string }) => m.id === 'sintrom')
    expect(sintrom.nextOverride.by).toBe('Marta')
  })
})

describe('añadir medicina', () => {
  it('pide los datos que faltan', async () => {
    const user = start((d) => d)
    await openTab(user, 'Casa')
    await user.click(screen.getByRole('button', { name: '+ Añadir medicina' }))
    const form = screen.getByRole('dialog', { name: 'Añadir medicina' })
    await user.click(within(form).getByRole('button', { name: 'Añadir medicina' }))
    expect(within(form).getAllByText('Falta rellenar este dato.')).toHaveLength(2)
    // El lector de pantalla sabe qué campo está mal y por qué.
    expect(within(form).getByLabelText('Medicina')).toBeInvalid()
    expect(within(form).getByLabelText('Medicina')).toHaveAccessibleDescription('Falta rellenar este dato.')
    expect(within(form).getByLabelText('Cantidad')).toHaveAccessibleDescription(/Como la indique el médico.*Falta rellenar este dato\./)
    expect(within(form).getByLabelText('Cada cuántas horas')).toBeValid()
  })

  it('no deja poner valores que no tienen sentido (los mismos límites que el servidor)', async () => {
    const user = start((d) => d)
    await openTab(user, 'Casa')
    await user.click(screen.getByRole('button', { name: '+ Añadir medicina' }))
    const form = screen.getByRole('dialog', { name: 'Añadir medicina' })
    await user.type(within(form).getByLabelText('Medicina'), 'X')
    await user.type(within(form).getByLabelText('Cantidad'), '1')
    await user.clear(within(form).getByLabelText('Cada cuántas horas'))
    await user.type(within(form).getByLabelText('Cada cuántas horas'), '200')
    await user.clear(within(form).getByLabelText('Número de días'))
    await user.type(within(form).getByLabelText('Número de días'), '0')
    await user.click(within(form).getByRole('button', { name: 'Añadir medicina' }))
    expect(within(form).getByText('Tiene que estar entre 0,5 y 168.')).toBeInTheDocument()
    expect(within(form).getByText('Tiene que estar entre 1 y 365.')).toBeInTheDocument()
    expect(screen.getByRole('dialog', { name: 'Añadir medicina' })).toBeInTheDocument()
  })

  it('añade una mascota con su medicina y aparece en el pastillero', async () => {
    const user = start((d) => d)
    await openTab(user, 'Casa')
    await user.click(screen.getByRole('button', { name: '+ Añadir medicina' }))
    const form = screen.getByRole('dialog', { name: 'Añadir medicina' })
    await user.selectOptions(within(form).getByLabelText('¿Para quién?'), 'Alguien nuevo')
    await user.type(within(form).getByLabelText('Nombre o apodo'), 'Misi')
    await user.click(within(form).getByLabelText('Mascota'))
    await user.type(within(form).getByLabelText('Medicina'), 'Meloxicam')
    await user.type(within(form).getByLabelText('Cantidad'), '0,5 ml')
    await user.click(within(form).getByRole('button', { name: 'Añadir medicina' }))

    const card = screen.getByRole('region', { name: 'Misi' })
    expect(within(card).getByRole('img', { name: 'Mascota' })).toBeInTheDocument()
    expect(within(card).getByRole('button', { name: 'Dar ahora Meloxicam a Misi' })).toBeInTheDocument()
  })
})

describe('ajustes', () => {
  it('cambia el idioma, el modo noche y tu nombre', async () => {
    const user = start((d) => d)
    await user.click(screen.getByRole('button', { name: 'Ajustes' }))
    await user.click(screen.getByLabelText('Noche'))
    expect(document.documentElement.dataset.theme).toBe('dark')
    const name = screen.getByLabelText('Tu nombre en los grupos')
    await user.clear(name)
    await user.type(name, 'Jero{Enter}')
    expect(JSON.parse(localStorage.getItem('toma.data')!).me).toBe('Jero')
    await user.click(screen.getByLabelText('English'))
    expect(screen.getByRole('dialog', { name: 'Settings' })).toBeInTheDocument()
    expect(document.documentElement.lang).toBe('en')
  })

  it('borrar la familia de ejemplo vuelve a la bienvenida', async () => {
    const user = start((d) => d)
    await user.click(screen.getByRole('button', { name: 'Ajustes' }))
    await user.click(screen.getByRole('button', { name: 'Borrar la familia de ejemplo' }))
    await user.click(screen.getAllByRole('button', { name: 'Borrar la familia de ejemplo' }).at(-1)!)
    expect(screen.getByRole('button', { name: 'Probar con una familia de ejemplo' })).toBeInTheDocument()
  })
})

describe('horas escritas a mano', () => {
  const now = new Date('2026-07-14T14:40:00')
  it('una toma anterior a una hora que aún no ha llegado es de ayer', () => {
    expect(timeToDate('13:00', now, true)?.getDate()).toBe(14)
    expect(timeToDate('23:00', now, true)?.getDate()).toBe(13)
  })
  it('la próxima a una hora que ya pasó es de mañana', () => {
    expect(timeToDate('20:00', now, false)?.getDate()).toBe(14)
    expect(timeToDate('08:00', now, false)?.getDate()).toBe(15)
    expect(timeToDate('nada', now, false)).toBeNull()
  })
})

describe('grupos reales', () => {
  // Un servidor de mentira con un grupo ya creado: lo justo para probar las pantallas.
  function fakeCloud(opts: { offline?: boolean; joinError?: string } = {}): Cloud & { joined: string[]; online: () => void } {
    let offline = !!opts.offline
    const data: Data = {
      me: 'Jero', meId: 'me', groups: [{ id: 'g', name: 'Papás' }],
      members: [{ groupId: 'g', userId: 'me', name: 'Jero', admin: true }, { groupId: 'g', userId: 'marta', name: 'Marta', admin: false }],
      patients: [], medicines: [], doses: [],
    }
    const joined: string[] = []
    return {
      joined,
      online: () => { offline = false },
      session: async () => 'me',
      load: async () => { if (offline) throw new TypeError('Failed to fetch'); return structuredClone(data) },
      send: async () => {},
      createGroup: async () => 'g',
      deleteMyData: async () => {},
      createInvite: async () => 'CODIGO123',
      revokeInvites: async () => {},
      inviteInfo: async (tok) => (tok === 'bueno' ? { groupName: 'Papás', valid: true, alreadyMember: false } : { groupName: 'Papás', valid: false, alreadyMember: false }),
      joinGroup: async (_tok, name) => { if (opts.joinError) throw { code: opts.joinError, message: '' }; joined.push(name); return 'g' },
      leaveGroup: async (g) => { data.groups = data.groups.filter((x) => x.id !== g); data.members = data.members.filter((m) => m.groupId !== g) },
      removeMember: async () => {}, setAdmin: async () => {}, deleteGroup: async () => {},
      listen: () => () => {},
    }
  }

  it('el enlace se lee de la dirección y se construye con el código', () => {
    expect(tokenFromHash('#/unirse/abc-_123')).toBe('abc-_123')
    expect(tokenFromHash('#/otra')).toBeNull()
    expect(inviteUrl('abc', 'https://x.github.io/toma-a-toma/')).toBe('https://x.github.io/toma-a-toma/#/unirse/abc')
  })

  it('crear un grupo pide su nombre y el tuyo', async () => {
    localStorage.setItem('toma.lang', '"es"')
    const user = userEvent.setup()
    render(<App cloud={fakeCloud()} />)
    await user.click(screen.getByRole('button', { name: 'Crear un grupo' }))
    const form = screen.getByRole('dialog', { name: 'Crear un grupo' })
    await user.type(within(form).getByLabelText('Nombre del grupo'), 'Papás')
    await user.type(within(form).getByLabelText('¿Cómo te llaman en la familia?'), 'Jero')
    // Datos de salud: sin aceptar que se guarden no se puede crear (RGPD art. 9).
    expect(within(form).getByRole('button', { name: 'Crear un grupo' })).toBeDisabled()
    await user.click(within(form).getByRole('checkbox', { name: /Acepto que Toma a toma guarde/ }))
    await user.click(within(form).getByRole('button', { name: 'Crear un grupo' }))
    expect(await screen.findByText(/Añade a quien toma medicinas/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Papás', current: 'page' })).toBeInTheDocument()
  })

  it('unirse con un enlace válido; uno caducado lo dice', async () => {
    localStorage.setItem('toma.lang', '"es"')
    const cloud = fakeCloud()
    window.history.replaceState(null, '', '/#/unirse/bueno')
    const user = userEvent.setup()
    const { unmount } = render(<App cloud={cloud} />)
    expect(await screen.findByRole('heading', { name: 'Te han invitado a «Papás»' })).toBeInTheDocument()
    await user.type(screen.getByLabelText('¿Cómo te llaman en la familia?'), 'Marta')
    expect(screen.getByRole('button', { name: 'Unirme al grupo' })).toBeDisabled()
    await user.click(screen.getByRole('checkbox', { name: /Acepto que Toma a toma guarde/ }))
    await user.click(screen.getByRole('button', { name: 'Unirme al grupo' }))
    expect(cloud.joined).toEqual(['Marta'])
    expect(location.hash).toBe('')
    unmount()

    window.history.replaceState(null, '', '/#/unirse/caducado')
    render(<App cloud={fakeCloud()} />)
    expect(await screen.findByText(/ha caducado o lo han anulado/)).toBeInTheDocument()
  })

  it('un enlace abierto con la app ya abierta (solo cambia el «#») también lleva a unirse', async () => {
    localStorage.setItem('toma.lang', '"es"')
    localStorage.setItem('toma.mode', '"cloud"')
    render(<App cloud={fakeCloud()} />)
    await screen.findByRole('navigation', { name: 'Grupos' })
    act(() => {
      window.history.replaceState(null, '', '/#/unirse/bueno')
      window.dispatchEvent(new HashChangeEvent('hashchange'))
    })
    expect(await screen.findByRole('heading', { name: 'Te han invitado a «Papás»' })).toBeInTheDocument()
  })

  it('el admin ve a los miembros, puede invitar y gestionar el grupo', async () => {
    localStorage.setItem('toma.lang', '"es"')
    localStorage.setItem('toma.mode', '"cloud"')
    const user = userEvent.setup()
    render(<App cloud={fakeCloud()} />)
    await screen.findByRole('navigation', { name: 'Grupos' })
    await openTab(user, 'Papás')
    await user.click(screen.getByRole('button', { name: 'Grupo' }))
    const sheet = screen.getByRole('dialog', { name: 'Grupo «Papás»' })
    expect(within(sheet).getByText('Marta')).toBeInTheDocument()
    expect(within(sheet).getByRole('button', { name: 'Quitar del grupo' })).toBeInTheDocument()
    await user.click(within(sheet).getByRole('button', { name: 'Invitar con un enlace' }))
    expect(within(sheet).getByRole('textbox', { name: 'Invitar con un enlace' })).toHaveValue(inviteUrl('CODIGO123'))
    await user.click(within(sheet).getByRole('button', { name: 'Borrar el grupo' }))
    expect(within(sheet).getByRole('alert')).toHaveTextContent('No se puede deshacer')
  })

  it('sin conexión la primera vez lo explica y deja reintentar', async () => {
    localStorage.setItem('toma.lang', '"es"')
    localStorage.setItem('toma.mode', '"cloud"')
    const cloud = fakeCloud({ offline: true })
    const user = userEvent.setup()
    render(<App cloud={cloud} />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Sin conexión')
    cloud.online()
    await user.click(screen.getByRole('button', { name: 'Reintentar' }))
    expect(await screen.findByRole('navigation', { name: 'Grupos' })).toBeInTheDocument()
  })

  it('quien fue quitado del grupo no puede volver a entrar con el enlace, y se le explica', async () => {
    localStorage.setItem('toma.lang', '"es"')
    window.history.replaceState(null, '', '/#/unirse/bueno')
    const user = userEvent.setup()
    render(<App cloud={fakeCloud({ joinError: '42501' })} />)
    await user.type(await screen.findByLabelText('¿Cómo te llaman en la familia?'), 'Marta')
    await user.click(screen.getByRole('checkbox', { name: /Acepto que Toma a toma guarde/ }))
    await user.click(screen.getByRole('button', { name: 'Unirme al grupo' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Te han quitado de este grupo')
  })

  it('al salir de un grupo se vuelve a «Ahora»', async () => {
    localStorage.setItem('toma.lang', '"es"')
    localStorage.setItem('toma.mode', '"cloud"')
    const user = userEvent.setup()
    render(<App cloud={fakeCloud()} />)
    await screen.findByRole('navigation', { name: 'Grupos' })
    await openTab(user, 'Papás')
    await user.click(screen.getByRole('button', { name: 'Grupo' }))
    const sheet = screen.getByRole('dialog', { name: 'Grupo «Papás»' })
    await user.click(within(sheet).getByRole('button', { name: 'Salir del grupo' }))
    await user.click(within(within(sheet).getByRole('alert')).getByRole('button', { name: 'Salir del grupo' }))
    expect(await screen.findByText('Aún no estás en ningún grupo')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(within(screen.getByRole('navigation', { name: 'Grupos' })).getByRole('button', { name: 'Ahora' })).toHaveAttribute('aria-current', 'page')
  })
})

describe('versiones nuevas', () => {
  it('cuando hay una versión nueva, se ofrece actualizar', async () => {
    const user = start((d) => d)
    const apply = vi.fn()
    expect(screen.queryByRole('button', { name: 'Actualizar' })).not.toBeInTheDocument()
    act(() => updateReady(apply))
    await user.click(screen.getByRole('button', { name: 'Actualizar' }))
    expect(apply).toHaveBeenCalled()
  })
})
