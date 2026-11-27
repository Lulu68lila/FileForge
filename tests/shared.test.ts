import { describe, expect, it } from 'vitest'
import { applyRenameRules, buildRenamePreview, createRule, type RenameSource } from '@shared/renameRules'
import { chunkPages, describePages, parsePageRanges } from '@shared/pageRanges'
import { sanitizeFileName, validateFileName, validateRelativeFolder } from '@shared/fileName'
import { resolveDestination, defaultOrganizerConfig } from '@shared/organizerRules'
import { formatBytes, savingsPercent, formatDateToken } from '@shared/format'
import { decodeMediaPath, encodeMediaPath } from '@shared/ipc'
import type { RenameRule } from '@shared/schemas'

const src = (name: string, dir = 'C:\\photos'): RenameSource => ({
  path: `${dir}\\${name}`,
  dir,
  name,
  modified: new Date(2024, 4, 17, 9, 30, 5).getTime(),
  created: new Date(2023, 0, 2).getTime()
})

function rule<T extends RenameRule['type']>(type: T, patch: Partial<Extract<RenameRule, { type: T }>> = {}): RenameRule {
  return { ...createRule(type), ...patch } as RenameRule
}

describe('rename rules', () => {
  const now = new Date(2025, 0, 1).getTime()

  it('adds prefix and suffix around the base name, keeping the extension', () => {
    const rules = [rule('prefix', { text: 'trip_' }), rule('suffix', { text: '_final' })]
    expect(applyRenameRules(src('IMG 001.JPG'), 0, rules, now)).toBe('trip_IMG 001_final.JPG')
  })

  it('replaces text case-insensitively by default and supports regex', () => {
    expect(applyRenameRules(src('Holiday-holiday.png'), 0, [rule('replace', { find: 'holiday', replace: 'Trip' })], now)).toBe('Trip-Trip.png')
    expect(applyRenameRules(src('a1b22c333.txt'), 0, [rule('replace', { find: '\\d+', replace: '#', useRegex: true })], now)).toBe('a#b#c#.txt')
    expect(() => applyRenameRules(src('x.txt'), 0, [rule('replace', { find: '(', useRegex: true })], now)).toThrow(/Invalid regular expression/)
  })

  it('removes characters by mode', () => {
    expect(applyRenameRules(src('abcdef.txt'), 0, [rule('remove', { mode: 'first', count: 2 })], now)).toBe('cdef.txt')
    expect(applyRenameRules(src('abcdef.txt'), 0, [rule('remove', { mode: 'last', count: 2 })], now)).toBe('abcd.txt')
    expect(applyRenameRules(src('abcdef.txt'), 0, [rule('remove', { mode: 'range', from: 2, to: 3 })], now)).toBe('adef.txt')
    expect(applyRenameRules(src('a1 b2.txt'), 0, [rule('remove', { mode: 'digits' })], now)).toBe('a b.txt')
    expect(applyRenameRules(src('a b  c.txt'), 0, [rule('remove', { mode: 'spaces' })], now)).toBe('abc.txt')
    expect(applyRenameRules(src('a#b!c.txt'), 0, [rule('remove', { mode: 'symbols' })], now)).toBe('abc.txt')
  })

  it('numbers sequentially with padding and step', () => {
    const r = [rule('numbering', { start: 1, step: 2, padding: 3, position: 'suffix', separator: '-' })]
    expect(applyRenameRules(src('a.txt'), 0, r, now)).toBe('a-001.txt')
    expect(applyRenameRules(src('a.txt'), 4, r, now)).toBe('a-009.txt')
  })

  it('adds dates from file metadata or today', () => {
    expect(applyRenameRules(src('a.txt'), 0, [rule('date', { source: 'modified', format: 'YYYYMMDD', position: 'prefix', separator: '_' })], now)).toBe('20240517_a.txt')
    expect(applyRenameRules(src('a.txt'), 0, [rule('date', { source: 'today', format: 'YYYY-MM-DD', position: 'suffix', separator: ' ' })], now)).toBe('a 2025-01-01.txt')
  })

  it('changes capitalization', () => {
    expect(applyRenameRules(src('my FILE name.txt'), 0, [rule('case', { mode: 'title' })], now)).toBe('My File Name.txt')
    expect(applyRenameRules(src('My File Name.txt'), 0, [rule('case', { mode: 'kebab' })], now)).toBe('my-file-name.txt')
    expect(applyRenameRules(src('My File Name.txt'), 0, [rule('case', { mode: 'snake' })], now)).toBe('my_file_name.txt')
    expect(applyRenameRules(src('HELLO world.txt'), 0, [rule('case', { mode: 'sentence' })], now)).toBe('Hello world.txt')
  })

  it('applies custom patterns with tokens', () => {
    const r = [rule('pattern', { pattern: '{date:YYYY}-{n:4}-{original}' })]
    expect(applyRenameRules(src('photo.jpg'), 2, r, now)).toBe('2024-0003-photo.jpg')
  })

  it('changes extensions', () => {
    expect(applyRenameRules(src('a.JPEG'), 0, [rule('extension', { mode: 'lower' })], now)).toBe('a.jpeg')
    expect(applyRenameRules(src('a.jpeg'), 0, [rule('extension', { mode: 'set', value: '.jpg' })], now)).toBe('a.jpg')
  })

  it('ignores disabled rules', () => {
    expect(applyRenameRules(src('a.txt'), 0, [{ ...rule('prefix', { text: 'x' }), enabled: false }], now)).toBe('a.txt')
  })
})

