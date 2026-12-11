import { useState } from 'react'
import { useApp } from '../app-context'
import type { Lang } from '../i18n'
import type { Theme } from '../hooks/useTheme'
import { Sheet } from './Sheet'
import { NotifySettings } from './Notifications'
import { PrivacyDetails } from './Privacy'
import { forgetPushHere } from '../data/push'

interface Props {
  onClose: () => void
  lang: Lang
  setLang: (l: Lang) => void
  theme: Theme
  setTheme: (t: Theme) => void
  /** Solo en la demo. */
  onReset?: () => void
  /** Después de «Borrar mis datos»: empezar de cero en este móvil. */
  afterDelete?: () => void
}

const startOver = () => { localStorage.clear(); location.reload() }

function Options<T extends string>({ legend, value, options, onChange }: { legend: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <fieldset>
      <legend className="mb-1.5 font-extrabold">{legend}</legend>
      <div className="flex gap-1.5">
        {options.map(([v, label]) => (
          <label key={v} className={`flex h-11 flex-1 cursor-pointer items-center justify-center rounded-2xl text-sm font-extrabold has-focus-visible:outline-3 has-focus-visible:outline-brand ${value === v ? 'bg-primary text-on-primary' : 'bg-chip'}`}>
            <input type="radio" name={legend} className="sr-only" checked={value === v} onChange={() => onChange(v)} />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  )
}

export function Settings({ onClose, lang, setLang, theme, setTheme, onReset, afterDelete = startOver }: Props) {
  const { t, data, dispatch, notify, cloud } = useApp()
  const [name, setName] = useState(data.me)
  const [confirmReset, setConfirmReset] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)

  async function deleteMyData() {
    if (!cloud) return
    setDeleting(true)
    try {
      await cloud.deleteMyData()
      await forgetPushHere().catch(() => {})
      notify(t.deleteMyDataDone)
      afterDelete()
    } catch {
      notify(t.error)
      setDeleting(false)
      setConfirmDelete(false)
    }
  }

  return (
    <Sheet title={t.settings} onClose={onClose} closeLabel={t.close}>
      <div className="flex flex-col gap-5">
        <form onSubmit={(e) => { e.preventDefault(); dispatch({ type: 'setMe', name }); notify(t.saved) }} className="flex flex-col gap-1">
          <label htmlFor="me" className="font-extrabold">{t.yourName}</label>
          <div className="flex gap-2">
            <input id="me" value={name} onChange={(e) => setName(e.target.value)} maxLength={30} autoComplete="nickname" className="h-12 min-w-0 flex-1 rounded-2xl border-[1.5px] border-line bg-bg px-3 font-semibold" />
            <button type="submit" disabled={!name.trim() || name.trim() === data.me} className="h-12 rounded-2xl bg-primary px-4 font-extrabold text-on-primary disabled:opacity-40">{t.save}</button>
          </div>
        </form>
        <Options legend={t.language} value={lang} options={[['es', 'Español'], ['en', 'English']]} onChange={setLang} />
        <div>
          <Options legend={t.theme} value={theme} options={[['auto', t.themes.auto], ['light', t.themes.light], ['dark', t.themes.dark]]} onChange={setTheme} />
          <p className="mt-1.5 text-xs text-mute">{t.themeHint}</p>
        </div>
        <NotifySettings lang={lang} />
        <div>
          <h3 className="font-extrabold">{t.privacyTitle}</h3>
          <p className="mt-1 text-sm text-mute">{t.privacy}</p>
          <PrivacyDetails t={t} />
        </div>
        <p className="text-sm text-mute">{t.disclaimer}</p>
        {!cloud ? null : confirmDelete ? (
          <div role="alert" className="flex flex-col gap-2 rounded-2xl bg-accent-soft p-3">
            <p className="text-sm font-bold text-accent-ink">{t.deleteMyDataConfirm}</p>
            <div className="flex gap-2">
              <button type="button" onClick={() => setConfirmDelete(false)} className="h-11 flex-1 rounded-2xl bg-card font-extrabold">{t.cancel}</button>
              <button type="button" disabled={deleting} onClick={() => void deleteMyData()} className="h-11 flex-1 rounded-2xl bg-accent font-extrabold text-on-accent disabled:opacity-50">{t.deleteMyData}</button>
            </div>
          </div>
        ) : (
          <button type="button" onClick={() => setConfirmDelete(true)} className="h-11 rounded-2xl font-bold text-accent-ink hover:bg-accent-soft">{t.deleteMyData}</button>
        )}
        {!onReset ? null : confirmReset ? (
          <div className="flex flex-col gap-2 rounded-2xl bg-accent-soft p-3">
            <p className="text-sm font-bold text-accent-ink">{t.resetConfirm}</p>
            <div className="flex gap-2">
              <button type="button" onClick={() => setConfirmReset(false)} className="h-11 flex-1 rounded-2xl bg-card font-extrabold">{t.cancel}</button>
              <button type="button" onClick={onReset} className="h-11 flex-1 rounded-2xl bg-accent font-extrabold text-on-accent">{t.resetDemo}</button>
            </div>
          </div>
        ) : (
          <button type="button" onClick={() => setConfirmReset(true)} className="h-11 rounded-2xl font-bold text-accent-ink hover:bg-accent-soft">{t.resetDemo}</button>
        )}
      </div>
    </Sheet>
  )
}
