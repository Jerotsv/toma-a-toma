// La familia de ejemplo de la demo. Las fechas se calculan desde «ahora», para que la demo parezca
// siempre recién usada: Lucía con fiebre, un antibiótico a medias, el perro y los abuelos.
// Datos inventados: nunca hay datos reales en la demo.
import type { Data, Dose, Medicine } from '../domain/types'
import { DAY, HOUR } from '../domain/schedule'

const ME = 'Papá'

/** Una hora concreta de hace `daysAgo` días. */
function clock(now: Date, daysAgo: number, h: number, m = 0): Date {
  const d = new Date(now)
  d.setDate(d.getDate() - daysAgo)
  d.setHours(h, m, 0, 0)
  return d
}

/** Tomas de pauta fija desde el inicio hasta antes de ahora, dadas con unos minutos de diferencia por turnos. */
function history(med: Medicine, people: string[], now: Date, fromMs = 0): Dose[] {
  const out: Dose[] = []
  const every = med.everyHours * HOUR
  let i = 0
  for (let ms = new Date(med.startsAt).getTime(); ms + 5 * 60_000 < now.getTime(); ms += every, i++) {
    const at = ms + ((i * 3) % 7) * 60_000
    if (at >= now.getTime()) break
    if (at < fromMs) continue
    out.push({ id: `${med.id}-${i}`, medicineId: med.id, at: new Date(at).toISOString(), by: people[i % people.length] })
  }
  return out
}

export function sampleData(now: Date): Data {
  const ago = (h: number) => new Date(now.getTime() - h * HOUR).toISOString()

  const medicines: Medicine[] = [
    { id: 'dalsy', patientId: 'lucia', name: 'Dalsy', amount: '5 ml', kind: 'asNeeded', everyHours: 6, maxPerDay: 4, startsAt: ago(30), days: null, alternateWith: 'apiretal' },
    { id: 'apiretal', patientId: 'lucia', name: 'Apiretal', amount: '4 ml', kind: 'asNeeded', everyHours: 6, maxPerDay: 4, startsAt: ago(30), days: null, alternateWith: 'dalsy' },
    { id: 'amoxicilina', patientId: 'lucia', name: 'Amoxicilina', amount: '5 ml', kind: 'fixed', everyHours: 8, startsAt: clock(now, 3, 9).toISOString(), days: 7 },
    { id: 'apoquel', patientId: 'toby', name: 'Apoquel', amount: '1 comprimido', kind: 'fixed', everyHours: 12, startsAt: clock(now, 3, 9, 30).toISOString(), days: 7 },
    { id: 'sintrom', patientId: 'antonio', name: 'Sintrom', amount: '1/2 comprimido', kind: 'fixed', everyHours: 24, startsAt: clock(now, 400, 20).toISOString(), days: null },
    { id: 'omeprazol', patientId: 'carmen', name: 'Omeprazol', amount: '1 cápsula', kind: 'fixed', everyHours: 24, startsAt: clock(now, 400, 8).toISOString(), days: null },
  ]
  const recent = now.getTime() - 30 * DAY
  const byId = Object.fromEntries(medicines.map((m) => [m.id, m]))

  const doses: Dose[] = [
    { id: 'dalsy-1', medicineId: 'dalsy', at: ago(12.5), by: 'Mamá' },
    { id: 'apiretal-1', medicineId: 'apiretal', at: ago(9.5), by: ME },
    { id: 'dalsy-2', medicineId: 'dalsy', at: ago(6.5), by: 'Mamá' },
    { id: 'apiretal-2', medicineId: 'apiretal', at: ago(3), by: 'Mamá' },
    ...history(byId.amoxicilina, ['Mamá', ME], now),
    ...history(byId.apoquel, [ME, 'Mamá'], now),
    ...history(byId.sintrom, ['Marta', ME], now, recent),
    ...history(byId.omeprazol, ['Marta', ME], now, recent),
  ]

  return {
    me: ME,
    groups: [
      { id: 'casa', name: 'Casa' },
      { id: 'papas', name: 'Papás' },
    ],
    members: [
      { groupId: 'casa', name: ME, admin: true },
      { groupId: 'casa', name: 'Mamá', admin: true },
      { groupId: 'papas', name: ME, admin: true },
      { groupId: 'papas', name: 'Marta', admin: false },
    ],
    patients: [
      { id: 'lucia', groupId: 'casa', name: 'Lucía', type: 'person', tint: 'rose' },
      { id: 'toby', groupId: 'casa', name: 'Toby', type: 'pet', tint: 'aqua' },
      { id: 'antonio', groupId: 'papas', name: 'Abuelo Antonio', type: 'person', tint: 'butter' },
      { id: 'carmen', groupId: 'papas', name: 'Abuela Carmen', type: 'person', tint: 'lilac' },
    ],
    medicines,
    doses,
  }
}
