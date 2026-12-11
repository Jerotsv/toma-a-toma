// La vista de un grupo: un pastillero con una fila por medicina y tres compartimentos (mañana, tarde y noche).
// Cada compartimento enseña lo que ya se dio, el botón «Dar ahora» si toca, o la hora de la próxima.
import { useApp } from '../app-context'
import { DAY, SLOTS, alternateTurn, dayEnd, dosesToday, isToday, slotOf, statusOf, timeLeft, type Slot, type Status } from '../domain/schedule'
import type { Medicine, Patient } from '../domain/types'
import { Check, Paw } from './Icons'

export function PatientName({ patient, className = '' }: { patient: Patient; className?: string }) {
  const { t } = useApp()
  return (
    <span className={`inline-flex items-center gap-1.5 ${className}`}>
      {patient.name}
      {patient.type === 'pet' && <span className="text-mute" role="img" aria-label={t.pet}><Paw /></span>}
    </span>
  )
}

/** «5 ml · cada 8 h · día 4 de 7», o «5 ml · si hace falta, mín. 6 h · siempre». */
export function useMedSummary() {
  const { t } = useApp()
  return (med: Medicine, status: Status) =>
    [
      med.amount,
      med.kind === 'fixed' ? t.every(med.everyHours) : `${t.asNeeded}, ${t.minGap(med.everyHours)}`,
      status.day ? t.dayOf(status.day.n, status.day.total) : med.days == null && med.kind === 'fixed' ? t.forever : null,
    ].filter(Boolean).join(' · ')
}

export const isActive = (s: Status) => s.state !== 'finished' && s.state !== 'stopped'

function Compartment({ med, patient, status, slot }: { med: Medicine; patient: Patient; status: Status; slot: Slot }) {
  const { t, data, now, give } = useApp()
  const given = dosesToday(med.id, data.doses, now)[slot]
  const actionable = status.state === 'due' || status.state === 'late' || status.state === 'can'
  const base = 'h-[72px] rounded-xl flex flex-col items-center justify-center text-center leading-tight px-1'

  if (actionable && slot === slotOf(now)) {
    const late = status.state === 'late'
    return (
      <button
        type="button"
        onClick={() => give(med.id)}
        aria-label={t.giveNowOf(med.name, patient.name)}
        className={`${base} border-[2.5px] border-dashed border-accent bg-accent-soft font-black text-[13px] text-accent-ink hover:bg-accent-soft/70`}
      >
        <span>{t.giveNow}</span>
        {late && status.nextAt && <span className="mt-0.5 text-[11px] font-bold">{t.late} · {t.clock(status.nextAt)}</span>}
      </button>
    )
  }
  if (given.length) {
    const last = given[given.length - 1]
    return (
      <div className={`${base} tint-lid`}>
        <Check />
        <span className="text-xs font-extrabold">{t.givenBy(t.clock(new Date(last.at)), last.by)}</span>
        {given.length > 1 && <span className="text-[11px] font-bold opacity-80">{t.dosesInSlot(given.length)}</span>}
      </div>
    )
  }
  if (status.state === 'wait' && status.nextAt && isToday(status.nextAt, now) && slotOf(status.nextAt) === slot) {
    const left = timeLeft(now, status.nextAt)
    return (
      <div className={`${base} tint-ring border-[2.5px]`}>
        <span className="text-base font-black">{t.clock(status.nextAt)}</span>
        <span className="text-xs font-bold">{status.moved ? t.moved : med.kind === 'asNeeded' ? t.asNeeded : t.in(left.h, left.m)}</span>
      </div>
    )
  }
  return <div className={`${base} bg-cell`} />
}

function TreatmentBar({ day }: { day: { n: number; total: number } }) {
  if (day.total > 14) return null
  return (
    <div className="mt-1.5 flex gap-0.5" aria-hidden="true">
      {Array.from({ length: day.total }, (_, i) => (
        <span key={i} className={`h-1.5 flex-1 rounded-full ${i < day.n - 1 ? 'tint-bar' : i === day.n - 1 ? 'tint-bar-now' : 'bg-line'}`} />
      ))}
    </div>
  )
}

