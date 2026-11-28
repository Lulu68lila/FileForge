/**
 * What the File Converter can turn into what. Shared by the UI (to show which files a
 * target applies to) and the main process (which re-checks every file before working).
 */

export const DOCUMENT_TARGETS = ['pdf', 'html', 'txt', 'png', 'jpeg'] as const
export type DocumentTarget = (typeof DOCUMENT_TARGETS)[number]

export const DATA_TARGETS = ['csv', 'tsv', 'json', 'xlsx'] as const
export type DataTarget = (typeof DATA_TARGETS)[number]

export const MEDIA_TARGETS = ['mp4', 'webm', 'mkv', 'gif', 'mp3', 'wav', 'm4a', 'ogg', 'flac'] as const
export type MediaTarget = (typeof MEDIA_TARGETS)[number]

export const DOCUMENT_INPUTS: Record<string, DocumentTarget[]> = {
  docx: ['pdf', 'html', 'txt'],
  md: ['pdf', 'html', 'txt'],
  markdown: ['pdf', 'html', 'txt'],
  html: ['pdf', 'txt'],
  htm: ['pdf', 'txt'],
  txt: ['pdf', 'html'],
  pdf: ['txt', 'png', 'jpeg']
}

export const DATA_INPUTS = ['csv', 'tsv', 'json', 'xlsx'] as const

export const VIDEO_INPUTS = ['mp4', 'mov', 'mkv', 'avi', 'webm', 'wmv', 'flv', 'm4v', 'mpg', 'mpeg', '3gp', 'ts'] as const
export const AUDIO_INPUTS = ['mp3', 'wav', 'flac', 'aac', 'ogg', 'm4a', 'wma', 'opus', 'aiff'] as const

export const VIDEO_TARGETS: MediaTarget[] = ['mp4', 'webm', 'mkv', 'gif']
export const AUDIO_TARGETS: MediaTarget[] = ['mp3', 'wav', 'm4a', 'ogg', 'flac']

export function documentTargetsFor(ext: string): DocumentTarget[] {
  return DOCUMENT_INPUTS[ext.toLowerCase()] ?? []
}

export function dataTargetsFor(ext: string): DataTarget[] {
  const e = ext.toLowerCase()
  return (DATA_INPUTS as readonly string[]).includes(e) ? DATA_TARGETS.filter((t) => t !== e) : []
}

export function isVideo(ext: string): boolean {
  return (VIDEO_INPUTS as readonly string[]).includes(ext.toLowerCase())
}

export function isAudio(ext: string): boolean {
  return (AUDIO_INPUTS as readonly string[]).includes(ext.toLowerCase())
}

/** Video inputs can go to every target (audio targets extract the soundtrack); audio only to audio. */
export function mediaTargetsFor(ext: string): MediaTarget[] {
  if (isVideo(ext)) return [...VIDEO_TARGETS, ...AUDIO_TARGETS]
  if (isAudio(ext)) return AUDIO_TARGETS.filter((t) => t !== ext.toLowerCase())
  return []
}

/** File extension written for a target. */
export function outputExtension(target: string): string {
  return target === 'jpeg' ? 'jpg' : target
}

export function targetLabel(target: string): string {
  switch (target) {
    case 'jpeg':
      return 'JPG'
    case 'txt':
      return 'Text'
    case 'xlsx':
      return 'Excel'
    default:
      return target.toUpperCase()
  }
}
