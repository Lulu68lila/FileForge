/**
 * Tabular data conversions between CSV, TSV, JSON and Excel (.xlsx). Everything goes
 * through one table model so every pair of formats behaves the same way.
 */
import { readFile, writeFile } from 'node:fs/promises'
import ExcelJS from 'exceljs'
import type { DataTarget } from '@shared/conversions'

export interface Table {
  headers: string[]
  rows: string[][]
}

export class DataFormatError extends Error {}

const MAX_BYTES = 200 * 1024 * 1024

/** RFC 4180 parser: quoted fields, escaped quotes, newlines inside quotes, CRLF. */
export function parseDelimited(text: string, delimiter: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i++
        } else quoted = false
      } else field += c
      continue
    }
    if (c === '"' && field === '') quoted = true
    else if (c === delimiter) {
      row.push(field)
      field = ''
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      row.push(field)
      rows.push(row)
      row = []
      field = ''
    } else field += c
  }
  if (quoted) throw new DataFormatError('The file ends inside a quoted field')
  if (field !== '' || row.length > 0) {
    row.push(field)
    rows.push(row)
  }
  return rows.filter((r) => !(r.length === 1 && r[0] === ''))
}

export function stringifyDelimited(table: Table, delimiter: string): string {
  const escape = (value: string) =>
    /["\r\n]/.test(value) || value.includes(delimiter) || /^\s|\s$/.test(value) ? `"${value.replace(/"/g, '""')}"` : value
  const lines = [table.headers, ...table.rows].map((r) => r.map(escape).join(delimiter))
  return `${lines.join('\r\n')}\r\n`
}

function cell(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

/** JSON array of objects (or of arrays) → table. Nested values become JSON text. */
export function tableFromJson(value: unknown): Table {
  const list = Array.isArray(value) ? value : value && typeof value === 'object' ? [value] : null
  if (!list) throw new DataFormatError('JSON must be an array of objects (or a single object) to become a table')
  if (list.length > 0 && list.every((r) => Array.isArray(r))) {
    const [headers, ...rows] = list as unknown[][]
    return { headers: headers.map(cell), rows: rows.map((r) => r.map(cell)) }
  }
  const headers: string[] = []
  const seen = new Set<string>()
  for (const item of list) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new DataFormatError('Every item in the JSON array must be an object')
    for (const key of Object.keys(item)) if (!seen.has(key)) {
      seen.add(key)
      headers.push(key)
    }
  }
  return { headers, rows: list.map((item) => headers.map((h) => cell((item as Record<string, unknown>)[h]))) }
}

/** Table → array of objects; numbers and booleans that round-trip exactly keep their type. */
export function tableToJson(table: Table): Record<string, unknown>[] {
  const typed = (v: string): unknown => {
    if (v === '') return ''
    if (v === 'true' || v === 'false') return v === 'true'
    if (/^-?(0|[1-9]\d*)(\.\d+)?$/.test(v) && String(Number(v)) === v) return Number(v)
    return v
  }
  return table.rows.map((r) => Object.fromEntries(table.headers.map((h, i) => [h || `column${i + 1}`, typed(r[i] ?? '')])))
}

function normalize(rows: string[][]): Table {
  if (rows.length === 0) return { headers: [], rows: [] }
  const width = Math.max(...rows.map((r) => r.length))
  const pad = (r: string[]) => [...r, ...Array(width - r.length).fill('')]
  return { headers: pad(rows[0]), rows: rows.slice(1).map(pad) }
}

export async function readTable(path: string, ext: string): Promise<Table> {
  const buffer = await readFile(path)
  if (buffer.length === 0) throw new DataFormatError('File is empty')
  if (buffer.length > MAX_BYTES) throw new DataFormatError('The file is too large to convert (over 200 MB)')
  switch (ext) {
    case 'csv':
    case 'tsv': {
      const text = buffer.toString('utf8').replace(/^﻿/, '')
      let delimiter = ext === 'tsv' ? '\t' : ','
      // Many European CSV exports use semicolons.
      if (ext === 'csv') {
        const firstLine = text.slice(0, text.search(/\r?\n/) >>> 0 || text.length)
        if ((firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0)) delimiter = ';'
      }
      return normalize(parseDelimited(text, delimiter))
    }
    case 'json': {
      let value: unknown
      try {
        value = JSON.parse(buffer.toString('utf8').replace(/^﻿/, ''))
      } catch (error) {
        throw new DataFormatError(`Not valid JSON (${(error as Error).message.slice(0, 80)})`)
      }
      return tableFromJson(value)
    }
    case 'xlsx': {
      const workbook = new ExcelJS.Workbook()
      try {
        await workbook.xlsx.load(buffer as unknown as ArrayBuffer)
      } catch {
        throw new DataFormatError('Not a valid Excel workbook (.xlsx) or the file is damaged')
      }
      const sheet = workbook.worksheets[0]
      if (!sheet) throw new DataFormatError('The workbook has no worksheets')
      const rows: string[][] = []
      sheet.eachRow({ includeEmpty: false }, (row) => {
        const values = (row.values as unknown[]).slice(1)
        rows.push(values.map((v) => {
          if (v instanceof Date) return v.toISOString()
          if (v && typeof v === 'object') {
            const o = v as { text?: string; result?: unknown; richText?: { text: string }[] }
            if (o.richText) return o.richText.map((t) => t.text).join('')
            if (o.text !== undefined) return String(o.text)
            if (o.result !== undefined) return cell(o.result)
          }
          return cell(v)
        }))
      })
      return normalize(rows)
    }
    default:
      throw new DataFormatError(`.${ext} is not a supported data format`)
  }
}

export async function writeTable(table: Table, target: DataTarget, path: string): Promise<void> {
  switch (target) {
    case 'csv':
      // BOM so Excel opens UTF-8 CSV files with accents correctly.
      return writeFile(path, `﻿${stringifyDelimited(table, ',')}`, 'utf8')
    case 'tsv':
      return writeFile(path, stringifyDelimited(table, '\t'), 'utf8')
    case 'json':
      return writeFile(path, `${JSON.stringify(tableToJson(table), null, 2)}\n`, 'utf8')
    case 'xlsx': {
      const workbook = new ExcelJS.Workbook()
      workbook.creator = 'FileForge'
      const sheet = workbook.addWorksheet('Sheet1')
      sheet.addRow(table.headers)
      sheet.getRow(1).font = { bold: true }
      for (const row of table.rows) sheet.addRow(row.map((v) => (/^-?\d+(\.\d+)?$/.test(v) && String(Number(v)) === v ? Number(v) : v)))
      sheet.columns.forEach((column, i) => {
        const longest = Math.max(table.headers[i]?.length ?? 0, ...table.rows.slice(0, 500).map((r) => (r[i] ?? '').length))
        column.width = Math.min(60, Math.max(8, longest + 2))
      })
      await workbook.xlsx.writeFile(path)
      return
    }
  }
}
