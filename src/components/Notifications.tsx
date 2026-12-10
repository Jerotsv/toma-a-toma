// Avisos: activarlos en este móvil y las horas de silencio (en Ajustes), y qué avisos quieres de cada grupo.
import { useEffect, useId, useState } from 'react'
import { useApp } from '../app-context'
import { DEFAULT_GROUP_NOTIFY, type GroupNotify, type Quiet } from '../data/cloud'
import { disablePush, enablePush, pushState, type PushState } from '../data/push'
import type { ID } from '../domain/types'
import type { Lang } from '../i18n'

const DEFAULT_QUIET: Quiet = { from: '23:00', to: '07:00' }
const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Madrid'

/** Cómo están los avisos en este móvil (se mira al abrir; cambia al activarlos o desactivarlos). */
function usePushState() {
  const [state, setState] = useState<PushState | 'loading'>('loading')
  useEffect(() => {
    let live = true
    pushState().then((s) => live && setState(s), () => live && setState('unsupported'))
    return () => { live = false }
  }, [])
  return [state, setState] as const
}

const withTimeout = <T,>(p: Promise<T>, ms: number) =>
  Promise.race([p, new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), ms))])

export function NotifySettings({ lang }: { lang: Lang }) {
  const { t, cloud, notify } = useApp()
  const avisos = cloud?.avisos
  const [state, setState] = usePushState()
  const [busy, setBusy] = useState(false)

  async function toggle(on: boolean) {
    if (!avisos) return
    setBusy(true)
    try {
      setState(await withTimeout(on ? enablePush(avisos, lang) : disablePush(avisos), 20_000))
    } catch {
      notify(on ? t.notifyNotReady : t.error)
    } finally {
      setBusy(false)
    }
  }

  const message: Partial<Record<PushState, string>> = { 'not-ready': t.notifyNotReady, unsupported: t.notifyUnsupported, 'ios-install': t.notifyIosInstall, denied: t.notifyDenied }
  return (
    <section aria-labelledby="notify-title" className="flex flex-col gap-2">
      <h3 id="notify-title" className="font-extrabold">{t.notifications}</h3>
      {!avisos ? (
        <p className="text-sm text-mute">{t.notifyDemo}</p>
      ) : state === 'loading' ? null : message[state] ? (
        <p className="rounded-2xl bg-chip p-3 text-sm font-semibold">{message[state]}</p>
      ) : state === 'off' ? (
        <>
          <p className="text-sm text-mute">{t.notifyWhat}</p>
          <button type="button" disabled={busy} onClick={() => void toggle(true)} className="h-12 rounded-2xl bg-primary font-extrabold text-on-primary disabled:opacity-50">
            {busy ? t.notifyEnabling : t.notifyEnable}
          </button>
        </>
      ) : (
        <>
          <p className="text-sm font-bold">{t.notifyOn}</p>
          <QuietHours />
          <button type="button" disabled={busy} onClick={() => void toggle(false)} className="h-11 rounded-2xl bg-chip font-extrabold disabled:opacity-50">{t.notifyDisable}</button>
        </>
      )}
    </section>
  )
}

function QuietHours() {
  const { t, cloud, notify } = useApp()
  const avisos = cloud!.avisos!
  const [quiet, setQuiet] = useState<Quiet | null | 'loading'>('loading')
  const [draft, setDraft] = useState<Quiet>(DEFAULT_QUIET)
  const id = useId()

  useEffect(() => {
    let live = true
    avisos.quiet().then((q) => { if (live) { setQuiet(q); if (q) setDraft(q) } }, () => live && setQuiet(null))
    return () => { live = false }
  }, [avisos])

  async function save(next: Quiet | null) {
    try { await avisos.setQuiet(next, timeZone()); setQuiet(next); notify(t.saved) } catch { notify(t.error) }
  }

  if (quiet === 'loading') return null
  const on = quiet !== null
  const changed = on && (draft.from !== quiet.from || draft.to !== quiet.to)
  const field = 'h-11 rounded-2xl border-[1.5px] border-line bg-bg px-2 font-bold'
  return (
    <div className="flex flex-col gap-2 rounded-2xl bg-chip p-3">
      <label className="flex items-center gap-2 font-extrabold">
        <input type="checkbox" checked={on} onChange={(e) => void save(e.target.checked ? draft : null)} className="size-5 accent-brand" />
        {t.quietHours}
      </label>
      <p className="text-xs text-mute">{t.quietHint}</p>
      {on && (
        <form onSubmit={(e) => { e.preventDefault(); void save(draft) }} className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1 text-sm font-bold" htmlFor={`${id}-from`}>
            {t.quietFrom}
            <input id={`${id}-from`} type="time" required value={draft.from} onChange={(e) => setDraft({ ...draft, from: e.target.value })} className={field} />
          </label>
          <label className="flex flex-col gap-1 text-sm font-bold" htmlFor={`${id}-to`}>
            {t.quietTo}
            <input id={`${id}-to`} type="time" required value={draft.to} onChange={(e) => setDraft({ ...draft, to: e.target.value })} className={field} />
          </label>
          {changed && <button type="submit" className="h-11 rounded-2xl bg-primary px-4 font-extrabold text-on-primary">{t.save}</button>}
        </form>
      )}
    </div>
  )
}

/** En la ficha del grupo: qué avisos quieres de este grupo (vale para todos tus móviles). */
export function GroupNotifySection({ groupId }: { groupId: ID }) {
  const { t, cloud, notify } = useApp()
  const avisos = cloud?.avisos
  const [value, setValue] = useState<GroupNotify | null>(null)
  const [state] = usePushState()

  useEffect(() => {
    if (!avisos) return
    let live = true
    avisos.group(groupId).then((v) => live && setValue(v), () => live && setValue(DEFAULT_GROUP_NOTIFY))
    return () => { live = false }
  }, [avisos, groupId])

  if (!avisos || !value) return null
  async function change(next: GroupNotify) {
    const before = value
    setValue(next)
    try { await avisos!.setGroup(groupId, next) } catch { setValue(before); notify(t.error) }
  }

  const row = 'flex items-start gap-2 py-2'
  return (
    <section aria-labelledby="group-notify" className="mb-5">
      <h3 id="group-notify" className="mb-1 text-sm font-extrabold text-mute">{t.groupNotify}</h3>
      <label className={`${row} pb-0 font-bold`}>
        <input type="checkbox" checked={value.due} aria-describedby="group-notify-due" onChange={(e) => void change({ ...value, due: e.target.checked })} className="mt-0.5 size-5 accent-brand" />
        {t.notifyDue}
      </label>
      <p id="group-notify-due" className="pl-7 text-xs text-mute">{t.notifyDueHint}</p>
      <label className={`${row} font-bold`}>
        <input type="checkbox" checked={value.given} onChange={(e) => void change({ ...value, given: e.target.checked })} className="mt-0.5 size-5 accent-brand" />
        {t.notifyGiven}
      </label>
      {state !== 'loading' && state !== 'on' && <p className="text-xs text-mute">{t.notifyNeedsDevice}</p>}
    </section>
  )
}
