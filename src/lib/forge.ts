/**
 * FileForge's brand visual, shared by the startup splash and the first-run screens: the
 * logo's two sheets printed as a halftone of dots, with real file names on the front
 * sheet turning into their results. The same drawing is on the website hero.
 *
 * Cost: the source drawing is sampled once at start. Frames only copy pre-rendered dots
 * from an atlas. The idle loop runs at 8 frames per second, the opening sweep at 30, and
 * nothing is drawn while the canvas is off screen or the window is hidden.
 */

export type ForgeLine = readonly [from: string, to: string]

export interface ForgeOptions {
  /** CSS size of the canvas. The drawing keeps its 560:520 proportions inside it. */
  width: number
  height: number
  theme: 'dark' | 'light'
  /** File names written on the front sheet. Leave empty at small sizes, where text would not read. */
  lines?: readonly ForgeLine[]
  /** Dot cell in CSS pixels. */
  cell?: number
  /** Dots appear in a diagonal sweep before the idle loop. */
  reveal?: boolean
  /** Draw one finished frame and stop. */
  still?: boolean
  font?: string
}

const DESIGN_W = 560
const DESIGN_H = 520
const LEVELS = 10
const IDLE_FPS = 8
const SWEEP_FPS = 30
const SWEEP_MS = 900
const MONO = "'Cascadia Mono', 'Cascadia Code', Consolas, ui-monospace, monospace"

type Rgb = [number, number, number]
type Stops = [number, Rgb][]

// Brightness to colour. Dark: navy through the brand blue to near white, like metal heating.
// Light: the same sheet printed in blue ink on paper.
const PALETTES: Record<'dark' | 'light', { stops: Stops; text: string; textDim: string; to: string; toDim: string }> = {
  dark: {
    stops: [
      [0, [22, 42, 82]],
      [0.45, [74, 144, 232]],
      [0.75, [140, 196, 255]],
      [1, [242, 247, 255]]
    ],
    text: '#f2f7ff',
    textDim: 'rgb(170 200 240 / 0.75)',
    to: '#8cc4ff',
    toDim: 'rgb(110 150 210 / 0.7)'
  },
  light: {
    stops: [
      [0, [196, 214, 238]],
      [0.45, [86, 146, 222]],
      [0.75, [20, 92, 196]],
      [1, [8, 44, 112]]
    ],
    text: '#0a2a5c',
    textDim: 'rgb(40 76 140 / 0.7)',
    to: '#0b63ce',
    toDim: 'rgb(60 110 190 / 0.65)'
  }
}

function colourAt(stops: Stops, t: number): Rgb {
  for (let i = 1; i < stops.length; i++) {
    const [t1, c1] = stops[i]
    const [t0, c0] = stops[i - 1]
    if (t <= t1) {
      const k = (t - t0) / (t1 - t0)
      return c0.map((v, j) => Math.round(v + (c1[j] - v) * k)) as Rgb
    }
  }
  return stops[stops.length - 1][1]
}

