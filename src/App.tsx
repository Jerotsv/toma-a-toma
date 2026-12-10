import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AppContext, type AppApi } from './app-context'
import { isData, newId, prune, reduce, type Action } from './data/store'
import { sampleData } from './data/sample'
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

/** Tiempo para deshacer una toma. */
export const UNDO_MS = 10_000

const dataCodec: Codec<Data | null> = {
  read: (raw) => { try { const v = JSON.parse(raw); return isData(v) ? v : null } catch { return null } },
  write: (v) => JSON.stringify(v),
}

type Panel = null | { kind: 'medicine'; id: ID } | { kind: 'add' } | { kind: 'history' } | { kind: 'settings' }
interface Confirm { title: string; text: string; ok: string; onOk: () => void }
interface Toast { text: string; doseId?: ID }

function Welcome({ lang, onStart }: { lang: Lang; onStart: () => void }) {
  const t = dicts[lang]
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
        <button type="button" onClick={onStart} className="h-14 rounded-2xl bg-primary text-lg font-extrabold text-on-primary">{t.tryDemo}</button>
        <p className="text-sm text-mute">{t.demoNote}</p>
        <p className="text-sm text-mute">{t.disclaimer}</p>
      </div>
    </main>
  )
}

export default function App() {
  const [stored, setStored] = useStoredState<Data | null>('toma.data', null, dataCodec)
  const [lang, setLang] = useStoredState<Lang>('toma.lang', initialLang())
  const [theme, setTheme] = useStoredState<Theme>('toma.theme', 'auto')
  const [tab, setTab] = useState<'now' | ID>('now')
  const [panel, setPanel] = useState<Panel>(null)
  const [confirm, setConfirm] = useState<Confirm | null>(null)
  const [toast, setToast] = useState<Toast | null>(null)
  const now = useNow()
  const t = dicts[lang]
  useTheme(theme)
  useEffect(() => { document.documentElement.lang = lang }, [lang])

  // El historial se guarda 12 meses: lo anterior se borra al abrir la app.
  useEffect(() => { setStored((d) => (d ? prune(d, new Date()) : d)) }, [setStored])

  const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const showToast = useCallback((next: Toast) => {
    clearTimeout(toastTimer.current)
    setToast(next)
    toastTimer.current = setTimeout(() => setToast(null), UNDO_MS)
  }, [])
  useEffect(() => () => clearTimeout(toastTimer.current), [])

  const dispatch = useCallback((a: Action) => setStored((d) => (d ? reduce(d, a) : d)), [setStored])

  const give = useCallback((medicineId: ID, at?: Date) => {
    const data = stored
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
    const recent = recentByOther(status, data.me, real)
    if (recent) {
      const mins = Math.floor((real.getTime() - new Date(recent.at).getTime()) / 60_000)
      setConfirm({ title: t.recentTitle(recent.by, mins), text: t.recentText, ok: t.giveAnyway, onOk: () => { setConfirm(null); checkEarly() } })
      return
    }
    checkEarly()
  }, [stored, dispatch, showToast, t])

  const api = useMemo<AppApi | null>(
    () => (stored ? { t, data: stored, now, dispatch, give, openMedicine: (id) => setPanel({ kind: 'medicine', id }) } : null),
    [t, stored, now, dispatch, give],
  )

  if (!api) return <Welcome lang={lang} onStart={() => setStored(sampleData(new Date()))} />

  const data = api.data
  const group = data.groups.find((g) => g.id === tab)
  const tabs: [string, string][] = [['now', t.now], ...data.groups.map((g): [string, string] => [g.id, g.name])]
  const close = () => setPanel(null)

  return (
    <AppContext.Provider value={api}>
      {/* Con una ventana abierta, el fondo no se puede tocar ni lo lee el lector de pantalla. */}
      <div className="mx-auto flex min-h-dvh max-w-lg flex-col" {...(panel || confirm ? { inert: "" } : {})}>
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

        <nav aria-label={t.nav} className="flex gap-1.5 overflow-x-auto px-5 pt-2.5 pb-3.5">
          {tabs.map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-current={tab === id ? 'page' : undefined}
              onClick={() => setTab(id)}
              className={`shrink-0 rounded-xl px-3.5 py-2 text-sm font-extrabold ${tab === id ? 'bg-primary text-on-primary' : 'bg-chip'}`}
            >
              {label}
            </button>
          ))}
        </nav>

        <main className="flex-1 px-4 pb-28">
          <h2 className="sr-only">{group ? group.name : t.now}</h2>
          {group ? <Pillbox groupId={group.id} /> : <NowView />}
        </main>

        {group && (
          <footer className="fixed inset-x-0 bottom-0 z-10 mx-auto flex max-w-lg gap-2 bg-gradient-to-t from-bg from-70% to-transparent px-4 pt-6 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
            <button type="button" onClick={() => setPanel({ kind: 'add' })} className="h-13 flex-1 rounded-2xl bg-primary text-base font-extrabold text-on-primary">+ {t.addMedicine}</button>
            <button type="button" onClick={() => setPanel({ kind: 'history' })} className="h-13 rounded-2xl bg-chip px-5 font-extrabold">{t.history}</button>
          </footer>
        )}
      </div>

      {panel?.kind === 'medicine' && <MedicineSheet medicineId={panel.id} onClose={close} />}
      {panel?.kind === 'add' && group && <AddMedicine groupId={group.id} onClose={close} />}
      {panel?.kind === 'history' && group && <History groupId={group.id} onClose={close} />}
      {panel?.kind === 'settings' && (
        <Settings
          onClose={close}
          lang={lang}
          setLang={setLang}
          theme={theme}
          setTheme={setTheme}
          onReset={() => { setPanel(null); setTab('now'); setStored(null) }}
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
