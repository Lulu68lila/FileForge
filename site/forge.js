// Hero visual: the FileForge document as a halftone print. A grayscale source (two sheets,
// the folded corner and the logo's arrows) is drawn once and sampled once into a grid of
// dots; the document's text lines are real file names turning into their results. Pixels
// are read only at setup; frames only blit pre-rendered dots, at 8 frames per second, and
// stop when the canvas is off screen.
const LINES = [
  ['rapport.docx', 'pdf'],
  ['IMG_2041.png', 'webp'],
  ['vacances/', 'zip'],
  ['clip.mov', 'mp4'],
  ['ventes.csv', 'xlsx'],
  ['notes.md', 'html']
]
const CELL_W = 6
const CELL_H = 6
const LEVELS = 10
const FPS = 8
const W = 560
const H = 520

// Brightness → colour, from dim navy through the brand blue to near white.
const STOPS = [
  [0.0, [22, 42, 82]],
  [0.45, [74, 144, 232]],
  [0.75, [140, 196, 255]],
  [1.0, [242, 247, 255]]
]

function colourAt(t) {
  for (let i = 1; i < STOPS.length; i++) {
    const [t1, c1] = STOPS[i]
    const [t0, c0] = STOPS[i - 1]
    if (t <= t1) {
      const k = (t - t0) / (t1 - t0)
      return c0.map((v, j) => Math.round(v + (c1[j] - v) * k))
    }
  }
  return STOPS[STOPS.length - 1][1]
}

function roundedSheet(ctx, w, h, r, fold) {
  ctx.beginPath()
  ctx.moveTo(-w / 2 + r, -h / 2)
  ctx.lineTo(w / 2 - fold, -h / 2)
  ctx.lineTo(w / 2, -h / 2 + fold)
  ctx.lineTo(w / 2, h / 2 - r)
  ctx.quadraticCurveTo(w / 2, h / 2, w / 2 - r, h / 2)
  ctx.lineTo(-w / 2 + r, h / 2)
  ctx.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - r)
  ctx.lineTo(-w / 2, -h / 2 + r)
  ctx.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + r, -h / 2)
  ctx.closePath()
}

function drawSource(maskOnly = false) {
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const g = c.getContext('2d')
  g.fillStyle = '#000'
  g.fillRect(0, 0, W, H)

  // Faint heat around the sheets, so a few glyphs float in the dark.
  if (!maskOnly) {
    const halo = g.createRadialGradient(290, 270, 40, 290, 270, 270)
    halo.addColorStop(0, 'rgb(70,70,70)')
    halo.addColorStop(1, 'rgb(0,0,0)')
    g.fillStyle = halo
    g.fillRect(0, 0, W, H)
  }

  // Back sheet.
  g.save()
  g.translate(250, 262)
  g.rotate((-11 * Math.PI) / 180)
  roundedSheet(g, 230, 300, 18, 48)
  const back = g.createLinearGradient(-115, -150, 115, 150)
  back.addColorStop(0, 'rgb(150,150,150)')
  back.addColorStop(1, 'rgb(95,95,95)')
  g.fillStyle = maskOnly ? '#fff' : back
  g.fill()
  g.restore()

  // Front sheet with folded corner, text lines and the two arrows of the logo.
  g.save()
  g.translate(310, 270)
  g.rotate((7 * Math.PI) / 180)
  const w = 250
  const h = 320
  const fold = 62
  roundedSheet(g, w, h, 18, fold)
  const front = g.createLinearGradient(-w / 2, -h / 2, w / 2, h / 2)
  front.addColorStop(0, 'rgb(255,255,255)')
  front.addColorStop(1, 'rgb(185,185,185)')
  g.fillStyle = maskOnly ? '#fff' : front
  g.fill()
  if (maskOnly) {
    g.restore()
    return c
  }

  g.beginPath()
  g.moveTo(w / 2 - fold, -h / 2)
  g.lineTo(w / 2 - fold, -h / 2 + fold - 12)
  g.quadraticCurveTo(w / 2 - fold, -h / 2 + fold, w / 2 - fold + 12, -h / 2 + fold)
  g.lineTo(w / 2, -h / 2 + fold)
  g.closePath()
  g.fillStyle = 'rgb(205,205,205)'
  g.fill()

  g.fillStyle = '#000'
  const lines = [150, 120, 170, 90, 160, 135]
  lines.forEach((len, i) => g.fillRect(-w / 2 + 28, -h / 2 + 44 + i * 26, 196, 16))

  g.strokeStyle = '#000'
  g.lineWidth = 15
  g.lineCap = 'round'
  g.lineJoin = 'round'
  g.beginPath()
  g.moveTo(-64, 66)
  g.lineTo(52, 66)
  g.lineTo(22, 36)
  g.moveTo(52, 118)
  g.lineTo(-64, 118)
  g.lineTo(-34, 148)
  g.stroke()
  g.restore()
  return c
}

function sample(source, columns, rows) {
  const s = document.createElement('canvas')
  s.width = columns
  s.height = rows
  const g = s.getContext('2d', { willReadFrequently: true })
  g.drawImage(source, 0, 0, columns, rows)
  const data = g.getImageData(0, 0, columns, rows).data
  const light = new Float32Array(columns * rows)
  for (let i = 0; i < light.length; i++) light[i] = data[i * 4] / 255
  return light
}