function sheetPath(ctx: CanvasRenderingContext2D, w: number, h: number, r: number, fold: number): void {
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

/** Grayscale source in design space: brightness becomes dot size. With maskOnly, the sheets in white. */
function drawSource(maskOnly: boolean): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = DESIGN_W
  c.height = DESIGN_H
  const g = c.getContext('2d') as CanvasRenderingContext2D
  g.fillStyle = '#000'
  g.fillRect(0, 0, DESIGN_W, DESIGN_H)

  if (!maskOnly) {
    const halo = g.createRadialGradient(290, 270, 40, 290, 270, 270)
    halo.addColorStop(0, 'rgb(70,70,70)')
    halo.addColorStop(1, 'rgb(0,0,0)')
    g.fillStyle = halo
    g.fillRect(0, 0, DESIGN_W, DESIGN_H)
  }

  g.save()
  g.translate(250, 262)
  g.rotate((-11 * Math.PI) / 180)
  sheetPath(g, 230, 300, 18, 48)
  const back = g.createLinearGradient(-115, -150, 115, 150)
  back.addColorStop(0, 'rgb(150,150,150)')
  back.addColorStop(1, 'rgb(95,95,95)')
  g.fillStyle = maskOnly ? '#fff' : back
  g.fill()
  g.restore()

  g.save()
  g.translate(310, 270)
  g.rotate((7 * Math.PI) / 180)
  const w = 250
  const h = 320
  const fold = 62
  sheetPath(g, w, h, 18, fold)
  const front = g.createLinearGradient(-w / 2, -h / 2, w / 2, h / 2)
  front.addColorStop(0, 'rgb(255,255,255)')
  front.addColorStop(1, 'rgb(185,185,185)')
  g.fillStyle = maskOnly ? '#fff' : front
  g.fill()
  if (maskOnly) {
    g.restore()
    return c
  }

  // Folded corner.
  g.beginPath()
  g.moveTo(w / 2 - fold, -h / 2)
  g.lineTo(w / 2 - fold, -h / 2 + fold - 12)
  g.quadraticCurveTo(w / 2 - fold, -h / 2 + fold, w / 2 - fold + 12, -h / 2 + fold)
  g.lineTo(w / 2, -h / 2 + fold)
  g.closePath()
  g.fillStyle = 'rgb(205,205,205)'
  g.fill()

  // Text rows stay empty, then the two arrows of the logo.
  g.fillStyle = '#000'
  for (let i = 0; i < 6; i++) g.fillRect(-w / 2 + 28, -h / 2 + 44 + i * 26, 196, 16)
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

function sample(source: HTMLCanvasElement, columns: number, rows: number): Float32Array {
  const s = document.createElement('canvas')
  s.width = columns
  s.height = rows
  const g = s.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D
  g.drawImage(source, 0, 0, columns, rows)
  const data = g.getImageData(0, 0, columns, rows).data
  const light = new Float32Array(columns * rows)
  for (let i = 0; i < light.length; i++) light[i] = data[i * 4] / 255
  return light
}

/** Cell brightness: sheet edges at full light, text rows and arrows empty, sparse sparks outside. */
function shape(light: Float32Array, mask: Float32Array, columns: number, rows: number): Float32Array {
  const shaped = new Float32Array(light.length)
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < columns; x++) {
      const i = y * columns + x
      const t = light[i]
      const n = Math.min(
        x > 0 ? light[i - 1] : t,
        x < columns - 1 ? light[i + 1] : t,
        y > 0 ? light[i - columns] : t,
        y < rows - 1 ? light[i + columns] : t
      )
      const inside = mask[i] > 0.5
      if (inside && t < 0.4) shaped[i] = 0
      else if (inside && t - n > 0.3) shaped[i] = 1
      else if (inside) shaped[i] = 0.25 + t * 0.75
      else shaped[i] = ((x * 73 + y * 151) % 97) / 97 < t * 1.6 ? t * 1.4 : 0
    }
  }
  return shaped
}

function buildAtlas(stops: Stops, cell: number, dpr: number): HTMLCanvasElement {
  const atlas = document.createElement('canvas')
  atlas.width = Math.ceil(LEVELS * cell * dpr)
  atlas.height = Math.ceil(cell * dpr)
  const g = atlas.getContext('2d') as CanvasRenderingContext2D
  g.scale(dpr, dpr)
  for (let level = 0; level < LEVELS; level++) {
    const t = (level + 1) / LEVELS
    const [r, gr, b] = colourAt(stops, t)
    g.fillStyle = `rgb(${r},${gr},${b})`
    g.beginPath()
    g.arc(level * cell + cell / 2, cell / 2, 0.6 + t * (cell / 2 - 0.4), 0, Math.PI * 2)
    g.fill()
  }
  return atlas
}

export function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.reduceMotion === 'true'
}