describe('rename preview conflict detection', () => {
  it('flags duplicates within the batch', () => {
    const preview = buildRenamePreview([src('a.txt'), src('b.txt')], [rule('pattern', { pattern: 'same' })], new Map())
    expect(preview.conflicts).toBe(2)
    expect(preview.items.every((i) => i.status === 'conflict')).toBe(true)
  })

  it('flags collisions with existing files on disk (case-insensitive)', () => {
    const existing = new Map([['c:\\photos', new Set(['a.txt', 'taken.txt'])]])
    const preview = buildRenamePreview([src('a.txt')], [rule('pattern', { pattern: 'TAKEN' })], existing)
    expect(preview.items[0].status).toBe('conflict')
  })

  it('allows swaps and case-only renames', () => {
    const existing = new Map([['c:\\photos', new Set(['a.txt', 'b.txt'])]])
    const swap = buildRenamePreview([src('a.txt'), src('b.txt')], [rule('replace', { find: 'a', replace: 'TMP' }), rule('replace', { find: 'b', replace: 'a' }), rule('replace', { find: 'TMP', replace: 'b', matchCase: true })], existing)
    expect(swap.items.map((i) => i.newName)).toEqual(['b.txt', 'a.txt'])
    expect(swap.conflicts).toBe(0)
    const caseOnly = buildRenamePreview([src('a.txt')], [rule('case', { mode: 'upper' })], existing)
    expect(caseOnly.items[0]).toMatchObject({ newName: 'A.txt', status: 'ok' })
  })

  it('flags names Windows does not allow', () => {
    const preview = buildRenamePreview([src('a.txt'), src('b.txt')], [rule('pattern', { pattern: '{name}:?' })], new Map())
    expect(preview.invalid).toBe(2)
    const reserved = buildRenamePreview([src('a.txt')], [rule('pattern', { pattern: 'CON' })], new Map())
    expect(reserved.items[0].status).toBe('invalid')
  })

  it('marks unchanged names', () => {
    const preview = buildRenamePreview([src('a.txt')], [], new Map())
    expect(preview.items[0].status).toBe('unchanged')
    expect(preview.changed).toBe(0)
  })
})

