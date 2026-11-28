// End-to-end test: launches the real application (built output, or a packaged exe via
// FILEFORGE_EXE) and drives every module through its user interface with real files.
//
// Native file dialogs and the Recycle Bin cannot be automated, so the test replaces
// dialog.showOpenDialog and shell.trashItem inside the main process with stubs that
// return prepared paths / move files into a temp folder. Everything else — IPC,
// validation, access control, workers and file processing — runs exactly as shipped.
//
//   npm run test:e2e                       (uses out/ after `npm run build`)
//   FILEFORGE_EXE=release/win-unpacked/FileForge.exe npm run test:e2e
//   E2E_SCREENSHOTS=docs/screenshots E2E_WORKDIR=C:/Users/Public/Documents npm run test:e2e
import { mkdtemp, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import assert from 'node:assert/strict'
import { _electron as electron } from 'playwright-core'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import sharp from 'sharp'
import { PDFDocument, StandardFonts } from 'pdf-lib'

const root = resolve(import.meta.dirname, '..')
const ffmpegStatic = createRequire(import.meta.url)('ffmpeg-static')
const exe = process.env.FILEFORGE_EXE
const shots = process.env.E2E_SCREENSHOTS ? resolve(process.env.E2E_SCREENSHOTS) : null
// E2E_WORKDIR lets screenshots show a neutral path instead of the user's temp folder.
const workRoot = process.env.E2E_WORKDIR ? resolve(process.env.E2E_WORKDIR) : tmpdir()
await mkdir(workRoot, { recursive: true })
const work = await mkdtemp(join(workRoot, 'fileforge-e2e-'))
const userData = join(work, 'profile')
const results = []

/* ------------------------------------------------------------------ */
/* Fixtures                                                            */
/* ------------------------------------------------------------------ */

async function image(path, w = 320, h = 200, hue = 0) {
  const data = Buffer.alloc(w * h * 3)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 3
      data[i] = (x * 255) / w
      data[i + 1] = (y * 255) / h
      data[i + 2] = (hue + ((x * 7 + y * 13) % 50)) % 256
    }
  let p = sharp(data, { raw: { width: w, height: h, channels: 3 } })
  p = path.endsWith('.jpg') ? p.jpeg({ quality: 95 }) : path.endsWith('.webp') ? p.webp() : path.endsWith('.tiff') ? p.tiff() : p.png()
  await mkdir(resolve(path, '..'), { recursive: true })
  await p.toFile(path)
  return path
}

async function pdf(path, pages) {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.HelveticaBold)
  for (let i = 1; i <= pages; i++) {
    const page = doc.addPage([400, 560])
    page.drawText(`Page ${i}`, { x: 60, y: 300, size: 48, font })
  }
  await mkdir(resolve(path, '..'), { recursive: true })
  await writeFile(path, await doc.save())
  return path
}

async function text(path, content) {
  await mkdir(resolve(path, '..'), { recursive: true })
  await writeFile(path, content)
  return path
}

const exists = (p) => stat(p).then(() => true, () => false)

/* ------------------------------------------------------------------ */
/* Harness                                                             */
/* ------------------------------------------------------------------ */

/** The main window (the startup splash is a separate, earlier window). */
async function mainWindow(app) {
  const deadline = Date.now() + 30000
  while (Date.now() < deadline) {
    const win = app.windows().find((w) => /index\.html|#\//.test(w.url()))
    if (win) return win
    await new Promise((r) => setTimeout(r, 200))
  }
  throw new Error('Main window did not open')
}

async function launch() {
  // Tests never contact the update server.
  await mkdir(userData, { recursive: true })
  const settingsFile = join(userData, 'settings.json')
  if (!(await exists(settingsFile))) await writeFile(settingsFile, JSON.stringify({ updates: { checkOnStartup: false } }))
  const app = await electron.launch({
    executablePath: exe ? resolve(exe) : undefined,
    args: exe ? [] : [join(root, 'out/main/index.js')],
    env: { ...process.env, FILEFORGE_USER_DATA: userData, ELECTRON_RENDERER_URL: '' }
  })
  const page = await mainWindow(app)
  const consoleErrors = []
  page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text()))
  page.on('pageerror', (e) => consoleErrors.push(e.message))
  await page.setViewportSize({ width: 1320, height: 860 }).catch(() => undefined)
  await page.waitForSelector('nav[aria-label="Main"]', { timeout: 20000 })
  // Stub native dialogs and the Recycle Bin in the main process.
  await app.evaluate(({ dialog, shell }, trashDir) => {
    globalThis.__nextPaths = []
    dialog.showOpenDialog = async () => {
      const paths = globalThis.__nextPaths
      globalThis.__nextPaths = []
      return { canceled: paths.length === 0, filePaths: paths }
    }
    shell.trashItem = async (p) => {
      const fs = process.getBuiltinModule('node:fs')
      const path = process.getBuiltinModule('node:path')
      fs.mkdirSync(trashDir, { recursive: true })
      fs.renameSync(p, path.join(trashDir, `${Date.now()}-${path.basename(p)}`))
    }
    shell.openPath = async () => ''
    shell.showItemInFolder = () => undefined
  }, join(work, 'trash'))
  return { app, page, consoleErrors }
}

