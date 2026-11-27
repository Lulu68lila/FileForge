// Developer helper: launches the built app in an isolated profile and captures
// screenshots of the given routes. Usage: node scripts/snap.mjs <outDir> [route...]
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron as electron } from 'playwright-core'

const [, , outDir = 'snaps', ...routes] = process.argv
const theme = process.env.SNAP_THEME ?? 'dark'
const root = resolve(import.meta.dirname, '..')
const userData = await mkdtemp(join(tmpdir(), 'fileforge-snap-'))
await writeFile(
  join(userData, 'settings.json'),
  JSON.stringify({ version: 1, onboardingCompleted: process.env.SNAP_ONBOARDING !== '1', theme, windowMaterial: 'solid' })
)
await mkdir(outDir, { recursive: true })

const app = await electron.launch({
  executablePath: process.env.SNAP_EXE || undefined,
  args: process.env.SNAP_EXE ? [] : [join(root, 'out/main/index.js')],
  env: { ...process.env, FILEFORGE_USER_DATA: userData, ELECTRON_RENDERER_URL: '' }
})
const page = await app.firstWindow()
const errors = []
page.on('console', (m) => {
  if (m.type() === 'error' || m.type() === 'warning') errors.push(`${m.type()}: ${m.text()}`)
})
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
await page.setViewportSize({ width: 1320, height: 860 }).catch(() => undefined)
await page.waitForSelector('nav[aria-label="Main"]', { timeout: 15000 })
for (const route of routes.length ? routes : ['/']) {
  await page.evaluate((r) => (window.location.hash = `#${r}`), route)
  await page.waitForTimeout(700)
  const name = route === '/' ? 'home' : route.replace(/[^a-z0-9]+/gi, '_').replace(/^_|_$/g, '')
  await page.screenshot({ path: join(outDir, `${name}.png`) })
}
console.log(errors.length ? errors.join('\n') : 'no console errors')
await app.close()