function buildAtlas(dpr) {
  const atlas = document.createElement('canvas')
  atlas.width = LEVELS * CELL_W * dpr
  atlas.height = CELL_H * dpr
  const g = atlas.getContext('2d')
  g.scale(dpr, dpr)
  for (let level = 0; level < LEVELS; level++) {
    const t = (level + 1) / LEVELS
    const [r, gr, b] = colourAt(t)
    g.fillStyle = `rgb(${r},${gr},${b})`
    g.beginPath()
    g.arc(level * CELL_W + CELL_W / 2, CELL_H / 2, 0.6 + t * (CELL_W / 2 - 0.4), 0, Math.PI * 2)
    g.fill()
  }
  return atlas
}

// The document's text: each file name with its result, set in the sheet's own rotation.
function drawText(ctx, dpr, font, step) {
  ctx.save()
  ctx.scale(dpr, dpr)
  ctx.translate(310, 270)
  ctx.rotate((7 * Math.PI) / 180)
  ctx.font = `500 11px ${font}`
  ctx.textBaseline = 'middle'
  const x = -125 + 32
  LINES.forEach(([from, to], i) => {
    const y = -160 + 52 + i * 26
    // One line at a time shows its result, cycling down the page.
    const active = Math.floor(step / 10) % LINES.length === i
    ctx.fillStyle = active ? '#f2f7ff' : 'rgb(170 200 240 / 0.75)'
    ctx.fillText(from, x, y)
    const wFrom = ctx.measureText(from + ' ').width
    ctx.fillStyle = active ? '#8cc4ff' : 'rgb(110 150 210 / 0.7)'
    ctx.fillText('→ ' + to, x + wFrom, y)
  })
  ctx.restore()
}

function start(canvas) {
  const ctx = canvas.getContext('2d')
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  canvas.width = W * dpr
  canvas.height = H * dpr
  const columns = Math.floor(W / CELL_W)
  const rows = Math.floor(H / CELL_H)
  const light = sample(drawSource(), columns, rows)
  const mask = sample(drawSource(true), columns, rows)
  // Outline the sheets: cells on a strong brightness edge get full light, so the
  // silhouette reads at a glance. Dim background cells become sparse sparks.
  const shaped = new Float32Array(light.length)
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < columns; x++) {
      const i = y * columns + x
      const t = light[i]
      const n = Math.min(
        light[i - 1] ?? t, light[i + 1] ?? t,
        light[i - columns] ?? t, light[i + columns] ?? t
      )
      const inside = mask[i] > 0.5
      if (inside && t < 0.4) shaped[i] = 0 // text lines and arrows stay empty
      else if (inside && t - n > 0.3) shaped[i] = 1 // silhouette edge
      else if (inside) shaped[i] = 0.25 + t * 0.75
      else shaped[i] = ((x * 73 + y * 151) % 97) / 97 < t * 1.6 ? t * 1.4 : 0 // sparks
    }
  }

  const font = getComputedStyle(document.documentElement).getPropertyValue('--font-mono') || 'monospace'
  const atlas = buildAtlas(dpr)
  const cw = CELL_W * dpr
  const ch = CELL_H * dpr

  const draw = (step) => {
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    // A slow diagonal band of extra heat travels across the sheet.
    const band = ((step * 0.9) % (columns + rows + 40)) - 20
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < columns; x++) {
        let t = shaped[y * columns + x]
        if (t < 0.08) continue
        const d = Math.abs(x + y - band)
        if (d < 10) t = Math.min(1, t + 0.16 * (1 - d / 10))
        const level = Math.min(LEVELS - 1, Math.floor(t * LEVELS))
        ctx.drawImage(atlas, level * cw, 0, cw, ch, x * cw, y * ch, cw, ch)
      }
    }
    drawText(ctx, dpr, font, step)
  }

  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  if (still) {
    draw(0)
    return
  }

  let visible = true
  new IntersectionObserver(([entry]) => (visible = entry.isIntersecting)).observe(canvas)
  let last = 0
  let step = 0
  const loop = (now) => {
    requestAnimationFrame(loop)
    if (!visible || document.hidden || now - last < 1000 / FPS) return
    last = now
    draw(step++)
  }
  draw(step++)
  requestAnimationFrame(loop)
}

// Leader lines from each tag to the point it describes on the sheet.
function drawPins(visual) {
  const svg = visual.querySelector('.pins')
  if (!svg) return
  const box = visual.getBoundingClientRect()
  const sx = 560 / box.width
  const sy = 520 / box.height
  const ns = 'http://www.w3.org/2000/svg'
  svg.replaceChildren()
  for (const tag of visual.querySelectorAll('.tags li')) {
    const r = tag.getBoundingClientRect()
    const tx = Number(tag.dataset.x)
    const ty = Number(tag.dataset.y)
    const left = (r.left - box.left) * sx
    const right = (r.right - box.left) * sx
    const midY = ((r.top + r.bottom) / 2 - box.top) * sy
    const fromX = tx < left ? left : tx > right ? right : (left + right) / 2
    const line = document.createElementNS(ns, 'path')
    line.setAttribute('d', `M${fromX.toFixed(1)} ${midY.toFixed(1)} L${tx} ${ty}`)
    const dot = document.createElementNS(ns, 'circle')
    dot.setAttribute('cx', tx)
    dot.setAttribute('cy', ty)
    dot.setAttribute('r', 3)
    svg.append(line, dot)
  }
}

const visual = document.querySelector('.hero-visual')
if (visual) {
  drawPins(visual)
  new ResizeObserver(() => drawPins(visual)).observe(visual)
}

const forge = document.querySelector('canvas.forge')
if (forge && forge.getContext) {
  // Wait for the mono font so the glyph atlas uses it, but never block on it.
  const ready = document.fonts ? document.fonts.ready : Promise.resolve()
  ready.then(() => start(forge)).catch(() => start(forge))
}
