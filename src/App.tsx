import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AppContext, type AppApi } from './app-context'
import { isData, newId, prune, reduce, type Action } from './data/store'
import { sampleData } from './data/sample'
import { cloud as defaultCloud } from './data/supabase'
import type { Cloud } from './data/cloud'
import { syncPush } from './data/push'
import { useCloud } from './data/useCloud'
import { isTooEarly, recentByOther, statusOf } from './domain/schedule'
import type { Data, ID } from './domain/types'
import { dicts, initialLang, type Lang } from './i18n'
import { useStoredState, type Codec } from './hooks/useStoredState'
import { useNow } from './hooks/useNow'
import { useTheme, type Theme } from './hooks/useTheme'
import { Gear, Logo } from './components/Icons'
import { NowView } from './components/NowView'
import { Pillbox } from './components/Pillbox'
import { MedicineSheet } from './components/MedicineSheet'
import { AddMedicine } from './components/AddMedicine'
import { History } from './components/History'
import { Settings } from './components/Settings'
import { Sheet } from './components/Sheet'
import { GroupSheet } from './components/GroupSheet'
import { CreateGroup, Join, tokenFromHash } from './components/Onboarding'
import { PrivacyDetails } from './components/Privacy'
import { useUpdate } from './update'

/** Tiempo para deshacer una toma. */
export const UNDO_MS = 10_000

const dataCodec: Codec<Data | null> = {
  read: (raw) => { try { const v = JSON.parse(raw); return isData(v) ? v : null } catch { return null } },
  write: (v) => JSON.stringify(v),
}

/** Demo: la familia de ejemplo, solo en este móvil. Grupos: los reales, en Supabase. */
type Mode = 'demo' | 'cloud' | null
type Panel = null | { kind: 'medicine'; id: ID } | { kind: 'add' } | { kind: 'history' } | { kind: 'settings' } | { kind: 'group' } | { kind: 'create' }
interface Confirm { title: string; text: string; ok: string; onOk: () => void }
interface Toast { text: string; doseId?: ID }

function Welcome({ t, onDemo, onCreate }: { t: (typeof dicts)[Lang]; onDemo: () => void; onCreate?: () => void }) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-between gap-8 px-6 pt-[max(3rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))]">
      <div className="flex items-center gap-2.5">
        <Logo size={40} />
        <span className="text-2xl font-black">{t.appName}</span>
      </div>
      <div>
        <h1 className="text-[2rem] leading-[1.1] font-black text-balance">{t.welcomeTitle}</h1>
        <p className="mt-4 text-lg text-mute">{t.welcomeText}</p>
      </div>
      <div className="flex flex-col gap-3">
        {onCreate && <button type="button" onClick={onCreate} className="h-14 rounded-2xl bg-primary text-lg font-extrabold text-on-primary">{t.createGroup}</button>}
        <button type="button" onClick={onDemo} className={`h-14 rounded-2xl text-lg font-extrabold ${onCreate ? 'bg-chip' : 'bg-primary text-on-primary'}`}>{t.tryDemo}</button>
        <p className="text-sm text-mute">{onCreate ? t.noGroupsText : t.demoNote}</p>
        <p className="text-sm text-mute">{t.disclaimer}</p>
        <PrivacyDetails t={t} />
      </div>
    </main>
  )
}