async function nextDialog(app, paths) {
  await app.evaluate((_e, p) => {
    globalThis.__nextPaths = p
  }, paths)
}

async function go(page, route) {
  await page.evaluate((r) => (window.location.hash = `#${r}`), route)
  await page.waitForTimeout(350)
}

/**
 * Performs `action` (which starts a job) and waits until the job is recorded in
 * history, i.e. it has fully finished. Returns the history entry.
 */
async function runJob(page, action, expected = 'success', timeout = 90000) {
  const count = () => page.evaluate(async () => (await window.fileforge.history.list()).length)
  const before = await count()
  await action()
  const deadline = Date.now() + timeout
  while ((await count()) <= before) {
    if (Date.now() > deadline) throw new Error('Timed out waiting for the job to finish')
    await page.waitForTimeout(200)
  }
  const [entry] = await page.evaluate(async () => window.fileforge.history.list())
  assert.equal(entry.status, expected, `job "${entry.title}" finished with ${entry.status}: ${entry.errors.join('; ')}`)
  await page.waitForTimeout(150)
  return entry
}

async function snap(page, name) {
  if (!shots) return
  await mkdir(shots, { recursive: true })
  await page.waitForTimeout(400)
  await page.screenshot({ path: join(shots, `${name}.png`) })
}

async function step(name, fn) {
  const started = Date.now()
  try {
    await fn()
    results.push({ name, ok: true, ms: Date.now() - started })
    console.log(`  ✓ ${name} (${Date.now() - started} ms)`)
  } catch (error) {
    results.push({ name, ok: false, error })
    console.log(`  ✗ ${name}\n    ${String(error?.stack ?? error).split('\n').slice(0, 6).join('\n    ')}`)
  }
}

/* ------------------------------------------------------------------ */
/* Tests                                                               */
/* ------------------------------------------------------------------ */

console.log(`FileForge E2E — ${exe ? `packaged: ${exe}` : 'built output (out/)'}\nWork folder: ${work}\n`)

const fx = join(work, 'fixtures')
const imgA = await image(join(fx, 'img', 'alpha.png'), 640, 400, 10)
const imgB = await image(join(fx, 'img', 'beta.jpg'), 800, 600, 90)
const imgC = await image(join(fx, 'img', 'gamma.tiff'), 300, 300, 170)
const pdf1 = await pdf(join(fx, 'pdf', 'report.pdf'), 4)
const pdf2 = await pdf(join(fx, 'pdf', 'appendix.pdf'), 2)
await text(join(fx, 'zipme', 'readme.txt'), 'hello '.repeat(5000))
await text(join(fx, 'zipme', 'nested', 'data.csv'), 'a,b,c\n'.repeat(3000))
const renameDir = join(fx, 'rename')
for (const n of ['Holiday photo 1.txt', 'Holiday photo 2.txt', 'Holiday photo 3.txt']) await text(join(renameDir, n), n)
const dupDir = join(fx, 'dups')
await text(join(dupDir, 'original.bin'), Buffer.alloc(300000, 7))
await text(join(dupDir, 'copies', 'copy 1.bin'), Buffer.alloc(300000, 7))
await text(join(dupDir, 'copies', 'copy 2.bin'), Buffer.alloc(300000, 7))
await text(join(dupDir, 'unique.bin'), Buffer.alloc(300000, 8))
const orgDir = join(fx, 'organize')
await image(join(orgDir, 'photo.png'), 50, 50)
await pdf(join(orgDir, 'invoice-march.pdf'), 1)
await text(join(orgDir, 'song.mp3'), 'not really audio')
await text(join(orgDir, 'notes.txt'), 'notes')
await text(join(orgDir, 'mystery.qqq'), '???')

