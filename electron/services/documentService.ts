/**
 * Document conversions that don't need a browser: DOCX, Markdown, HTML and plain text
 * to HTML or text. Rendering HTML to PDF happens in the main process with Chromium's
 * printer (see electron/main/documents/printToPdf.ts).
 */
import { readFile } from 'node:fs/promises'
import { basename } from 'node:path'
import mammoth from 'mammoth'
import { marked } from 'marked'
import { splitName } from '@shared/fileName'

export class UnsupportedDocumentError extends Error {}

const MAX_TEXT_BYTES = 50 * 1024 * 1024

export function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

/** Removes active content from HTML that is only meant to be read or printed. */
export function stripActiveContent(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script\s*>/gi, '')
    .replace(/<(iframe|object|embed|frame|frameset)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<\/?(iframe|object|embed|frame|frameset)\b[^>]*>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|src)\s*=\s*("|')\s*javascript:[^"']*\2/gi, '$1="#"')
}

/** Wraps body HTML in a printable, readable document. */
export function wrapDocument(title: string, body: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: file:; style-src 'unsafe-inline'; font-src data:" />
<title>${escapeHtml(title)}</title>
<style>
  @page { size: A4; margin: 18mm 16mm; }
  html { color: #1b1b1f; background: #fff; }
  body { font: 11pt/1.55 'Segoe UI', system-ui, sans-serif; max-width: 46em; margin: 0 auto; padding: 24px; }
  h1, h2, h3, h4 { line-height: 1.25; margin: 1.4em 0 0.5em; font-weight: 600; }
  h1 { font-size: 1.8em; } h2 { font-size: 1.4em; } h3 { font-size: 1.15em; }
  p, ul, ol, table, pre, blockquote { margin: 0 0 0.9em; }
  img { max-width: 100%; height: auto; }
  table { border-collapse: collapse; width: 100%; }
  th, td { border: 1px solid #d4d4d8; padding: 4px 8px; text-align: left; vertical-align: top; }
  pre, code { font-family: 'Cascadia Mono', Consolas, monospace; font-size: 0.92em; }
  pre { white-space: pre-wrap; word-wrap: break-word; background: #f4f4f5; padding: 10px 12px; border-radius: 6px; }
  pre.plain { background: none; padding: 0; font-family: inherit; font-size: inherit; }
  blockquote { border-left: 3px solid #d4d4d8; padding-left: 12px; color: #52525b; }
  a { color: #1d4ed8; }
</style>
</head>
<body>
${body}
</body>
</html>`
}

async function readText(path: string): Promise<string> {
  const buffer = await readFile(path)
  if (buffer.length > MAX_TEXT_BYTES) throw new UnsupportedDocumentError('The file is too large to convert (over 50 MB of text)')
  // Honour a UTF-8 BOM; otherwise assume UTF-8 (the common case for these formats).
  return buffer.toString('utf8').replace(/^﻿/, '')
}

/** Converts a supported document into a complete HTML document. */
export async function documentToHtml(path: string, ext: string): Promise<string> {
  const title = splitName(basename(path)).base
  switch (ext) {
    case 'docx': {
      let result
      try {
        result = await mammoth.convertToHtml({ path })
      } catch (error) {
        throw new UnsupportedDocumentError(`Not a valid Word document (.docx) or the file is damaged (${(error as Error).message.slice(0, 80)})`)
      }
      return wrapDocument(title, stripActiveContent(result.value))
    }
    case 'md':
    case 'markdown': {
      const html = await marked.parse(await readText(path), { async: true, gfm: true })
      return wrapDocument(title, stripActiveContent(html))
    }
    case 'html':
    case 'htm':
      return stripActiveContent(await readText(path))
    case 'txt':
      return wrapDocument(title, `<pre class="plain">${escapeHtml(await readText(path))}</pre>`)
    default:
      throw new UnsupportedDocumentError(`.${ext} files cannot be converted to HTML`)
  }
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }

/** Readable plain text from HTML: block elements become line breaks, entities are decoded. */
export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style|head)[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<li[^>]*>/gi, '\n• ')
    .replace(/<\/(p|div|h[1-6]|li|tr|table|blockquote|pre|section|article)>/gi, '\n')
    .replace(/<\/(td|th)>/gi, '\t')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (whole, code: string) => {
      if (code.startsWith('#x') || code.startsWith('#X')) return String.fromCodePoint(Number.parseInt(code.slice(2), 16))
      if (code.startsWith('#')) return String.fromCodePoint(Number.parseInt(code.slice(1), 10))
      return ENTITIES[code.toLowerCase()] ?? whole
    })
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export async function documentToText(path: string, ext: string): Promise<string> {
  if (ext === 'txt') return readText(path)
  if (ext === 'docx') {
    try {
      return (await mammoth.extractRawText({ path })).value.trim()
    } catch (error) {
      throw new UnsupportedDocumentError(`Not a valid Word document (.docx) or the file is damaged (${(error as Error).message.slice(0, 80)})`)
    }
  }
  return htmlToText(await documentToHtml(path, ext))
}