describe('page ranges', () => {
  it('parses single pages, ranges and open ranges into groups', () => {
    expect(parsePageRanges('1-3, 5, 8-', 10)).toEqual([[0, 1, 2], [4], [7, 8, 9]])
    expect(parsePageRanges('-2', 5)).toEqual([[0, 1]])
  })

  it('rejects invalid or out-of-range input', () => {
    expect(() => parsePageRanges('', 5)).toThrow()
    expect(() => parsePageRanges('0', 5)).toThrow(/start at 1/)
    expect(() => parsePageRanges('6', 5)).toThrow(/outside/)
    expect(() => parsePageRanges('4-2', 5)).toThrow(/ends before/)
    expect(() => parsePageRanges('abc', 5)).toThrow(/not a valid/)
    expect(() => parsePageRanges('1 2', 5)).toThrow(/not a valid/)
  })

  it('chunks and describes pages', () => {
    expect(chunkPages(5, 2)).toEqual([[0, 1], [2, 3], [4]])
    expect(describePages([0, 1, 2, 4, 6, 7])).toBe('1-3, 5, 7-8')
  })
})

describe('file names', () => {
  it('validates Windows names', () => {
    expect(validateFileName('report.pdf')).toBeNull()
    expect(validateFileName('a<b.txt')).not.toBeNull()
    expect(validateFileName('name.')).not.toBeNull()
    expect(validateFileName('nul.txt')).not.toBeNull()
    expect(validateFileName('')).not.toBeNull()
    expect(validateFileName('x'.repeat(256))).not.toBeNull()
  })

  it('sanitizes output names', () => {
    expect(sanitizeFileName('a/b:c?.pdf')).toBe('a_b_c_.pdf')
    expect(sanitizeFileName('   ')).toBe('output')
    expect(sanitizeFileName('CON')).toBe('_CON')
  })

  it('validates relative organizer folders', () => {
    expect(validateRelativeFolder('Photos/2024')).toBeNull()
    expect(validateRelativeFolder('../escape')).not.toBeNull()
    expect(validateRelativeFolder('a/./b')).not.toBeNull()
  })
})

describe('organizer rules', () => {
  const file = { name: 'Report.PDF', modified: new Date(2024, 2, 9).getTime(), created: new Date(2021, 6, 1).getTime() }

  it('groups by category, extension and dates', () => {
    expect(resolveDestination(file, defaultOrganizerConfig)).toBe('Documents')
    expect(resolveDestination(file, { ...defaultOrganizerConfig, mode: 'extension' })).toBe('PDF')
    expect(resolveDestination(file, { ...defaultOrganizerConfig, mode: 'modified', dateFormat: 'YYYY/MM' })).toBe('2024/03')
    expect(resolveDestination(file, { ...defaultOrganizerConfig, mode: 'created', dateFormat: 'YYYY' })).toBe('2021')
  })

  it('handles unmatched files and custom rules first', () => {
    const unknown = { ...file, name: 'thing.xyz' }
    expect(resolveDestination(unknown, defaultOrganizerConfig)).toBe('Other')
    expect(resolveDestination(unknown, { ...defaultOrganizerConfig, unmatched: 'leave' })).toBeNull()
    const custom = {
      ...defaultOrganizerConfig,
      customRules: [{ id: '1', enabled: true, match: 'nameContains' as const, value: 'report', folder: 'Work/Reports' }]
    }
    expect(resolveDestination(file, custom)).toBe('Work/Reports')
    const unsafe = { ...custom, customRules: [{ ...custom.customRules[0], folder: '../../Windows' }] }
    expect(resolveDestination(file, unsafe)).toBeNull()
  })
})

describe('formatting and media tokens', () => {
  it('formats sizes and savings', () => {
    expect(formatBytes(0)).toBe('0 B')
    expect(formatBytes(1536)).toBe('1.5 KB')
    expect(savingsPercent(200, 50)).toBe(75)
    expect(savingsPercent(0, 10)).toBe(0)
    expect(formatDateToken(new Date(2024, 0, 5, 7, 8, 9).getTime(), 'YYYY-MM-DD_HH-mm-ss')).toBe('2024-01-05_07-08-09')
  })

  it('round-trips unicode paths through the media token', () => {
    const path = 'C:\\Users\\Zoë\\Photos 2024\\été #1 ?.png'
    expect(decodeMediaPath(encodeMediaPath(path))).toBe(path)
    expect(encodeMediaPath(path)).not.toMatch(/[+/=]/)
  })
})