const mdDoc = await text(join(fx, 'docs', 'guide.md'), '# FileForge guide\n\nConvert **documents** locally.\n\n| Format | Target |\n| --- | --- |\n| md | pdf |\n')
const csvData = await text(join(fx, 'data', 'sales.csv'), 'region,month,amount\nNorth,2026-10,1250\nSouth,2026-10,980\n')
await mkdir(join(fx, 'media'), { recursive: true })
const wavAudio = join(fx, 'media', 'tone.wav')
execFileSync(ffmpegStatic, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=3', wavAudio])

let { app, page, consoleErrors } = await launch()

await step('onboarding appears on first run and can be completed', async () => {
  await page.getByRole('dialog', { name: /Your files, forged on this PC/ }).waitFor({ timeout: 5000 })
  await page.waitForTimeout(1200) // let the sheet finish its opening sweep before the screenshot
  await snap(page, 'onboarding')
  await page.getByRole('button', { name: 'Set up FileForge' }).click()
  await page.getByRole('heading', { name: 'Nothing leaves this PC' }).waitFor()
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByRole('radiogroup', { name: 'Theme' }).waitFor()
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByRole('heading', { name: 'Where to start' }).waitFor()
  await page.getByRole('button', { name: 'Open FileForge' }).click()
  await page.getByRole('dialog').waitFor({ state: 'detached', timeout: 5000 })
  const settings = JSON.parse(await readFile(join(userData, 'settings.json'), 'utf8'))
  assert.equal(settings.onboardingCompleted, true)
})

await step('renderer is sandboxed: no Node globals, ungranted paths are refused', async () => {
  const probe = await page.evaluate(async () => {
    const out = { require: typeof window.require, process: typeof window.process, ipc: typeof window.ipcRenderer }
    try {
      await window.fileforge.image.metadata('C:\\Windows\\win.ini')
      out.metadata = 'allowed'
    } catch (e) {
      out.metadata = e.message
    }
    try {
      await window.fileforge.jobs.start({ kind: 'shell.exec', command: 'calc' })
      out.job = 'allowed'
    } catch (e) {
      out.job = e.message
    }
    try {
      await window.fileforge.files.expand(['..\\..\\Windows'], { extensions: [], recursive: false })
      out.relative = 'allowed'
    } catch (e) {
      out.relative = e.message
    }
    const res = await fetch(window.fileforge.files.mediaUrl('C:\\Windows\\win.ini')).catch(() => null)
    out.media = res ? res.status : 'blocked'
    const net = await fetch('https://example.com').then(() => 'reachable', () => 'blocked')
    out.network = net
    return out
  })
  assert.deepEqual(
    { require: probe.require, process: probe.process, ipc: probe.ipc },
    { require: 'undefined', process: 'undefined', ipc: 'undefined' }
  )
  assert.match(probe.metadata, /has not been given access/)
  assert.match(probe.job, /^Invalid request/)
  assert.match(probe.relative, /must be absolute/)
  assert.ok(probe.media === 403 || probe.media === 'blocked', `media status ${probe.media}`)
  assert.equal(probe.network, 'blocked')
})

await step('home dashboard renders', async () => {
  await go(page, '/')
  await page.getByText('Quick actions', { exact: false }).count()
  await page.getByText('Favorite tools').waitFor()
  await page.getByText('Storage').waitFor()
})

await step('converter: PNG/JPG/TIFF → WebP batch', async () => {
  await go(page, '/converter')
  await nextDialog(app, [imgA, imgB, imgC])
  await page.getByRole('button', { name: 'Browse files' }).click()
  await page.getByText('3 files').waitFor()
  await page.getByRole('radio', { name: /WebP/ }).click()
  await snap(page, 'converter')
  await runJob(page, () => page.getByRole('button', { name: /Convert 3 images to WebP/ }).click())
  for (const n of ['alpha.webp', 'beta.webp', 'gamma.webp']) {
    const meta = await sharp(join(fx, 'img', n)).metadata()
    assert.equal(meta.format, 'webp', n)
  }
  await snap(page, 'converter-done')
})

await step('converter: images → PDF', async () => {
  await page.getByRole('radio', { name: /PDF/ }).click()
  await runJob(page, () => page.getByRole('button', { name: /Create PDF from 3 images/ }).click())
  const doc = await PDFDocument.load(await readFile(join(fx, 'img', 'Images.pdf')))
  assert.equal(doc.getPageCount(), 3)
})

await step('converter: documents (Markdown → PDF, PDF → PNG pages)', async () => {
  await go(page, '/converter')
  await page.getByRole('radio', { name: 'Documents' }).click()
  await nextDialog(app, [mdDoc])
  await page.getByRole('button', { name: 'Browse files' }).click()
  await page.getByRole('radio', { name: /PDF Ready to print/ }).click()
  await snap(page, 'converter-documents')
  await runJob(page, () => page.getByRole('button', { name: /Convert 1 document to PDF/ }).click())
  const pdfOut = join(fx, 'docs', 'guide.pdf')
  const doc = await PDFDocument.load(await readFile(pdfOut))
  assert.ok(doc.getPageCount() >= 1)
  // Back in: the produced PDF to page images.
  await page.getByRole('button', { name: 'Clear all' }).click()
  await nextDialog(app, [pdf2])
  await page.getByRole('button', { name: 'Browse files' }).click()
  await page.getByRole('radio', { name: /PNG PDF pages as images/ }).click()
  await runJob(page, () => page.getByRole('button', { name: /Convert 1 document to PNG/ }).click())
  const png = await sharp(join(fx, 'pdf', 'appendix_page-001.png')).metadata()
  assert.equal(png.format, 'png')
  assert.ok(await exists(join(fx, 'pdf', 'appendix_page-002.png')))
})

await step('converter: data (CSV → Excel)', async () => {
  await page.getByRole('radio', { name: 'Data' }).click()
  await nextDialog(app, [csvData])
  await page.getByRole('button', { name: 'Browse files' }).click()
  await page.getByRole('radio', { name: /Excel Opens in Excel/ }).click()
  await runJob(page, () => page.getByRole('button', { name: /Convert 1 file to Excel/ }).click())
  const xlsx = await readFile(join(fx, 'data', 'sales.xlsx'))
  assert.equal(xlsx.subarray(0, 2).toString('latin1'), 'PK')
})

await step('converter: audio & video (WAV → MP3 with FFmpeg)', async () => {
  await page.getByRole('radio', { name: 'Audio & video' }).click()
  await nextDialog(app, [wavAudio])
  await page.getByRole('button', { name: 'Browse files' }).click()
  await page.getByRole('radio', { name: /MP3 Audio, universal/ }).click()
  await snap(page, 'converter-media')
  await runJob(page, () => page.getByRole('button', { name: /Convert 1 file to MP3/ }).click(), 'success', 120000)
  const mp3 = await stat(join(fx, 'media', 'tone.mp3'))
  assert.ok(mp3.size > 5000)
  await page.getByRole('radio', { name: 'Images' }).click()
})

await step('image tools: preview, resize and compress to JPG', async () => {
  await go(page, '/images')
  await nextDialog(app, [imgB])
  await page.getByRole('button', { name: 'Browse files' }).click()
  await page.getByText('Result ·', { exact: false }).first().waitFor({ timeout: 15000 })
  await page.getByRole('radio', { name: 'Percent' }).click()
  await page.getByRole('slider', { name: 'Scale percent' }).fill('50')
  await page.getByText('400 × 300 px').waitFor({ timeout: 15000 })
  await page.waitForTimeout(800)
  await snap(page, 'image-tools')
  await runJob(page, () => page.getByRole('button', { name: /Save 1 edited image/ }).click())
  const meta = await sharp(join(fx, 'img', 'beta-edited.jpg')).metadata()
  assert.equal(meta.width, 400)
  await page.getByRole('radio', { name: 'Info' }).click()
  await page.getByText('Colour space').waitFor()
})

await step('pdf: organize pages (rotate all) and save a new PDF', async () => {
  await go(page, '/pdf?tab=organize')
  await nextDialog(app, [pdf1])
  await page.getByRole('button', { name: 'Browse' }).click()
  await page.getByText('4 pages', { exact: false }).first().waitFor({ timeout: 15000 })
  // Thumbnails are rendered by PDF.js into canvases.
  await page.waitForFunction(() => [...document.querySelectorAll('main canvas')].filter((c) => c.width > 0).length >= 4, null, { timeout: 15000 })
  await page.getByRole('button', { name: 'Rotate all right' }).click()
  await snap(page, 'pdf-pages')
  await runJob(page, () => page.getByRole('button', { name: 'Save as new PDF' }).click())
  const doc = await PDFDocument.load(await readFile(join(fx, 'pdf', 'report-edited.pdf')))
  assert.deepEqual(doc.getPages().map((p) => p.getRotation().angle), [90, 90, 90, 90])
})

await step('pdf: merge two documents', async () => {
  await go(page, '/pdf?tab=merge')
  await nextDialog(app, [pdf1, pdf2])
  await page.getByRole('button', { name: 'Browse files' }).click()
  await page.getByText('2 documents').waitFor()
  await snap(page, 'pdf-merge')
  await runJob(page, () => page.getByRole('button', { name: 'Merge 2 PDFs' }).click())
  const doc = await PDFDocument.load(await readFile(join(fx, 'pdf', 'Merged.pdf')))
  assert.equal(doc.getPageCount(), 6)
})

await step('pdf: split by ranges', async () => {
  await go(page, '/pdf?tab=split')
  await nextDialog(app, [pdf1])
  await page.getByRole('button', { name: 'Browse' }).click()
  await page.getByPlaceholder('e.g. 1-3, 4-7, 8-').fill('1-2, 3-')
  await page.getByText('2 files will be created').waitFor()
  await runJob(page, () => page.getByRole('button', { name: 'Split into 2 files' }).click())
  assert.ok(await exists(join(fx, 'pdf', 'report_part-01.pdf')))
  assert.ok(await exists(join(fx, 'pdf', 'report_part-02.pdf')))
})

await step('compression: create a ZIP from a folder, then inspect and extract it', async () => {
  await go(page, '/compression')
  await nextDialog(app, [join(fx, 'zipme')])
  await page.getByRole('button', { name: 'Add folder' }).click()
  await runJob(page, () => page.getByRole('button', { name: 'Create ZIP archive' }).click())
  const archive = join(fx, 'zipme.zip')
  assert.ok(await exists(archive))
  await snap(page, 'compression')
  await go(page, '/compression?tab=extract')
  await nextDialog(app, [archive])
  await page.getByRole('button', { name: 'Browse' }).click()
  await page.getByText('nested/data.csv').waitFor({ timeout: 10000 })
  await snap(page, 'compression-extract')
  await runJob(page, () => page.getByRole('button', { name: /^Extract 2 files/ }).click())
  // A "zipme" folder exists already, so the subfolder becomes "zipme (2)".
  assert.equal(await readFile(join(fx, 'zipme (2)', 'zipme', 'nested', 'data.csv'), 'utf8'), 'a,b,c\n'.repeat(3000))
})

await step('batch renamer: preview, confirm, rename and undo', async () => {
  await go(page, '/renamer')
  await nextDialog(app, [renameDir])
  await page.getByRole('button', { name: 'Add folder' }).click()
  await page.getByText('3 to rename').waitFor()
  await page.locator('main input').nth(0).fill('Holiday photo')
  await page.locator('main input').nth(1).fill('Trip')
  await page.getByText('Trip 1_001.txt').waitFor()
  await snap(page, 'renamer')
  await page.getByRole('button', { name: 'Rename 3 files' }).click()
  await runJob(page, () => page.getByRole('dialog').getByRole('button', { name: 'Rename files' }).click())
  assert.deepEqual((await readdir(renameDir)).sort(), ['Trip 1_001.txt', 'Trip 2_002.txt', 'Trip 3_003.txt'])
  await runJob(page, () => page.getByRole('button', { name: 'Undo rename' }).click())
  assert.deepEqual((await readdir(renameDir)).sort(), ['Holiday photo 1.txt', 'Holiday photo 2.txt', 'Holiday photo 3.txt'])
})

await step('duplicate finder: scan, keep oldest, move copies to Recycle Bin', async () => {
  await go(page, '/duplicates')
  await nextDialog(app, [dupDir])
  await page.getByRole('button', { name: 'Choose folder' }).click()
  await runJob(page, () => page.getByRole('button', { name: 'Scan for duplicates' }).click())
  await page.getByText('3 copies').waitFor({ timeout: 20000 })
  await page.getByRole('button', { name: 'All but the oldest' }).click()
  await page.getByText('2 selected', { exact: false }).waitFor()
  await snap(page, 'duplicates')
  await page.getByRole('button', { name: 'Move to Recycle Bin' }).click()
  // Destructive confirmations must start focused on Cancel (Enter must not confirm).
  await page.getByRole('dialog').waitFor()
  await page.waitForFunction(() => document.activeElement?.textContent?.trim() === 'Cancel')
  await runJob(page, () => page.getByRole('dialog').getByRole('button', { name: 'Move to Recycle Bin' }).click())
  await page.waitForFunction(() => !document.body.innerText.includes('3 copies'), null, { timeout: 20000 })
  const remaining = [...(await readdir(dupDir)), ...(await readdir(join(dupDir, 'copies')))].filter((n) => n.endsWith('.bin'))
  assert.equal(remaining.length, 2) // one copy kept + unique.bin
  assert.equal((await readdir(join(work, 'trash'))).length, 2)
})

await step('file organizer: preview, organize by type and undo', async () => {
  await go(page, '/organizer')
  await nextDialog(app, [orgDir])
  await page.getByRole('button', { name: 'Choose folder' }).click()
  await page.getByText('5 files will move', { exact: false }).waitFor({ timeout: 10000 })
  await snap(page, 'organizer')
  await page.getByRole('button', { name: 'Organize 5 files' }).click()
  await runJob(page, () => page.getByRole('dialog').getByRole('button', { name: 'Organize files' }).click())
  assert.ok(await exists(join(orgDir, 'Images', 'photo.png')))
  assert.ok(await exists(join(orgDir, 'Documents', 'invoice-march.pdf')))
  assert.ok(await exists(join(orgDir, 'Other', 'mystery.qqq')))
  await runJob(page, () => page.getByRole('button', { name: 'Undo', exact: true }).click())
  assert.deepEqual((await readdir(orgDir)).sort(), ['invoice-march.pdf', 'mystery.qqq', 'notes.txt', 'photo.png', 'song.mp3'])
})

await step('history lists operations and opens details', async () => {
  await go(page, '/history')
  await page.getByText('Merge 2 PDFs').first().waitFor()
  await snap(page, 'history')
  await page.getByText('Merge 2 PDFs').first().click()
  await page.getByRole('dialog').getByText('Outputs').waitFor()
  await page.keyboard.press('Escape')
})

await step('settings: switch to light theme', async () => {
  await go(page, '/settings')
  await page.getByRole('radio', { name: 'Light' }).first().click()
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'light')
  await snap(page, 'settings-light')
  await go(page, '/')
  await snap(page, 'home-light')
})

