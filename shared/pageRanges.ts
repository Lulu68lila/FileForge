/**
 * Parses page range expressions such as "1-3, 5, 8-" into zero-based page index groups.
 * Each comma-separated part becomes one group (one output document when splitting).
 */
export function parsePageRanges(input: string, pageCount: number): number[][] {
  if (pageCount < 1) throw new Error('Document has no pages')
  const parts = input
    .split(/[,;]/)
    .map((p) => p.trim())
    .filter(Boolean)
  if (parts.length === 0) throw new Error('Enter at least one page or range, e.g. "1-3, 5"')

  return parts.map((part) => {
    const match = /^(\d*)\s*(-)?\s*(\d*)$/.exec(part)
    if (!match || (match[1] === '' && match[3] === '') || (!match[2] && match[3] !== '')) {
      throw new Error(`"${part}" is not a valid page or range`)
    }
    const isRange = match[2] === '-'
    const start = match[1] === '' ? 1 : Number(match[1])
    const end = isRange ? (match[3] === '' ? pageCount : Number(match[3])) : start
    if (start < 1 || end < 1) throw new Error(`Pages start at 1 ("${part}")`)
    if (start > pageCount || end > pageCount) {
      throw new Error(`"${part}" is outside the document (1-${pageCount})`)
    }
    if (end < start) throw new Error(`"${part}" ends before it starts`)
    const group: number[] = []
    for (let i = start; i <= end; i++) group.push(i - 1)
    return group
  })
}

export function chunkPages(pageCount: number, size: number): number[][] {
  const groups: number[][] = []
  for (let i = 0; i < pageCount; i += size) {
    groups.push(Array.from({ length: Math.min(size, pageCount - i) }, (_, k) => i + k))
  }
  return groups
}

/** Compact human label for a list of zero-based indices: [0,1,2,4] -> "1-3, 5". */
export function describePages(indices: number[]): string {
  if (indices.length === 0) return ''
  const sorted = [...new Set(indices)].sort((a, b) => a - b)
  const out: string[] = []
  let start = sorted[0]
  let prev = sorted[0]
  for (let i = 1; i <= sorted.length; i++) {
    const cur = sorted[i]
    if (cur === prev + 1) {
      prev = cur
      continue
    }
    out.push(start === prev ? `${start + 1}` : `${start + 1}-${prev + 1}`)
    start = cur
    prev = cur
  }
  return out.join(', ')
}
