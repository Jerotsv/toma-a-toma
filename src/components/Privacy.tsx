// La política de privacidad (RGPD art. 13) y la casilla de consentimiento para los datos de salud (art. 9.2.a).
// No usan useApp: salen también antes de tener datos (bienvenida, crear un grupo, unirse).
import { useId } from 'react'
import type { Dict } from '../i18n'

/** La política entera, plegada: se abre con un toque. */
export function PrivacyDetails({ t }: { t: Dict }) {
  return (
    <details className="text-sm">
      <summary className="cursor-pointer py-1.5 font-extrabold text-mute">{t.privacyRead}</summary>
      <div className="flex flex-col gap-2 pt-1 text-mute">
        {t.privacySections.map(([h, p]) => (
          <p key={h}><strong className="font-extrabold">{h}.</strong> {p}</p>
        ))}
        <p>{t.privacyUpdated}</p>
      </div>
    </details>
  )
}

/** Sin marcarla no se puede crear un grupo ni unirse a uno. */
export function ConsentCheck({ t, checked, onChange }: { t: Dict; checked: boolean; onChange: (v: boolean) => void }) {
  const id = useId()
  return (
    <div className="flex items-start gap-2.5">
      <input id={id} type="checkbox" required checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 size-5 shrink-0 accent-brand" />
      <label htmlFor={id} className="text-sm">{t.consent}</label>
    </div>
  )
}
