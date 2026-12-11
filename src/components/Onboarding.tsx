// Crear un grupo y unirse con un enlace. Funcionan antes de tener datos (por eso no usan useApp).
import { useEffect, useId, useState, type ReactNode } from 'react'
import type { Cloud } from '../data/cloud'
import type { ID } from '../domain/types'
import type { Dict } from '../i18n'
import { Logo } from './Icons'
import { Sheet } from './Sheet'
import { ConsentCheck, PrivacyDetails } from './Privacy'

const input = 'h-12 rounded-2xl border-[1.5px] border-line bg-bg px-3 text-base font-semibold'

function NameField({ label, hint, value, onChange }: { label: string; hint?: string; value: string; onChange: (v: string) => void }) {
  const id = useId()
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="font-extrabold">{label}</label>
      <input id={id} value={value} onChange={(e) => onChange(e.target.value)} maxLength={30} required autoComplete="off" aria-describedby={hint ? `${id}-hint` : undefined} className={input} />
      {hint && <span id={`${id}-hint`} className="text-xs text-mute">{hint}</span>}
    </div>
  )
}

/** Crear un grupo: su nombre y, si aún no lo has dicho, el tuyo. */
export function CreateGroup({ t, cloud, myName, onCreated, onClose }: { t: Dict; cloud: Cloud; myName: string; onCreated: (id: ID) => void; onClose: () => void }) {
  const [name, setName] = useState('')
  const [me, setMe] = useState(myName)
  const [consent, setConsent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  return (
    <Sheet title={t.createGroup} onClose={onClose} closeLabel={t.close}>
      <form
        className="flex flex-col gap-4"
        onSubmit={async (e) => {
          e.preventDefault()
          if (!name.trim() || !me.trim() || !consent) return
          setBusy(true); setError(false)
          try { await cloud.session(); onCreated(await cloud.createGroup(name.trim(), me.trim())) } catch { setError(true) } finally { setBusy(false) }
        }}
      >
        <NameField label={t.groupName} hint={t.createGroupHint} value={name} onChange={setName} />
        {!myName && <NameField label={t.myName} hint={t.myNameHint} value={me} onChange={setMe} />}
        <ConsentCheck t={t} checked={consent} onChange={setConsent} />
        {error && <p role="alert" className="text-sm font-bold text-accent-ink">{t.error}</p>}
        <button type="submit" disabled={busy || !name.trim() || !me.trim() || !consent} className="h-13 rounded-2xl bg-primary text-base font-extrabold text-on-primary disabled:opacity-50">
          {busy ? t.creating : t.createGroup}
        </button>
        <PrivacyDetails t={t} />
      </form>
    </Sheet>
  )
}

/** Lee el código de invitación de la dirección (#/unirse/<código>). */
export function tokenFromHash(hash: string): string | null {
  const m = /^#\/unirse\/([A-Za-z0-9_=-]+)/.exec(hash)
  return m ? decodeURIComponent(m[1]) : null
}

function Screen({ appName, children }: { appName: string; children: ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col gap-8 px-6 pt-[max(3rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))]">
      <div className="flex items-center gap-2.5"><Logo size={40} /><span className="text-2xl font-black">{appName}</span></div>
      {children}
    </main>
  )
}

/** Pantalla del enlace de invitación: a qué grupo te invitan, tu nombre y «Unirme». */
export function Join({ t, cloud, token, myName, onJoined, onCancel }: { t: Dict; cloud: Cloud; token: string; myName: string; onJoined: (id: ID | null) => void; onCancel: () => void }) {
  const [info, setInfo] = useState<'loading' | 'error' | null | { groupName: string; valid: boolean; alreadyMember: boolean }>('loading')
  const [me, setMe] = useState(myName)
  const [consent, setConsent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState<null | 'removed' | 'error'>(null)

  useEffect(() => {
    let alive = true
    cloud.session().then(() => cloud.inviteInfo(token)).then((r) => { if (alive) setInfo(r) }, () => { if (alive) setInfo('error') })
    return () => { alive = false }
  }, [cloud, token])

  if (info === 'loading') return <Screen appName={t.appName}><p className="font-bold text-mute" role="status">{t.inviteChecking}</p></Screen>
  if (info === 'error' || failed === 'removed') {
    return <Screen appName={t.appName}><p role="alert" className="font-bold">{failed === 'removed' ? t.removedFromGroup : t.error}</p><button type="button" onClick={onCancel} className="h-13 rounded-2xl bg-chip font-extrabold">{t.openApp}</button></Screen>
  }
  if (!info || !info.valid || info.alreadyMember) {
    return (
      <Screen appName={t.appName}>
        <p role="alert" className="text-lg font-bold">{info?.alreadyMember ? t.alreadyIn : t.inviteInvalid}</p>
        <button type="button" onClick={info?.alreadyMember ? () => onJoined(null) : onCancel} className="h-13 rounded-2xl bg-primary font-extrabold text-on-primary">{t.openApp}</button>
      </Screen>
    )
  }
  return (
    <Screen appName={t.appName}>
      <div>
        <h1 className="text-[2rem] leading-[1.1] font-black text-balance">{t.joinTitle(info.groupName)}</h1>
        <p className="mt-3 text-lg text-mute">{t.joinText}</p>
      </div>
      <form
        className="flex flex-col gap-4"
        onSubmit={async (e) => {
          e.preventDefault()
          if (!me.trim() || !consent) return
          setBusy(true); setFailed(null)
          try { onJoined(await cloud.joinGroup(token, me.trim())) } catch (err) {
            // Caducado o anulado mientras tanto, te habían quitado del grupo o un fallo de conexión.
            const code = (err as { code?: string } | null)?.code
            if (code === 'P0002') setInfo(null)
            else setFailed(code === '42501' ? 'removed' : 'error')
          } finally { setBusy(false) }
        }}
      >
        <NameField label={t.myName} hint={t.myNameHint} value={me} onChange={setMe} />
        <ConsentCheck t={t} checked={consent} onChange={setConsent} />
        {failed === 'error' && <p role="alert" className="text-sm font-bold text-accent-ink">{t.error}</p>}
        <button type="submit" disabled={busy || !me.trim() || !consent} className="h-14 rounded-2xl bg-primary text-lg font-extrabold text-on-primary disabled:opacity-50">{busy ? t.joining : t.join}</button>
        <p className="text-sm text-mute">{t.disclaimer}</p>
        <PrivacyDetails t={t} />
      </form>
    </Screen>
  )
}
