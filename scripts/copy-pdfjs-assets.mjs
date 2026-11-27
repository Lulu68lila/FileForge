// Copies PDF.js runtime assets (character maps, standard fonts, WASM image decoders,
// ICC profiles) into the renderer's public folder so previews render faithfully offline.
// Runs automatically before `dev` and `build`.
import { cp, mkdir, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const source = join(root, 'node_modules', 'pdfjs-dist')
const target = join(root, 'src', 'public', 'pdfjs')

await rm(target, { recursive: true, force: true })
await mkdir(target, { recursive: true })
for (const folder of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
  await cp(join(source, folder), join(target, folder), { recursive: true })
}
console.log('Copied PDF.js assets to src/public/pdfjs')
