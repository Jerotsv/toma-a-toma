// El grupo: quién está, invitar con un enlace, administradores, salir y borrar.
import { useState } from 'react'
import { useApp } from '../app-context'
import { isAdmin, isMe } from '../data/store'
import type { ID } from '../domain/types'
import { Sheet } from './Sheet'
import { GroupNotifySection } from './Notifications'

/** Dirección del enlace de invitación: la app con #/unirse/<código> (funciona en GitHub Pages). */
export function inviteUrl(token: string, base = `${location.origin}${location.pathname}`) {
  return `${base}#/unirse/${encodeURIComponent(token)}`
}

/** Una acción que hay que confirmar: el texto, el botón, lo que hace y qué pasa después (p. ej. cerrar). */
type Confirm = null | { text: string; ok: string; run: () => Promise<void>; after?: () => void }

export function GroupSheet({ groupId, onClose, onLeft }: { groupId: ID; onClose: () => void; onLeft: () => void }) {
  const { t, data, cloud, reload, notify } = useApp()
  const [link, setLink] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState<Confirm>(null)
  const group = data.groups.find((g) => g.id === groupId)
  if (!group || !cloud) return null
  const admin = isAdmin(data, groupId)
  const members = data.members.filter((m) => m.groupId === groupId)
  // Con un solo admin, si pierde el móvil nadie puede volver a invitarle: se sugiere nombrar a otro.
  const onlyAdmin = admin && members.length > 1 && members.filter((m) => m.admin).length === 1

  async function run(fn: () => Promise<unknown>, after?: () => void) {
    setBusy(true)
    try { await fn(); await reload(); after?.() } catch { notify(t.error) } finally { setBusy(false); setConfirm(null) }
  }

  async function invite() {
    setBusy(true)
    try { setLink(inviteUrl(await cloud!.createInvite(groupId))) } catch { notify(t.error) } finally { setBusy(false) }
  }

  async function copy(url: string) {
    try { await navigator.clipboard.writeText(url); notify(t.copied) } catch { notify(t.error) }
  }

  const btn = 'h-12 rounded-2xl font-extrabold disabled:opacity-50'
  return (
    <Sheet title={t.groupOf(group.name)} onClose={onClose} closeLabel={t.close}>
      <section aria-labelledby="members" className="mb-5">
        <h3 id="members" className="mb-2 text-sm font-extrabold text-mute">{t.members}</h3>
        <ul className="flex flex-col divide-y divide-line">
          {members.map((m) => {
            const me = isMe(data, m)
            return (
              <li key={m.userId ?? m.name} className="flex flex-wrap items-center gap-x-2 gap-y-1.5 py-2.5">
                <span className="min-w-0 flex-1 font-bold">
                  {m.name}
                  {me && <span className="ml-1.5 text-sm font-semibold text-mute">({t.you})</span>}
                  {m.admin && <span className="ml-2 rounded-full bg-chip px-2 py-0.5 text-xs font-extrabold">{t.admin}</span>}
                </span>
                {admin && !me && m.userId && (
                  <span className="flex gap-1.5">
                    <button type="button" disabled={busy} onClick={() => run(() => cloud.setAdmin(groupId, m.userId!, !m.admin))} className="rounded-xl bg-chip px-3 py-1.5 text-sm font-extrabold">
                      {m.admin ? t.removeAdmin : t.makeAdmin}
                    </button>
                    <button type="button" disabled={busy} onClick={() => setConfirm({ text: t.removeConfirm(m.name), ok: t.removeMember, run: () => cloud.removeMember(groupId, m.userId!), after: () => notify(t.removed(m.name)) })} className="rounded-xl px-3 py-1.5 text-sm font-extrabold text-accent-ink hover:bg-accent-soft">
                      {t.removeMember}
                    </button>
                  </span>
                )}
              </li>
            )
          })}
        </ul>
        {onlyAdmin && <p className="mt-2 rounded-2xl bg-chip p-3 text-sm font-semibold">{t.secondAdmin}</p>}
        <details className="mt-2 text-sm">
          <summary className="cursor-pointer py-1.5 font-extrabold text-mute">{t.lostPhone}</summary>
          <ol className="ml-5 list-decimal space-y-1 text-mute">
            {t.lostPhoneSteps.map((s) => <li key={s}>{s}</li>)}
          </ol>
        </details>
      </section>

      <GroupNotifySection groupId={groupId} />

      {admin && (
        <section aria-labelledby="invite" className="mb-5 flex flex-col gap-2">
          <h3 id="invite" className="text-sm font-extrabold text-mute">{t.invite}</h3>
          <p className="text-sm text-mute">{t.inviteText}</p>
          {link ? (
            <>
              <input readOnly value={link} aria-label={t.invite} onFocus={(e) => e.currentTarget.select()} className="h-12 rounded-2xl border-[1.5px] border-line bg-bg px-3 text-sm font-semibold" />
              <div className="flex gap-2">
                <button type="button" onClick={() => copy(link)} className={`${btn} flex-1 bg-primary text-on-primary`}>{t.copy}</button>
                {typeof navigator.share === 'function' && (
                  <button type="button" onClick={() => navigator.share({ title: t.appName, text: t.shareText(group.name), url: link }).catch(() => {})} className={`${btn} flex-1 bg-chip`}>{t.share}</button>
                )}
              </div>
            </>
          ) : (
            <button type="button" disabled={busy} onClick={invite} className={`${btn} bg-primary text-on-primary`}>{t.invite}</button>
          )}
          <button type="button" disabled={busy} onClick={() => run(() => cloud.revokeInvites(groupId), () => { setLink(null); notify(t.revoked) })} className={`${btn} bg-chip`}>{t.revoke}</button>
        </section>
      )}

      {confirm ? (
        <div role="alert" className="flex flex-col gap-2 rounded-2xl bg-accent-soft p-3">
          <p className="text-sm font-bold text-accent-ink">{confirm.text}</p>
          <div className="flex gap-2">
            <button type="button" onClick={() => setConfirm(null)} className={`${btn} flex-1 bg-card`}>{t.cancel}</button>
            <button type="button" disabled={busy} onClick={() => run(confirm.run, confirm.after)} className={`${btn} flex-1 bg-accent text-on-accent`}>{confirm.ok}</button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-1">
          <button type="button" onClick={() => setConfirm({ text: t.leaveConfirm, ok: t.leave, run: () => cloud.leaveGroup(groupId), after: onLeft })} className={`${btn} text-accent-ink hover:bg-accent-soft`}>{t.leave}</button>
          {admin && (
            <button type="button" onClick={() => setConfirm({ text: t.deleteConfirm(group.name), ok: t.deleteGroup, run: () => cloud.deleteGroup(groupId), after: onLeft })} className={`${btn} text-accent-ink hover:bg-accent-soft`}>{t.deleteGroup}</button>
          )}
        </div>
      )}
    </Sheet>
  )
}
