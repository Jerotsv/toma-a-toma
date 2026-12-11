// Ficha de una medicina: última y próxima toma, dar ahora, apuntar una anterior, cambiar la hora (cualquier miembro) y parar.
import { useState } from 'react'
import { useApp } from '../app-context'
import { dosesOf, statusOf } from '../domain/schedule'
import type { Dose, ID } from '../domain/types'
import { Sheet } from './Sheet'
import { PatientName, useMedSummary } from './Pillbox'

/** «HH:MM» de hoy; si esa hora aún no ha llegado y `past`, la de ayer. */
export function timeToDate(value: string, now: Date, past: boolean): Date | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(value)
  if (!m) return null
  const d = new Date(now)
  d.setHours(Number(m[1]), Number(m[2]), 0, 0)
  if (past && d.getTime() > now.getTime()) d.setDate(d.getDate() - 1)
  if (!past && d.getTime() < now.getTime()) d.setDate(d.getDate() + 1)
  return d
}

const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`

export function DoseLine({ dose }: { dose: Dose }) {
  const { t } = useApp()
  const at = new Date(dose.at)
  return (
    <>
      <strong className="font-extrabold">{t.clock(at)}</strong> {dose.by}
      {dose.early && <span className="ml-1.5 rounded-full bg-accent-soft px-1.5 text-xs font-bold text-accent-ink">{t.early}</span>}
      {dose.loggedAt && <span className="ml-1.5 text-xs text-mute">{t.loggedLater(t.clock(new Date(dose.loggedAt)))}</span>}
    </>
  )
}

type Mode = null | 'past' | 'move' | 'stop'

export function MedicineSheet({ medicineId, onClose }: { medicineId: ID; onClose: () => void }) {
  const { t, data, now, give, dispatch } = useApp()
  const summary = useMedSummary()
  const [mode, setMode] = useState<Mode>(null)
  const [time, setTime] = useState('')
  const med = data.medicines.find((m) => m.id === medicineId)
  const patient = data.patients.find((p) => p.id === med?.patientId)
  if (!med || !patient) return null

  const status = statusOf(med, data.doses, now)
  const recent = dosesOf(med.id, data.doses).slice(0, 6)
  const active = status.state !== 'finished' && status.state !== 'stopped'
  const sameDay = (d: Date) => d.toDateString() === now.toDateString()
  const when = (d: Date) => (sameDay(d) ? t.clock(d) : `${d.toLocaleDateString(t.locale, { weekday: 'short' })} ${t.clock(d)}`)
  const startMode = (m: Mode, initial: Date) => { setMode(m); setTime(hhmm(initial)) }
  const chosen = mode === 'past' ? timeToDate(time, now, true) : mode === 'move' ? timeToDate(time, now, false) : null

  return (
    <Sheet title={med.name} onClose={onClose} closeLabel={t.close}>
      <p className="-mt-3 mb-4 text-sm text-mute">
        <PatientName patient={patient} className="font-extrabold text-ink" /> · {summary(med, status)}
      </p>

      <dl className={`tint-${patient.tint} mb-4 grid grid-cols-2 gap-2`}>
        <div className="rounded-2xl bg-cell p-3">
          <dt className="text-xs font-extrabold text-mute">{t.lastDose}</dt>
          <dd className="mt-0.5 font-bold">{status.last ? <>{when(new Date(status.last.at))} · {status.last.by}</> : t.never}</dd>
        </div>
        <div className="tint-ring rounded-2xl border-[2.5px] p-3">
          <dt className="text-xs font-extrabold">{t.nextDose}</dt>
          <dd className="mt-0.5 font-black">
            {!active ? t.finished : status.state === 'can' || !status.nextAt ? (med.kind === 'asNeeded' ? t.noNext : t.giveNow) : when(status.nextAt)}
          </dd>
          {status.moved && med.nextOverride && <dd className="text-xs font-bold">{t.movedBy(med.nextOverride.by)}</dd>}
        </div>
      </dl>

      {active && mode === null && (
        <div className="flex flex-col gap-2">
          <button type="button" onClick={() => { onClose(); give(med.id) }} className="h-13 rounded-2xl bg-primary text-base font-extrabold text-on-primary">
            {t.giveNow}
          </button>
          <button type="button" onClick={() => startMode('past', new Date(now.getTime() - 30 * 60_000))} className="h-12 rounded-2xl bg-chip font-extrabold">
            {t.logPast}
          </button>
          <button type="button" onClick={() => startMode('move', status.nextAt && status.nextAt > now ? status.nextAt : new Date(now.getTime() + 3_600_000))} className="h-12 rounded-2xl bg-chip font-extrabold">
            {t.moveNext}
          </button>
          <button type="button" onClick={() => setMode('stop')} className="h-11 rounded-2xl font-bold text-accent-ink hover:bg-accent-soft">
            {t.stop}
          </button>
        </div>
      )}

      {(mode === 'past' || mode === 'move') && (
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            if (!chosen) return
            if (mode === 'past') give(med.id, chosen)
            else {
              // El cambio vale hasta la siguiente toma: se apunta después de la última que se ve, aunque «now»
              // lleve unos segundos sin actualizarse o el reloj de quien la dio vaya un poco por delante.
              const setAt = Math.max(Date.now(), status.last ? Date.parse(status.last.at) + 1 : 0)
              dispatch({ type: 'moveNext', medicineId: med.id, at: chosen.toISOString(), setAt: new Date(setAt).toISOString() })
            }
            setMode(null)
          }}
        >
          <label className="flex flex-col gap-1 font-extrabold">
            {mode === 'past' ? t.logPastTime : t.moveNextTime}
            <input type="time" required value={time} onChange={(e) => setTime(e.target.value)} className="h-12 rounded-2xl border-[1.5px] border-line bg-bg px-3 text-lg font-bold" />
          </label>
          {mode === 'move' && <p className="rounded-2xl bg-accent-soft p-3 text-sm font-bold text-accent-ink">{t.moveConfirm}</p>}
          {chosen && !sameDay(chosen) && <p className="text-sm text-mute">{when(chosen)}</p>}
          <div className="flex gap-2">
            <button type="button" onClick={() => setMode(null)} className="h-12 flex-1 rounded-2xl bg-chip font-extrabold">{t.cancel}</button>
            <button type="submit" className="h-12 flex-1 rounded-2xl bg-primary font-extrabold text-on-primary">{mode === 'past' ? t.logPastSave : t.moveSave}</button>
          </div>
        </form>
      )}

      {mode === 'stop' && (
        <div className="flex flex-col gap-3">
          <p className="rounded-2xl bg-accent-soft p-3 text-sm font-bold text-accent-ink">{t.stopConfirm}</p>
          <div className="flex gap-2">
            <button type="button" onClick={() => setMode(null)} className="h-12 flex-1 rounded-2xl bg-chip font-extrabold">{t.cancel}</button>
            <button type="button" onClick={() => { dispatch({ type: 'stopMedicine', medicineId: med.id, at: now.toISOString() }); onClose() }} className="h-12 flex-1 rounded-2xl bg-accent font-extrabold text-on-accent">
              {t.stop}
            </button>
          </div>
        </div>
      )}

      {recent.length > 0 && (
        <section aria-labelledby="med-history" className="mt-5">
          <h3 id="med-history" className="mb-2 text-sm font-extrabold text-mute">{t.history}</h3>
          <ul className="flex flex-col divide-y divide-line text-sm">
            {recent.map((d) => (
              <li key={d.id} className="py-2">
                {!sameDay(new Date(d.at)) && <span className="mr-1.5 text-mute">{new Date(d.at).toLocaleDateString(t.locale, { weekday: 'short', day: 'numeric' })}</span>}
                <DoseLine dose={d} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </Sheet>
  )
}
