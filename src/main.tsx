import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import App from './App'
import { updateReady } from './update'
import './index.css'

const updateSW = registerSW({ immediate: true, onNeedRefresh: () => updateReady(() => void updateSW(true)) })

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
