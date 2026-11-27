// Renders assets/logo.svg into the PNG and multi-resolution ICO files used for the
// Windows executable, installer and window. Run with: npm run icons
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const svg = await readFile(join(root, 'assets', 'logo.svg'))
const sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256]

await mkdir(join(root, 'build'), { recursive: true })
await mkdir(join(root, 'src', 'public'), { recursive: true })

const pngs = []
for (const size of sizes) {
  const png = await sharp(svg, { density: Math.max(72, (72 * size) / 64) })
    .resize(size, size)
    .png({ compressionLevel: 9 })
    .toBuffer()
  pngs.push({ size, png })
}

// ICO container with PNG-compressed images (supported since Windows Vista).
const header = Buffer.alloc(6)
header.writeUInt16LE(0, 0)
header.writeUInt16LE(1, 2)
header.writeUInt16LE(pngs.length, 4)
const entries = []
let offset = 6 + 16 * pngs.length
for (const { size, png } of pngs) {
  const entry = Buffer.alloc(16)
  entry.writeUInt8(size >= 256 ? 0 : size, 0)
  entry.writeUInt8(size >= 256 ? 0 : size, 1)
  entry.writeUInt8(0, 2)
  entry.writeUInt8(0, 3)
  entry.writeUInt16LE(1, 4)
  entry.writeUInt16LE(32, 6)
  entry.writeUInt32LE(png.length, 8)
  entry.writeUInt32LE(offset, 12)
  offset += png.length
  entries.push(entry)
}
await writeFile(join(root, 'build', 'icon.ico'), Buffer.concat([header, ...entries, ...pngs.map((p) => p.png)]))

const large = await sharp(svg, { density: 576 }).resize(512, 512).png().toBuffer()
await writeFile(join(root, 'build', 'icon.png'), large)
await writeFile(join(root, 'src', 'public', 'logo.svg'), svg)
await writeFile(join(root, 'src', 'public', 'favicon.png'), pngs.find((p) => p.size === 64).png)
console.log(`Wrote build/icon.ico (${sizes.join(', ')} px), build/icon.png, src/public/logo.svg`)