await step('command palette and keyboard shortcuts', async () => {
  await page.keyboard.press('Control+K')
  await page.getByRole('dialog', { name: 'Command palette' }).waitFor()
  const search = page.getByRole('textbox', { name: 'Search commands' })
  await search.fill('organ')
  await search.press('Enter')
  await page.waitForFunction(() => location.hash.includes('organizer'))
  await page.keyboard.press('Control+1')
  await page.waitForFunction(() => location.hash === '#/')
})

const historyBefore = JSON.parse(await readFile(join(userData, 'history.json'), 'utf8')).entries.length
await app.close()

await step('settings and history persist across restarts', async () => {
  ;({ app, page, consoleErrors } = await launch())
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'light')
  await go(page, '/history')
  const rows = await page.locator('main tbody tr').count()
  assert.equal(rows, historyBefore)
  assert.ok(rows >= 10, `expected at least 10 history rows, got ${rows}`)
  // Back to dark for the remaining screenshots.
  await page.evaluate(() => window.fileforge.settings.update({ theme: 'dark' }))
  await go(page, '/')
  await snap(page, 'home')
})

await step('no renderer console errors', async () => {
  assert.deepEqual(consoleErrors, [])
})

await app.close()
await rm(work, { recursive: true, force: true }).catch(() => undefined)

const failed = results.filter((r) => !r.ok)
console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
process.exit(failed.length ? 1 : 0)
