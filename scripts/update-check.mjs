// Verifies the update behaviour of a packaged build against a local feed:
// the app must only CHECK at startup, offer the update in a banner, and download
// nothing until the user clicks. Usage: node scripts/update-check.mjs <path-to-FileForge.exe>
import http from 'node:http'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import assert from 'node:assert/strict'
import { _electron as electron } from 'playwright-core'

const exe = resolve(process.argv[2] ?? 'release/win-unpacked/FileForge.exe')
const requests = []
const latest = `version: 9.9.9
files:
  - url: FileForge-Setup-9.9.9.exe
    sha512: AAAA
    size: 1000
path: FileForge-Setup-9.9.9.exe
sha512: AAAA
releaseDate: '2026-11-28T00:00:00.000Z'
`
const server = http.createServer((req, res) => {
  requests.push(req.url)
  if (req.url.startsWith('/latest.yml')) {
    res.writeHead(200, { 'Content-Type': 'text/yaml' })
    res.end(latest)
  } else {
    res.writeHead(404)
    res.end()
  }
})
await new Promise((r) => server.listen(47124, '127.0.0.1', r))

const userData = await mkdtemp(join(tmpdir(), 'fileforge-update-'))
await writeFile(join(userData, 'settings.json'), JSON.stringify({ onboardingCompleted: true, updates: { checkOnStartup: true } }))
const app = await electron.launch({
  executablePath: exe,
  env: { ...process.env, FILEFORGE_USER_DATA: userData, FILEFORGE_UPDATE_URL: 'http://127.0.0.1:47124/' }
})
let failed = false
try {
  let page
  for (let i = 0; i < 150 && !page; i++) {
    page = app.windows().find((w) => /index\.html|#\//.test(w.url()))
    if (!page) await new Promise((r) => setTimeout(r, 200))
  }
  assert.ok(page, 'main window opened')
  await page.getByText('FileForge 9.9.9 is available').waitFor({ timeout: 15000 })
  await page.getByRole('button', { name: 'Install update' }).waitFor()
  await new Promise((r) => setTimeout(r, 2000))
  assert.ok(requests.some((u) => u.startsWith('/latest.yml')), 'checked the feed')
  assert.ok(!requests.some((u) => u.includes('.exe')), `downloaded without consent: ${requests.join(', ')}`)
  await page.evaluate(() => (window.location.hash = '#/settings'))
  await page.getByText('Version 9.9.9 is available').waitFor({ timeout: 5000 })
  console.log('✓ startup check offered 9.9.9 in a banner and in Settings')
  console.log(`✓ nothing downloaded before the click (requests: ${requests.join(', ')})`)
} catch (error) {
  failed = true
  console.log('✗', error.message)
} finally {
  await app.close()
  server.close()
}
process.exit(failed ? 1 : 0)
