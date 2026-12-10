// Historial de un grupo: todas las tomas, por días, la más reciente arriba.
import { useState } from 'react'
import { useApp } from '../app-context'
import { Sheet } from './Sheet'
import { DoseLine } from './MedicineSheet'
import { PatientName } from './Pillbox'

const PAGE = 60

export function History({ groupId, onClose }: { groupId: string; onClose: () => void }) {
  const { t, data } = useApp()
  const [shown, setShown] = useState(PAGE)
  const group = data.groups.find((g) => g.id === groupId)
  const meds = new Map(data.medicines.map((m) => [m.id, m]))
  const pats = new Map(data.patients.filter((p) => p.groupId === groupId).map((p) => [p.id, p]))
  const doses = data.doses
    .filter((d) => pats.has(meds.get(d.medicineId)?.patientId ?? ''))
    .sort((a, b) => b.at.localeCompare(a.at))
  const page = doses.slice(0, shown)

  const days = new Map<string, typeof page>()
  for (const d of page) {
    const key = new Date(d.at).toDateString()
    days.set(key, [...(days.get(key) ?? []), d])
  }

  return (
    <Sheet title={t.historyOf(group?.name ?? '')} onClose={onClose} closeLabel={t.close}>
      <p className="-mt-3 mb-3 text-sm text-mute">{t.historyKept}</p>
      {!doses.length && <p className="font-bold text-mute">{t.historyEmpty}</p>}
      {[...days].map(([key, list]) => (
        <section key={key} className="mb-4" aria-label={t.day(new Date(key))}>
          <h3 className="sticky top-0 bg-card py-1 text-sm font-extrabold text-mute">{t.day(new Date(key))}</h3>
          <ul className="flex flex-col divide-y divide-line text-sm">
            {list.map((d) => {
              const med = meds.get(d.medicineId)!
              const p = pats.get(med.patientId)!
              return (
                <li key={d.id} className={`tint-${p.tint} flex items-start gap-2 py-2`}>
                  <span className="tint-dot mt-1.5 size-2.5 shrink-0 rounded-full" aria-hidden="true" />
                  <span>
                    <span className="font-extrabold"><PatientName patient={p} /></span> · {med.name} {med.amount}
                    <span className="block"><DoseLine dose={d} /></span>
                  </span>
                </li>
              )
            })}
          </ul>
        </section>
      ))}
      {doses.length > shown && (
        <button type="button" onClick={() => setShown((n) => n + PAGE)} className="h-12 w-full rounded-2xl bg-chip font-extrabold">
          {t.history} +{Math.min(PAGE, doses.length - shown)}
        </button>
      )}
    </Sheet>
  )
}
