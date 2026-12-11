// «Ahora»: lo que toca en todos tus grupos, lo más urgente arriba.
import { useId } from 'react'
import { useApp } from '../app-context'
import { DAY, alternateTurn, statusOf, timeLeft, type Status } from '../domain/schedule'
import type { Group, Medicine, Patient } from '../domain/types'
import { PatientName, isActive, useMedSummary } from './Pillbox'

interface Item { med: Medicine; patient: Patient; group: Group; status: Status }

function Card({ item, action }: { item: Item; action: 'give' | 'wait' }) {
  const { t, now, give, openMedicine } = useApp()
  const summary = useMedSummary()
  const { med, patient, group, status } = item
  const left = status.nextAt ? timeLeft(now, status.nextAt) : null

  return (
    <li className={`tint-${patient.tint} flex items-center gap-3 rounded-[18px] border-[1.5px] border-line bg-card p-3`}>
      <span className="tint-dot w-1.5 self-stretch rounded-full" aria-hidden="true" />
      <button type="button" onClick={() => openMedicine(med.id)} aria-label={t.medDetails(med.name, patient.name)} className="min-w-0 flex-1 text-left">
        <span className="block text-base font-black leading-tight"><PatientName patient={patient} /></span>
        <span className="block text-sm font-bold">{med.name}</span>
        <span className="block text-xs text-mute">{summary(med, status)} · {t.inGroup(group.name)}</span>
      </button>
      {action === 'give' ? (
        <button
          type="button"
          onClick={() => give(med.id)}
          aria-label={t.giveNowOf(med.name, patient.name)}
          className="shrink-0 rounded-2xl border-[2.5px] border-dashed border-accent bg-accent-soft px-3 py-3 text-sm font-black leading-tight text-accent-ink"
        >
          {t.giveNow}
          {status.state === 'late' && status.nextAt && <span className="block text-[11px] font-bold">{t.late} · {t.clock(status.nextAt)}</span>}
        </button>
      ) : (
        status.nextAt && left && (
          <span className="tint-ring shrink-0 rounded-2xl border-[2.5px] px-3 py-2 text-center leading-tight">
            <span className="block text-base font-black">{t.clock(status.nextAt)}</span>
            <span className="block text-xs font-bold">{status.moved ? t.moved : t.in(left.h, left.m)}</span>
          </span>
        )
      )}
    </li>
  )
}

function Section({ title, items, action }: { title: string; items: Item[]; action: 'give' | 'wait' }) {
  const id = useId()
  if (!items.length) return null
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="mb-2 px-1 text-sm font-extrabold text-mute">{title}</h2>
      <ul className="flex flex-col gap-2">{items.map((it) => <Card key={it.med.id} item={it} action={action} />)}</ul>
    </section>
  )
}

export function NowView() {
  const { t, data, now } = useApp()
  const items: Item[] = data.medicines.flatMap((med) => {
    const patient = data.patients.find((p) => p.id === med.patientId)
    const group = data.groups.find((g) => g.id === patient?.groupId)
    return patient && group ? [{ med, patient, group, status: statusOf(med, data.doses, now) }] : []
  })
  const byTime = (a: Item, b: Item) => (a.status.nextAt?.getTime() ?? 0) - (b.status.nextAt?.getTime() ?? 0)
  // De dos alternas, solo se sugiere la que toca (si la otra ya terminó o se paró, ya no se alterna).
  const isTurn = (it: Item) => {
    const partner = data.medicines.find((m) => m.id === it.med.alternateWith)
    return !partner || !isActive(statusOf(partner, data.doses, now)) || alternateTurn(it.med, partner, data.doses) === it.med.id
  }

  const due = items.filter((i) => i.status.state === 'due' || i.status.state === 'late').sort(byTime)
  const can = items.filter((i) => i.status.state === 'can' && isTurn(i))
  const next = items
    .filter((i) => i.status.state === 'wait' && i.status.nextAt && i.status.nextAt.getTime() - now.getTime() < DAY)
    .filter((i) => i.med.kind === 'fixed' || isTurn(i))
    .sort(byTime)

  return (
    <div className="flex flex-col gap-5">
      <Section title={t.dueSection} items={due} action="give" />
      <Section title={t.canSection} items={can} action="give" />
      {!due.length && !can.length && <p className="rounded-[18px] bg-card px-4 py-5 text-center font-bold text-mute">{t.allDone}</p>}
      <Section title={t.nextSection} items={next} action="wait" />
    </div>
  )
}
