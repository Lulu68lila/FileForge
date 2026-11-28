import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { readFile, stat, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import ExcelJS from 'exceljs'
import sharp from 'sharp'
import { parseDelimited, readTable, stringifyDelimited, tableFromJson, tableToJson, writeTable } from '@services/dataService'
import { documentToHtml, documentToText, htmlToText, stripActiveContent } from '@services/documentService'
import { buildFfmpegArgs, describeFfmpegError, runFfmpeg } from '@services/mediaService'
import { extractPdfText, pdfPageCount, renderPdfPages } from '@services/pdfRender'
import { dataTargetsFor, documentTargetsFor, mediaTargetsFor } from '@shared/conversions'
import { makePdf, makeTempDir, writeText } from './helpers'

const require = createRequire(import.meta.url)
const ffmpeg = require('ffmpeg-static') as string

let dir: string
let cleanup: () => Promise<void>

beforeEach(async () => {
  ;({ dir, cleanup } = await makeTempDir())
})
afterEach(async () => cleanup())

describe('conversion matrix', () => {
  it('lists the right targets per input', () => {
    expect(documentTargetsFor('docx')).toEqual(['pdf', 'html', 'txt'])
    expect(documentTargetsFor('pdf')).toEqual(['txt', 'png', 'jpeg'])
    expect(documentTargetsFor('exe')).toEqual([])
    expect(dataTargetsFor('csv')).toEqual(['tsv', 'json', 'xlsx'])
    expect(mediaTargetsFor('mp4')).toContain('mp3')
    expect(mediaTargetsFor('mp3')).not.toContain('mp4')
    expect(mediaTargetsFor('wav')).not.toContain('wav')
  })
})

describe('data conversions', () => {
  it('parses RFC 4180 CSV including quotes, commas and newlines in fields', () => {
    const rows = parseDelimited('name,note\r\n"Doe, Jane","said ""hi""\nthen left"\r\nBob,ok\r\n', ',')
    expect(rows).toEqual([
      ['name', 'note'],
      ['Doe, Jane', 'said "hi"\nthen left'],
      ['Bob', 'ok']
    ])
    expect(() => parseDelimited('"open', ',')).toThrow(/quoted/)
  })

  it('round-trips CSV → JSON → CSV with typed values', async () => {
    const csv = await writeText(join(dir, 'people.csv'), 'name,age,active\nZoë,31,true\n"Smith, J",42,false\n')
    const table = await readTable(csv, 'csv')
    expect(tableToJson(table)).toEqual([
      { name: 'Zoë', age: 31, active: true },
      { name: 'Smith, J', age: 42, active: false }
    ])
    expect(stringifyDelimited(table, ',')).toContain('"Smith, J"')
  })

  it('detects semicolon-separated CSV', async () => {
    const csv = await writeText(join(dir, 'eu.csv'), 'a;b\n1,5;2\n')
    expect((await readTable(csv, 'csv')).rows).toEqual([['1,5', '2']])
  })

  it('writes and reads Excel workbooks', async () => {
    const json = await writeText(join(dir, 'in.json'), JSON.stringify([{ city: 'Lyon', pop: 522250 }, { city: 'Nice', pop: 342669, extra: { a: 1 } }]))
    const table = await readTable(json, 'json')
    expect(table.headers).toEqual(['city', 'pop', 'extra'])
    const out = join(dir, 'out.xlsx')
    await writeTable(table, 'xlsx', out)
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.readFile(out)
    expect(wb.worksheets[0].getCell('A2').value).toBe('Lyon')
    expect(wb.worksheets[0].getCell('B2').value).toBe(522250)
    const back = await readTable(out, 'xlsx')
    expect(back.rows[1]).toEqual(['Nice', '342669', '{"a":1}'])
  })

  it('reports invalid inputs clearly', async () => {
    await expect(readTable(await writeText(join(dir, 'bad.json'), '{oops'), 'json')).rejects.toThrow(/Not valid JSON/)
    await expect(readTable(await writeText(join(dir, 'num.json'), '42'), 'json')).rejects.toThrow(/array of objects/)
    await expect(readTable(await writeText(join(dir, 'fake.xlsx'), 'not a zip'), 'xlsx')).rejects.toThrow(/Not a valid Excel/)
    await expect(readTable(await writeText(join(dir, 'empty.csv'), ''), 'csv')).rejects.toThrow(/empty/)
    expect(() => tableFromJson([1, 2])).toThrow()
  })
})

describe('document conversions', () => {
  it('converts Markdown and text to HTML and back to text', async () => {
    const md = await writeText(join(dir, 'notes.md'), '# Title\n\nSome **bold** text.\n\n- one\n- two\n\n<script>alert(1)</script>')
    const html = await documentToHtml(md, 'md')
    expect(html).toContain('<h1')
    expect(html).toContain('<strong>bold</strong>')
    expect(html).not.toContain('<script>alert')
    expect(await documentToText(md, 'md')).toMatch(/Title[\s\S]*bold text[\s\S]*• one/)
    const txt = await writeText(join(dir, 'a.txt'), 'x < y & z')
    expect(await documentToHtml(txt, 'txt')).toContain('x &lt; y &amp; z')
  })

  it('reads real .docx files and rejects fake ones', async () => {
    // Build a minimal valid .docx with exceljs's zip dependency-free approach: use mammoth's own test? Write via JSZip.
    const JSZip = require('jszip')
    const zip = new JSZip()
    zip.file('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>')
    zip.file('_rels/.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>')
    zip.file('word/document.xml', '<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Bonjour FileForge</w:t></w:r></w:p></w:body></w:document>')
    const docx = join(dir, 'letter.docx')
    await writeFile(docx, await zip.generateAsync({ type: 'nodebuffer' }))
    expect(await documentToText(docx, 'docx')).toBe('Bonjour FileForge')
    expect(await documentToHtml(docx, 'docx')).toContain('<p>Bonjour FileForge</p>')
    const fake = await writeText(join(dir, 'fake.docx'), 'nope')
    await expect(documentToHtml(fake, 'docx')).rejects.toThrow(/Not a valid Word document/)
  })

  it('strips active content and decodes entities', () => {
    expect(stripActiveContent('<p onclick="x()">a</p><iframe src="x"></iframe><a href="javascript:evil()">l</a>')).toBe('<p>a</p><a href="#">l</a>')
    expect(htmlToText('<p>A&amp;B&#233;</p><br>c')).toBe('A&Bé\n\nc')
  })
})

describe('PDF text and images', () => {
  it('extracts text, counts pages and renders pages to images', async () => {
    const pdf = await makePdf(join(dir, 'doc.pdf'), 2)
    expect(await pdfPageCount(pdf)).toBe(2)
    expect(await extractPdfText(pdf)).toMatch(/Page 1[\s\S]*Page 2/)
    const outs = [join(dir, 'p1.png'), join(dir, 'p2.png')]
    const sizes = await renderPdfPages(pdf, outs, { format: 'png', scale: 2 }, () => undefined)
    expect(sizes).toHaveLength(2)
    const meta = await sharp(outs[0]).metadata()
    expect(meta.format).toBe('png')
    expect(meta.width).toBe(602) // (300 + 1) pt × 2
    await expect(pdfPageCount(await writeText(join(dir, 'x.pdf'), 'not a pdf'))).rejects.toThrow(/not a valid PDF/)
  })
})

describe('audio and video (FFmpeg)', () => {
  it('converts audio and video, extracts audio, and reports bad input', async () => {
    const wav = join(dir, 'tone.wav')
    const mp4 = join(dir, 'clip.mp4')
    execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', wav])
    execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=size=160x120:rate=10:duration=2', '-f', 'lavfi', '-i', 'sine=duration=2', '-shortest', '-pix_fmt', 'yuv420p', mp4])

    const progress: (number | null)[] = []
    const mp3 = join(dir, 'tone.mp3')
    await runFfmpeg(ffmpeg, buildFfmpegArgs(wav, mp3, 'mp3', 'balanced'), { onProgress: (p) => progress.push(p) })
    expect((await stat(mp3)).size).toBeGreaterThan(1000)
    expect(progress.length).toBeGreaterThan(0)

    const audioFromVideo = join(dir, 'clip.m4a')
    await runFfmpeg(ffmpeg, buildFfmpegArgs(mp4, audioFromVideo, 'm4a', 'small'))
    expect((await stat(audioFromVideo)).size).toBeGreaterThan(500)

    const gif = join(dir, 'clip.gif')
    await runFfmpeg(ffmpeg, buildFfmpegArgs(mp4, gif, 'gif', 'small'))
    expect((await sharp(gif).metadata()).format).toBe('gif')

    // Never overwrites: -n refuses an existing output.
    await expect(runFfmpeg(ffmpeg, buildFfmpegArgs(wav, mp3, 'mp3', 'balanced'))).rejects.toThrow()
    expect((await readFile(mp3)).length).toBeGreaterThan(1000)

    const bad = await writeText(join(dir, 'bad.mp4'), 'garbage')
    await expect(runFfmpeg(ffmpeg, buildFfmpegArgs(bad, join(dir, 'bad.mp3'), 'mp3', 'balanced'))).rejects.toThrow(/Not a readable|could not be converted|Invalid/i)
  }, 60_000)

  it('cancels a running conversion', async () => {
    const wav = join(dir, 'long.wav')
    execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=duration=120', wav])
    const controller = new AbortController()
    const run = runFfmpeg(ffmpeg, buildFfmpegArgs(wav, join(dir, 'long.flac'), 'flac', 'high'), { signal: controller.signal })
    setTimeout(() => controller.abort(), 50)
    await expect(run).rejects.toThrow(/cancel/i)
  }, 30_000)

  it('summarizes FFmpeg errors', () => {
    expect(describeFfmpegError('blah\nfoo.mp4: Invalid data found when processing input\n')).toMatch(/Not a readable/)
  })
})
