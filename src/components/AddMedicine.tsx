// Añadir una medicina (y, si hace falta, a la persona o mascota que la toma).
import { cloneElement, useId, useState, type ReactElement } from 'react'
import { useApp } from '../app-context'
import { newId } from '../data/store'
import { statusOf } from '../domain/schedule'
import { TINTS, type Kind, type Medicine, type Patient, type PatientType } from '../domain/types'
import { Sheet } from './Sheet'
import { isActive } from './Pillbox'

const NEW = '__new'

/** Valor por defecto de «Primera toma»: ahora, en el formato de <input type="datetime-local">. */
function localInput(d: Date) {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}

/**
 * Etiqueta + campo; la ayuda va fuera de la etiqueta y se enlaza con aria-describedby. Si el dato está mal,
 * el campo lo dice (aria-invalid) y se enlaza también con el mensaje de error (`errorId`).
 */
function Field({ label, hint, errorId, children }: { label: string; hint?: string; errorId?: string; children: ReactElement<{ 'aria-describedby'?: string; 'aria-invalid'?: boolean }> }) {
  const id = useId()
  const describedBy = [hint ? id : null, errorId ?? null].filter(Boolean).join(' ')
  return (
    <div className="flex flex-col gap-1">
      <label className="flex flex-col gap-1">
        <span className="font-extrabold">{label}</span>
        {describedBy ? cloneElement(children, { 'aria-describedby': describedBy, ...(errorId ? { 'aria-invalid': true } : {}) }) : children}
      </label>
      {hint && <span id={id} className="text-xs text-mute">{hint}</span>}
    </div>
  )
}

const input = 'h-12 rounded-2xl border-[1.5px] border-line bg-bg px-3 text-base font-semibold'

