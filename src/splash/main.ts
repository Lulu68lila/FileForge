// Startup window, driven by the main process through window.fileforgeSplash.set(...).
// It stays up until the app window has rendered, so there is a single loading screen.
import { startForge } from '../lib/forge'

declare global {
  interface Window {
    fileforgeSplash: { set(status: string, progress?: number): void }
  }
}

const params = new URLSearchParams(location.search)
const version = params.get('v')
const versionEl = document.getElementById('version') as HTMLElement
if (version) versionEl.textContent = `v${version}`

const status = document.getElementById('status') as HTMLElement
const bar = document.querySelector('.bar') as HTMLElement
const fill = document.getElementById('fill') as HTMLElement

window.fileforgeSplash = {
  set(text, progress) {
    status.textContent = text
    const measurable = typeof progress === 'number'
    bar.classList.toggle('on', measurable)
    if (measurable) fill.style.transform = `scaleX(${Math.max(0.02, Math.min(1, progress))})`
  }
}

const canvas = document.querySelector('canvas.forge') as HTMLCanvasElement
const theme = window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
// still=1: the app's own Reduce motion setting (the OS setting is checked by startForge).
startForge(canvas, { width: 248, height: 230, theme, cell: 4, reveal: true, still: params.get('still') === '1' })