/** Starts drawing into the canvas. Returns a function that stops it. */
export function startForge(canvas: HTMLCanvasElement, options: ForgeOptions): () => void {
  const ctx = canvas.getContext('2d')
  if (!ctx) return () => undefined
  const { width, height, theme, lines = [], cell = 6, font = MONO } = options
  const palette = PALETTES[theme]
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  canvas.width = Math.round(width * dpr)
  canvas.height = Math.round(height * dpr)

  // Fit the design into the canvas, centred.
  const scale = Math.min(width / DESIGN_W, height / DESIGN_H)
  const offX = (width - DESIGN_W * scale) / 2
  const offY = (height - DESIGN_H * scale) / 2
  const columns = Math.floor(width / cell)
  const rows = Math.floor(height / cell)

  // Sample the design at the grid's resolution inside the fitted box.
  const fit = (source: HTMLCanvasElement) => {
    const c = document.createElement('canvas')
    c.width = columns * cell
    c.height = rows * cell
    const g = c.getContext('2d') as CanvasRenderingContext2D
    g.fillStyle = '#000'
    g.fillRect(0, 0, c.width, c.height)
    g.drawImage(source, offX, offY, DESIGN_W * scale, DESIGN_H * scale)
    return c
  }
  const shaped = shape(sample(fit(drawSource(false)), columns, rows), sample(fit(drawSource(true)), columns, rows), columns, rows)
  const atlas = buildAtlas(palette.stops, cell, dpr)
  const cw = cell * dpr

  // Each cell's moment in the opening sweep: a diagonal front with a little scatter.
  const revealAt = new Float32Array(shaped.length)
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < columns; x++) {
      const i = y * columns + x
      revealAt[i] = ((x + y) / (columns + rows)) * 0.82 + (((x * 31 + y * 17) % 23) / 23) * 0.18
    }
  }

  const textSize = 12
  const drawText = (step: number) => {
    if (lines.length === 0 || scale < 0.6) return
    ctx.save()
    ctx.scale(dpr, dpr)
    ctx.translate(offX, offY)
    ctx.scale(scale, scale)
    ctx.translate(310, 270)
    ctx.rotate((7 * Math.PI) / 180)
    ctx.font = `500 ${textSize}px ${font}`
    ctx.textBaseline = 'middle'
    const x = -125 + 32
    const active = Math.floor(step / 10) % lines.length
    lines.slice(0, 6).forEach(([from, to], i) => {
      const y = -160 + 52 + i * 26
      const on = active === i
      ctx.fillStyle = on ? palette.text : palette.textDim
      ctx.fillText(from, x, y)
      const wFrom = ctx.measureText(from + ' ').width
      ctx.fillStyle = on ? palette.to : palette.toDim
      ctx.fillText('→ ' + to, x + wFrom, y)
    })
    ctx.restore()
  }

  // progress: 0..1 through the opening sweep, or 1 once settled. step: idle frame count.
  const draw = (progress: number, step: number) => {
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    const band = ((step * 0.9) % (columns + rows + 40)) - 20
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < columns; x++) {
        const i = y * columns + x
        let t = shaped[i]
        if (t < 0.08) continue
        if (progress < 1) {
          const lag = progress - revealAt[i]
          if (lag < 0) continue
          // The sweep's front is hot: freshly placed dots start bright and cool down.
          if (lag < 0.12) t = Math.min(1, t + 0.5 * (1 - lag / 0.12))
        } else {
          const d = Math.abs(x + y - band)
          if (d < 10) t = Math.min(1, t + 0.16 * (1 - d / 10))
        }
        const level = Math.min(LEVELS - 1, Math.floor(t * LEVELS))
        ctx.drawImage(atlas, level * cw, 0, cw, cw, x * cw, y * cw, cw, cw)
      }
    }
    if (progress >= 1) drawText(step)
  }

  if (options.still || prefersReducedMotion()) {
    draw(1, 0)
    return () => undefined
  }

  let visible = true
  const observer = new IntersectionObserver(([entry]) => (visible = entry.isIntersecting))
  observer.observe(canvas)
  let frame = 0
  let last = 0
  let step = 0
  const begin = performance.now()
  const sweeping = options.reveal !== false

  const loop = (now: number) => {
    frame = requestAnimationFrame(loop)
    if (!visible || document.hidden) return
    const elapsed = now - begin
    const inSweep = sweeping && elapsed < SWEEP_MS
    if (now - last < 1000 / (inSweep ? SWEEP_FPS : IDLE_FPS)) return
    last = now
    if (inSweep) draw(elapsed / SWEEP_MS, 0)
    else draw(1, step++)
  }
  draw(sweeping ? 0 : 1, 0)
  frame = requestAnimationFrame(loop)
  return () => {
    cancelAnimationFrame(frame)
    observer.disconnect()
  }
}
