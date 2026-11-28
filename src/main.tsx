import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles/globals.css'
import { App } from './App'
import { useSettings } from './stores/settings'
import { useJobs } from './stores/jobs'
import { useHistory } from './stores/ui'
import { useUpdates } from './stores/updates'

function hideSplash(): void {
  const splash = document.getElementById('splash')
  if (!splash) return
  splash.classList.add('hidden')
  window.setTimeout(() => splash.remove(), 320)
}

async function bootstrap(): Promise<void> {
  useJobs.getState().init()
  await Promise.all([useSettings.getState().init(), useHistory.getState().init(), useUpdates.getState().init()])
  createRoot(document.getElementById('root') as HTMLElement).render(
    <StrictMode>
      <App />
    </StrictMode>
  )
  requestAnimationFrame(() => requestAnimationFrame(hideSplash))
}

bootstrap().catch((error: unknown) => {
  const splash = document.querySelector('.splash-name')
  if (splash) splash.textContent = `FileForge could not start: ${error instanceof Error ? error.message : String(error)}`
})