function Choice<T extends string>({ legend, value, options, onChange }: { legend: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <fieldset className="flex flex-col gap-1">
      <legend className="mb-1 font-extrabold">{legend}</legend>
      <div className="flex gap-1.5">
        {options.map(([v, label]) => (
          <label key={v} className={`flex h-11 flex-1 cursor-pointer items-center justify-center rounded-2xl px-2 text-center text-sm font-extrabold has-focus-visible:outline-3 has-focus-visible:outline-brand ${value === v ? 'bg-primary text-on-primary' : 'bg-chip'}`}>
            <input type="radio" name={legend} value={v} className="sr-only" checked={value === v} onChange={() => onChange(v)} />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  )
}

export function AddMedicine({ groupId, onClose }: { groupId: string; onClose: () => void }) {
  const { t, data, now, dispatch } = useApp()
  const patients = data.patients.filter((p) => p.groupId === groupId)
  const [patientId, setPatientId] = useState(patients[0]?.id ?? NEW)
  const [pName, setPName] = useState('')
  const [pType, setPType] = useState<PatientType>('person')
  const [name, setName] = useState('')
  const [amount, setAmount] = useState('')
  const [kind, setKind] = useState<Kind>('fixed')
  const [every, setEvery] = useState('8')
  const [maxPerDay, setMaxPerDay] = useState('')
  const [startsAt, setStartsAt] = useState(localInput(now))
  const [ends, setEnds] = useState<'days' | 'never'>('days')
  const [days, setDays] = useState('7')
  const [alternate, setAlternate] = useState('')
  const [tried, setTried] = useState(false)

  // Con qué se puede alternar: otra «si hace falta» de la misma persona, en marcha y que aún no se alterne.
  const partners = data.medicines.filter((m) => m.patientId === patientId && m.kind === 'asNeeded' && !m.alternateWith && isActive(statusOf(m, data.doses, now)))
  // Si se cambia de persona después de elegir, la elegida ya no vale.
  const alternateWith = kind === 'asNeeded' && partners.some((m) => m.id === alternate) ? alternate : ''
  // Los mismos límites que la base de datos: así nunca se rechaza un cambio que la app dio por bueno.
  const inRange = (v: string, min: number, max: number, int = true) => v.trim() !== '' && Number(v) >= min && Number(v) <= max && (!int || Number.isInteger(Number(v)))
  const problems: Record<'pName' | 'name' | 'amount' | 'every' | 'maxPerDay' | 'startsAt' | 'days', string | null> = {
    pName: patientId === NEW && !pName.trim() ? t.required : null,
    name: !name.trim() ? t.required : null,
    amount: !amount.trim() ? t.required : null,
    every: !every.trim() ? t.required : !inRange(every, 0.5, 168, false) ? t.outOfRange(0.5, 168) : null,
    maxPerDay: kind === 'asNeeded' && maxPerDay.trim() && !inRange(maxPerDay, 1, 24) ? t.outOfRange(1, 24) : null,
    startsAt: Number.isNaN(new Date(startsAt).getTime()) ? t.required : null,
    days: ends === 'days' && !inRange(days, 1, 365) ? t.outOfRange(1, 365) : null,
  }
  const formId = useId()
  const errorId = (k: keyof typeof problems) => (tried && problems[k] ? `${formId}-${k}` : undefined)
  const err = (k: keyof typeof problems) => (tried && problems[k] ? <span id={errorId(k)} role="alert" className="text-sm font-bold text-accent-ink">{problems[k]}</span> : null)

  function submit(e: React.FormEvent) {
    e.preventDefault()
    setTried(true)
    if (Object.values(problems).some(Boolean)) return
    let pid = patientId
    if (pid === NEW) {
      const used = new Set(patients.map((p) => p.tint))
      const patient: Patient = { id: newId(), groupId, name: pName.trim(), type: pType, tint: TINTS.find((x) => !used.has(x)) ?? TINTS[patients.length % TINTS.length] }
      dispatch({ type: 'addPatient', patient })
      pid = patient.id
    }
    const medicine: Medicine = {
      id: newId(),
      patientId: pid,
      name: name.trim(),
      amount: amount.trim(),
      kind,
      everyHours: Number(every),
      ...(kind === 'asNeeded' && Number(maxPerDay) > 0 ? { maxPerDay: Number(maxPerDay) } : {}),
      startsAt: new Date(startsAt).toISOString(),
      days: ends === 'never' ? null : Number(days),
      ...(alternateWith ? { alternateWith } : {}),
    }
    dispatch({ type: 'addMedicine', medicine })
    onClose()
  }

  return (
    <Sheet title={t.addMedicine} onClose={onClose} closeLabel={t.close}>
      <form noValidate onSubmit={submit} className="flex flex-col gap-4">
        <Field label={t.forWhom}>
          <select value={patientId} onChange={(e) => setPatientId(e.target.value)} className={input}>
            {patients.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            <option value={NEW}>{t.newPatient}</option>
          </select>
        </Field>
        {patientId === NEW && (
          <div className="flex flex-col gap-3 rounded-2xl bg-cell p-3">
            <Field label={t.patientName} hint={t.patientNameHint} errorId={errorId('pName')}>
              <input value={pName} onChange={(e) => setPName(e.target.value)} className={input} maxLength={30} autoComplete="off" />
            </Field>
            {err('pName')}
            <Choice legend={t.patientType} value={pType} options={[['person', t.person], ['pet', t.pet]]} onChange={setPType} />
          </div>
        )}
        <Field label={t.medName} errorId={errorId('name')}>
          <input value={name} onChange={(e) => setName(e.target.value)} className={input} maxLength={40} autoComplete="off" />
        </Field>
        {err('name')}
        <Field label={t.amount} hint={t.amountHint} errorId={errorId('amount')}>
          <input value={amount} onChange={(e) => setAmount(e.target.value)} className={input} maxLength={30} autoComplete="off" />
        </Field>
        {err('amount')}
        <Choice legend={t.kind} value={kind} options={[['fixed', t.fixed], ['asNeeded', t.asNeeded.replace(/^./, (c) => c.toUpperCase())]]} onChange={setKind} />
        <Field label={kind === 'fixed' ? t.everyHours : t.minHours} errorId={errorId('every')}>
          <input type="number" inputMode="decimal" min={0.5} max={168} step={0.5} value={every} onChange={(e) => setEvery(e.target.value)} className={input} />
        </Field>
        {err('every')}
        {kind === 'asNeeded' && (
          <Field label={t.maxPerDay} errorId={errorId('maxPerDay')}>
            <input type="number" inputMode="numeric" min={1} max={24} value={maxPerDay} onChange={(e) => setMaxPerDay(e.target.value)} className={input} />
          </Field>
        )}
        {err('maxPerDay')}
        <Field label={t.startsAt} errorId={errorId('startsAt')}>
          <input type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} className={input} />
        </Field>
        {err('startsAt')}
        <Choice legend={t.duration} value={ends} options={[['days', t.days], ['never', t.noEnd]]} onChange={setEnds} />
        {ends === 'days' && (
          <Field label={t.daysCount} errorId={errorId('days')}>
            <input type="number" inputMode="numeric" min={1} max={365} value={days} onChange={(e) => setDays(e.target.value)} className={input} />
          </Field>
        )}
        {err('days')}
        {kind === 'asNeeded' && partners.length > 0 && (
          <Field label={t.alternateWith}>
            <select value={alternateWith} onChange={(e) => setAlternate(e.target.value)} className={input}>
              <option value="">{t.noAlternate}</option>
              {partners.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </Field>
        )}
        <p className="text-xs text-mute">{t.disclaimer}</p>
        <button type="submit" className="h-13 rounded-2xl bg-primary text-base font-extrabold text-on-primary">{t.addMedicine}</button>
      </form>
    </Sheet>
  )
}