export default function App({ cloud = defaultCloud }: { cloud?: Cloud | null }) {
  const [mode, setMode] = useStoredState<Mode>('toma.mode', null)
  const [demo, setDemo] = useStoredState<Data | null>('toma.data', null, dataCodec)
  const [lang, setLang] = useStoredState<Lang>('toma.lang', initialLang())
  const [theme, setTheme] = useStoredState<Theme>('toma.theme', 'auto')
  const [tab, setTab] = useState<'now' | ID>('now')
  const [panel, setPanel] = useState<Panel>(null)
  const [confirm, setConfirm] = useState<Confirm | null>(null)
  const [toast, setToast] = useState<Toast | null>(null)
  const [invite, setInvite] = useState(() => tokenFromHash(location.hash))
  // Un enlace de invitación abierto con la app ya abierta en esta pestaña (solo cambia el «#»).
  useEffect(() => {
    const onHash = () => { const token = tokenFromHash(location.hash); if (token) setInvite(token) }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])
  const now = useNow()
  const update = useUpdate()
  const t = dicts[lang]
  useTheme(theme)
  useEffect(() => { document.documentElement.lang = lang }, [lang])

  // Los datos antiguos de la demo (de antes de que hubiera grupos reales) siguen abriéndose.
  const activeMode: Mode = mode ?? (demo ? 'demo' : null)

  // El historial se guarda 12 meses: lo anterior se borra al abrir la app (en los grupos, lo hace el servidor).
  useEffect(() => { setDemo((d) => (d ? prune(d, new Date()) : d)) }, [setDemo])

  const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const showToast = useCallback((next: Toast) => {
    clearTimeout(toastTimer.current)
    setToast(next)
    toastTimer.current = setTimeout(() => setToast(null), UNDO_MS)
  }, [])
  useEffect(() => () => clearTimeout(toastTimer.current), [])
  const notify = useCallback((text: string) => showToast({ text }), [showToast])

  const remote = useCloud(activeMode === 'cloud' ? cloud : null, {
    onJoined: (name, group) => notify(t.joined(name, group)),
    onRejected: () => notify(t.rejected),
  })

  const data = activeMode === 'cloud' ? remote.data : activeMode === 'demo' ? demo : null
  // Si este móvil ya tenía los avisos, el servidor se entera de su idioma y de la sesión actual.
  const loaded = !!data
  useEffect(() => {
    if (activeMode === 'cloud' && loaded && cloud?.avisos) syncPush(cloud.avisos, lang).catch(() => {})
  }, [activeMode, loaded, cloud, lang])
  const { dispatch: remoteDispatch, reload } = remote
  const dispatch = useCallback(
    (a: Action) => (activeMode === 'cloud' ? remoteDispatch(a) : setDemo((d) => (d ? reduce(d, a) : d))),
    [activeMode, remoteDispatch, setDemo],
  )

  const give = useCallback((medicineId: ID, at?: Date) => {
    if (!data) return
    const med = data.medicines.find((m) => m.id === medicineId)
    const patient = data.patients.find((p) => p.id === med?.patientId)
    if (!med || !patient) return
    const real = new Date()
    const when = at ?? real
    const status = statusOf(med, data.doses, real)

    const commit = (early: boolean) => {
      const dose = {
        id: newId(), medicineId, at: when.toISOString(), by: data.me,
        ...(data.meId ? { byId: data.meId } : {}),
        ...(early ? { early } : {}),
        ...(real.getTime() - when.getTime() > 2 * 60_000 ? { loggedAt: real.toISOString() } : {}),
      }
      dispatch({ type: 'give', dose })
      setConfirm(null)
      showToast({ text: t.given(med.name, patient.name), doseId: dose.id })
    }
    // Una toma apuntada a una hora pasada no pasa por los avisos: ya se dio.
    if (at) return commit(false)
    const checkEarly = () => {
      if (!isTooEarly(med, status, when) || !status.nextAt) return commit(false)
      setConfirm({ title: t.tooEarlyTitle, text: t.tooEarlyText(t.clock(status.nextAt)), ok: t.giveAnyway, onOk: () => commit(true) })
    }
    const recent = recentByOther(status, (d) => (d.byId && data.meId ? d.byId === data.meId : d.by === data.me), real)
    if (recent) {
      // Con los relojes de dos móviles algo desajustados, «hace -1 minutos» se queda en «hace 0».
      const mins = Math.max(0, Math.floor((real.getTime() - new Date(recent.at).getTime()) / 60_000))
      setConfirm({ title: t.recentTitle(recent.by, mins), text: t.recentText, ok: t.giveAnyway, onOk: () => { setConfirm(null); checkEarly() } })
      return
    }
    checkEarly()
  }, [data, dispatch, showToast, t])

  const api = useMemo<AppApi | null>(
    () => (data ? {
      t, data, now, dispatch, give, notify,
      openMedicine: (id) => setPanel({ kind: 'medicine', id }),
      cloud: activeMode === 'cloud' ? cloud : null,
      reload,
    } : null),
    [t, data, now, dispatch, give, notify, activeMode, cloud, reload],
  )

  const close = () => setPanel(null)
  const startCloud = (groupId: ID | null) => {
    setMode('cloud')
    setPanel(null)
    if (groupId) setTab(groupId)
    void reload()
  }
  const createSheet = cloud && panel?.kind === 'create' && (
    <CreateGroup t={t} cloud={cloud} myName={activeMode === 'cloud' ? data?.me ?? '' : ''} onCreated={startCloud} onClose={close} />
  )

  // Enlace de invitación (#/unirse/…): antes que nada.
  if (invite && cloud) {
    const done = (groupId: ID | null) => { history.replaceState(null, '', location.pathname); setInvite(null); startCloud(groupId) }
    return <Join key={invite} t={t} cloud={cloud} token={invite} myName={activeMode === 'cloud' ? data?.me ?? '' : ''} onJoined={done} onCancel={() => { history.replaceState(null, '', location.pathname); setInvite(null) }} />
  }

  // Grupos reales: cargando por primera vez (o sin poder cargar: sin conexión o con un fallo del servidor).
  if (activeMode === 'cloud' && !data) {
    const failed = remote.sync === 'offline' || remote.sync === 'error'
    return (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-5 px-6 text-center">
        <p role={failed ? 'alert' : 'status'} className="flex items-center gap-2 font-bold text-mute">
          <Logo /> {!failed ? t.loading : remote.sync === 'offline' ? t.offlineFirst : t.loadError}
        </p>
        {failed && (
          <div className="flex w-full flex-col gap-2">
            <button type="button" onClick={() => void reload()} className="h-13 rounded-2xl bg-primary font-extrabold text-on-primary">{t.retry}</button>
            <button type="button" onClick={() => setMode(null)} className="h-12 rounded-2xl bg-chip font-extrabold">{t.backToStart}</button>
          </div>
        )}
      </main>
    )
  }

  if (!api) {
    return (
      <>
        <Welcome t={t} onDemo={() => { setDemo(sampleData(new Date())); setMode('demo') }} onCreate={cloud ? () => setPanel({ kind: 'create' }) : undefined} />
        {createSheet}
      </>
    )
  }

  // Si el grupo de la pestaña ya no está (has salido, te han quitado o lo han borrado), se ve «Ahora».
  const group = api.data.groups.find((g) => g.id === tab)
  const current = group ? group.id : 'now'
  const tabs: [string, string][] = [['now', t.now], ...api.data.groups.map((g): [string, string] => [g.id, g.name])]
  const noGroups = activeMode === 'cloud' && api.data.groups.length === 0
  const syncText = activeMode === 'cloud' ? (remote.sync === 'offline' ? t.offline : remote.sync === 'error' ? t.error : remote.pending > 0 ? t.saving : null) : null

  return (
    <AppContext.Provider value={api}>
      {/* Con una ventana abierta, el fondo no se puede tocar ni lo lee el lector de pantalla. */}
      <div className="mx-auto flex min-h-dvh max-w-lg flex-col" {...(panel || confirm ? { inert: '' } : {})}>
        <header className="flex items-center justify-between gap-3 px-5 pt-[max(1.25rem,env(safe-area-inset-top))] pb-1">
          <div className="flex items-center gap-2.5">
            <Logo />
            <h1 className="text-xl font-black tracking-tight">{t.appName}</h1>
          </div>
          <div className="flex items-center gap-1">
            <p className="text-sm font-bold text-mute"><time dateTime={now.toISOString()}>{t.today(now)} {t.clock(now)}</time></p>
            <button type="button" onClick={() => setPanel({ kind: 'settings' })} aria-label={t.settings} className="grid size-11 place-items-center rounded-full text-mute hover:bg-chip">
              <Gear />
            </button>
          </div>
        </header>
        {syncText && <p role="status" className="mx-5 rounded-xl bg-chip px-3 py-1.5 text-sm font-bold text-mute">{syncText}</p>}
        {update && (
          <p role="status" className="mx-5 mt-1.5 flex items-center justify-between gap-3 rounded-xl bg-chip py-1.5 pr-1.5 pl-3 text-sm font-bold">
            {t.updateReady}
            <button type="button" onClick={update} className="rounded-lg bg-primary px-3 py-1.5 font-extrabold text-on-primary">{t.update}</button>
          </p>
        )}

        <nav aria-label={t.nav} className="flex gap-1.5 overflow-x-auto px-5 pt-2.5 pb-3.5">
          {tabs.map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-current={current === id ? 'page' : undefined}
              onClick={() => setTab(id)}
              className={`shrink-0 rounded-xl px-3.5 py-2 text-sm font-extrabold ${current === id ? 'bg-primary text-on-primary' : 'bg-chip'}`}
            >
              {label}
            </button>
          ))}
          {api.cloud && (
            <button type="button" onClick={() => setPanel({ kind: 'create' })} aria-label={t.newGroup} className="shrink-0 rounded-xl border-[1.5px] border-dashed border-line px-3.5 py-2 text-sm font-extrabold text-mute">
              +
            </button>
          )}
        </nav>

        <main className="flex-1 px-4 pb-28">
          <h2 className="sr-only">{group ? group.name : t.now}</h2>
          {noGroups ? (
            <div className="rounded-[18px] bg-card p-5">
              <p className="text-lg font-black">{t.noGroupsTitle}</p>
              <p className="mt-1 text-mute">{t.noGroupsText}</p>
              <button type="button" onClick={() => setPanel({ kind: 'create' })} className="mt-4 h-12 w-full rounded-2xl bg-primary font-extrabold text-on-primary">{t.createGroup}</button>
            </div>
          ) : group ? <Pillbox groupId={group.id} /> : <NowView />}
        </main>

        {group && (
          <footer className="fixed inset-x-0 bottom-0 z-10 mx-auto flex max-w-lg gap-2 bg-gradient-to-t from-bg from-70% to-transparent px-4 pt-6 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
            <button type="button" onClick={() => setPanel({ kind: 'add' })} className="h-13 flex-1 rounded-2xl bg-primary text-base font-extrabold text-on-primary">+ {t.addMedicine}</button>
            <button type="button" onClick={() => setPanel({ kind: 'history' })} className="h-13 rounded-2xl bg-chip px-4 font-extrabold">{t.history}</button>
            {api.cloud && <button type="button" onClick={() => setPanel({ kind: 'group' })} className="h-13 rounded-2xl bg-chip px-4 font-extrabold">{t.group}</button>}
          </footer>
        )}
      </div>

      {panel?.kind === 'medicine' && <MedicineSheet medicineId={panel.id} onClose={close} />}
      {panel?.kind === 'add' && group && <AddMedicine groupId={group.id} onClose={close} />}
      {panel?.kind === 'history' && group && <History groupId={group.id} onClose={close} />}
      {panel?.kind === 'group' && group && <GroupSheet groupId={group.id} onClose={close} onLeft={() => { setPanel(null); setTab('now') }} />}
      {createSheet}
      {panel?.kind === 'settings' && (
        <Settings
          onClose={close}
          lang={lang}
          setLang={setLang}
          theme={theme}
          setTheme={setTheme}
          onReset={activeMode === 'demo' ? () => { setPanel(null); setTab('now'); setDemo(null); setMode(null) } : undefined}
        />
      )}

      {confirm && (
        <Sheet title={confirm.title} onClose={() => setConfirm(null)} closeLabel={t.close} role="alertdialog">
          <p className="mb-4 text-mute">{confirm.text}</p>
          <div className="flex gap-2">
            <button type="button" onClick={() => setConfirm(null)} className="h-12 flex-1 rounded-2xl bg-chip font-extrabold">{t.cancel}</button>
            <button type="button" onClick={confirm.onOk} className="h-12 flex-1 rounded-2xl bg-accent font-extrabold text-on-accent">{confirm.ok}</button>
          </div>
        </Sheet>
      )}

      {/* Con una ventana abierta, el aviso sube arriba para no tapar sus botones. */}
      <div aria-live="polite" className={`pointer-events-none fixed inset-x-0 z-50 flex justify-center px-4 ${panel || confirm ? 'top-[max(1rem,env(safe-area-inset-top))]' : 'bottom-24'}`}>
        {toast && (
          <div className="pointer-events-auto flex items-center gap-3 rounded-2xl bg-primary py-2 pr-2 pl-4 font-bold text-on-primary shadow-lg">
            <span>{toast.text}</span>
            {toast.doseId && (
              <button
                type="button"
                onClick={() => { dispatch({ type: 'undo', doseId: toast.doseId! }); showToast({ text: t.undone }) }}
                className="rounded-xl bg-accent px-3 py-2 font-extrabold text-on-accent"
              >
                {t.undo}
              </button>
            )}
          </div>
        )}
      </div>
    </AppContext.Provider>
  )
}