function MedicineRow({ med, patient, status }: { med: Medicine; patient: Patient; status: Status }) {
  const { t, data, now, openMedicine } = useApp()
  const summary = useMedSummary()
  const partner = med.alternateWith ? data.medicines.find((m) => m.id === med.alternateWith) : undefined
  const partnerActive = partner && isActive(statusOf(partner, data.doses, now))
  const myTurn = partner && partnerActive ? alternateTurn(med, partner, data.doses) === med.id : undefined
  // Si la próxima no es hoy: «mañana 08:00» o, si es más adelante (pautas de más de un día), «vie. 18 08:00».
  const later = status.state === 'wait' && status.nextAt && !isToday(status.nextAt, now) ? status.nextAt : null
  const laterText = later && (later < dayEnd(dayEnd(now))
    ? t.tomorrowAt(t.clock(later))
    : `${later.toLocaleDateString(t.locale, { weekday: 'short', day: 'numeric' })} ${t.clock(later)}`)

  return (
    <div className="grid grid-cols-[minmax(0,7rem)_repeat(3,minmax(0,1fr))] gap-1.5">
      <button
        type="button"
        onClick={() => openMedicine(med.id)}
        aria-label={t.medDetails(med.name, patient.name)}
        className="min-w-0 rounded-xl px-1 py-1 text-left hover:bg-cell"
      >
        <span className="flex flex-wrap items-center gap-x-1.5 text-[15px] font-black leading-tight">
          <span className="truncate">{med.name}</span>
          {myTurn && <span className="rounded-full bg-accent px-1.5 text-[11px] font-extrabold text-on-accent">{t.yourTurn}</span>}
        </span>
        <span className="mt-0.5 block text-xs leading-snug text-mute">{summary(med, status)}</span>
        {partner && partnerActive && myTurn === false && <span className="block text-xs leading-snug text-mute">{t.alternates(partner.name)}</span>}
        {laterText && <span className="block text-xs font-bold leading-snug text-mute">{laterText}</span>}
        {status.day && <TreatmentBar day={status.day} />}
      </button>
      {SLOTS.map((slot) => (
        <div key={slot} role="group" aria-label={t.slots[slot]}>
          <Compartment med={med} patient={patient} status={status} slot={slot} />
        </div>
      ))}
    </div>
  )
}

export function PatientCard({ patient }: { patient: Patient }) {
  const { t, data, now } = useApp()
  const meds = data.medicines
    .filter((m) => m.patientId === patient.id)
    .map((m) => ({ med: m, status: statusOf(m, data.doses, now) }))
    .filter((x) => isActive(x.status))

  return (
    <section aria-label={patient.name} className={`tint-${patient.tint} rounded-[18px] border-[1.5px] border-line bg-card p-2.5`}>
      <h3 className="mb-1.5 flex items-center gap-2 px-1 text-base font-black">
        <span className="tint-dot size-3 rounded-full" aria-hidden="true" />
        <PatientName patient={patient} />
      </h3>
      {meds.length ? (
        <div className="flex flex-col gap-2">
          {meds.map(({ med, status }) => <MedicineRow key={med.id} med={med} patient={patient} status={status} />)}
        </div>
      ) : (
        <p className="px-1 pb-1 text-sm text-mute">{t.nothingYet}</p>
      )}
    </section>
  )
}

function Finished({ groupId }: { groupId: string }) {
  const { t, data, now, dispatch } = useApp()
  const patients = data.patients.filter((p) => p.groupId === groupId)
  const done = data.medicines
    .filter((m) => patients.some((p) => p.id === m.patientId))
    .filter((m) => !isActive(statusOf(m, data.doses, now)))
  if (!done.length) return null
  const endOf = (m: Medicine) => new Date(m.stoppedAt ?? new Date(m.startsAt).getTime() + (m.days ?? 0) * DAY)

  return (
    <section aria-labelledby="finished" className="mt-2">
      <h3 id="finished" className="mb-2 px-1 text-sm font-extrabold text-mute">{t.finished}</h3>
      <ul className="flex flex-col gap-1.5">
        {done.map((m) => {
          const p = patients.find((x) => x.id === m.patientId)!
          return (
            <li key={m.id} className="flex items-center justify-between gap-2 rounded-2xl bg-cell px-3 py-2">
              <span className="min-w-0 text-sm">
                <strong className="font-extrabold">{m.name}</strong> · {p.name}
                <span className="block text-xs text-mute">{t.finishedOn(endOf(m).toLocaleDateString(t.locale, { day: 'numeric', month: 'long' }))}</span>
              </span>
              {m.days != null && (
                <button type="button" onClick={() => dispatch({ type: 'extend', medicineId: m.id, days: 3, at: now.toISOString() })} className="shrink-0 rounded-xl bg-chip px-3 py-2 text-sm font-extrabold hover:brightness-95">
                  {t.extend}
                </button>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

export function Pillbox({ groupId }: { groupId: string }) {
  const { t, data } = useApp()
  const patients = data.patients.filter((p) => p.groupId === groupId)
  return (
    <div className="flex flex-col gap-2.5">
      <div className="grid grid-cols-[minmax(0,7rem)_repeat(3,minmax(0,1fr))] gap-1.5 px-[12px] text-center text-xs font-extrabold text-mute" aria-hidden="true">
        <span />
        {SLOTS.map((s) => <span key={s}>{t.slots[s]}</span>)}
      </div>
      {patients.length === 0 && <p className="rounded-[18px] bg-card p-5 text-mute">{t.emptyGroup}</p>}
      {patients.map((p) => <PatientCard key={p.id} patient={p} />)}
      <Finished groupId={groupId} />
    </div>
  )
}
