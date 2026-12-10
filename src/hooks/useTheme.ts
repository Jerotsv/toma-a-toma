import { useEffect } from 'react'

export type Theme = 'auto' | 'light' | 'dark'

/** Pone data-theme="light|dark" en <html>. En automático sigue al sistema (y cambia si el sistema cambia). */
export function useTheme(theme: Theme) {
  useEffect(() => {
    const mq = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null
    const apply = () => {
      const dark = theme === 'dark' || (theme === 'auto' && !!mq?.matches)
      document.documentElement.dataset.theme = dark ? 'dark' : 'light'
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#10201e' : '#e1f1ee')
    }
    apply()
    mq?.addEventListener?.('change', apply)
    return () => mq?.removeEventListener?.('change', apply)
  }, [theme])
}
