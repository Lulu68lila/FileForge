/**
 * Audio and video conversion with the bundled FFmpeg executable.
 *
 * FFmpeg is started directly with an argument array (never through a shell). Inputs are
 * passed as explicit `file:` URLs with the protocol whitelist limited to local files, so
 * a crafted playlist or concat file cannot make FFmpeg read from the network or from
 * other locations. Output is written to FileForge's temp file with an explicit format
 * and `-n` (never overwrite).
 */
import { spawn } from 'node:child_process'
import type { MediaTarget } from '@shared/conversions'
import { CancelledError } from './fsUtils'

export type MediaQuality = 'high' | 'balanced' | 'small'

const MUXER: Record<MediaTarget, string> = {
  mp4: 'mp4',
  webm: 'webm',
  mkv: 'matroska',
  gif: 'gif',
  mp3: 'mp3',
  wav: 'wav',
  m4a: 'ipod',
  ogg: 'ogg',
  flac: 'flac'
}

const pick = <T>(q: MediaQuality, high: T, balanced: T, small: T): T => (q === 'high' ? high : q === 'balanced' ? balanced : small)

/** Encoder arguments for a target and quality preset. */
export function encodeArgs(target: MediaTarget, quality: MediaQuality): string[] {
  switch (target) {
    case 'mp4':
      return ['-c:v', 'libx264', '-preset', 'medium', '-crf', pick(quality, '18', '23', '28'), '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', pick(quality, '192k', '160k', '96k'), '-movflags', '+faststart']
    case 'webm':
      return ['-c:v', 'libvpx-vp9', '-b:v', '0', '-crf', pick(quality, '28', '33', '40'), '-deadline', 'good', '-cpu-used', '4', '-row-mt', '1', '-c:a', 'libopus', '-b:a', pick(quality, '160k', '128k', '80k')]
    case 'mkv':
      // Remux: copies the streams unchanged, fast and lossless.
      return ['-map', '0', '-c', 'copy']
    case 'gif': {
      const width = pick(quality, 960, 640, 400)
      const fps = pick(quality, 15, 12, 10)
      return ['-an', '-vf', `fps=${fps},scale='min(${width},iw)':-2:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4`, '-loop', '0']
    }
    case 'mp3':
      return ['-vn', '-c:a', 'libmp3lame', '-q:a', pick(quality, '0', '2', '5')]
    case 'wav':
      return ['-vn', '-c:a', 'pcm_s16le']
    case 'm4a':
      return ['-vn', '-c:a', 'aac', '-b:a', pick(quality, '256k', '192k', '128k')]
    case 'ogg':
      return ['-vn', '-c:a', 'libvorbis', '-q:a', pick(quality, '7', '5', '3')]
    case 'flac':
      return ['-vn', '-c:a', 'flac']
  }
}

export function buildFfmpegArgs(input: string, output: string, target: MediaTarget, quality: MediaQuality): string[] {
  return [
    '-hide_banner',
    '-nostdin',
    '-n',
    '-protocol_whitelist',
    'file',
    '-i',
    `file:${input}`,
    ...encodeArgs(target, quality),
    '-f',
    MUXER[target],
    `file:${output}`
  ]
}

function parseSeconds(value: string): number {
  const match = /(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(value)
  if (!match) return 0
  return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3])
}

/** Turns FFmpeg's stderr into a short, readable error. */
export function describeFfmpegError(stderr: string): string {
  const lines = stderr.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  const interesting = lines.reverse().find((l) => /Invalid data|could not find|does not contain|No such file|Permission denied|not supported|Error|Invalid/i.test(l))
  if (!interesting) return 'The media file could not be converted (it may be damaged or use an unsupported codec)'
  if (/Invalid data found when processing input/i.test(interesting)) return 'Not a readable audio or video file (or the file is damaged)'
  if (/does not contain any stream|Output file .* does not contain/i.test(interesting)) return 'The file has no audio or video stream to convert'
  if (/matches no streams|Stream map/i.test(interesting)) return 'The file has no stream of the requested kind (e.g. no audio track)'
  return interesting.replace(/^\[[^\]]+\]\s*/, '').slice(0, 200)
}

export interface RunFfmpegOptions {
  signal?: AbortSignal
  onProgress?: (fraction: number | null) => void
}

export function runFfmpeg(ffmpegPath: string, args: string[], options: RunFfmpegOptions = {}): Promise<void> {
  return new Promise((resolve, reject) => {
    if (options.signal?.aborted) {
      reject(new CancelledError())
      return
    }
    const child = spawn(ffmpegPath, args, { windowsHide: true, shell: false, stdio: ['ignore', 'ignore', 'pipe'] })
    let stderr = ''
    let duration = 0
    const onAbort = () => child.kill()
    options.signal?.addEventListener('abort', onAbort, { once: true })
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (chunk: string) => {
      stderr = (stderr + chunk).slice(-20_000)
      if (!duration) {
        const d = /Duration:\s*(\d+:\d+:\d+(?:\.\d+)?)/.exec(stderr)
        if (d) duration = parseSeconds(d[1])
      }
      const times = [...chunk.matchAll(/time=\s*(\d+:\d+:\d+(?:\.\d+)?)/g)]
      if (times.length && duration > 0) options.onProgress?.(Math.min(1, parseSeconds(times[times.length - 1][1]) / duration))
    })
    child.on('error', (error) => {
      options.signal?.removeEventListener('abort', onAbort)
      reject(new Error(`FFmpeg could not start: ${error.message}`))
    })
    child.on('close', (code) => {
      options.signal?.removeEventListener('abort', onAbort)
      if (options.signal?.aborted) reject(new CancelledError())
      // With -n FFmpeg exits 0 without writing when the output exists; that is not a success.
      else if (code === 0 && /already exists\. Exiting/i.test(stderr)) reject(new Error('The output file already exists'))
      else if (code === 0) resolve()
      else reject(new Error(describeFfmpegError(stderr)))
    })
  })
}
