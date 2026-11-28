/**
 * Turns a validated JobRequest into an authorized, runnable job.
 *
 * `prepareJob` performs all access checks up front (so an unauthorized request fails
 * immediately with a clear error and nothing starts), then returns a runner that calls
 * the processing services and reports per-item results.
 */
import { stat } from 'node:fs/promises'
import { basename, dirname } from 'node:path'
import type { JobRequest, Settings } from '@shared/schemas'
import type { ItemResult, JobKind, UndoInfo } from '@shared/types'
import { defaultImageOps } from '@shared/schemas'
import { splitName } from '@shared/fileName'
import { chunkPages, parsePageRanges } from '@shared/pageRanges'
import {
  CancelledError,
  abandonOutput,
  commitOutput,
  describeFsError,
  mapLimit,
  reserveOutput,
  writeOutput,
  throwIfCancelled,
  type ReservedOutput
} from '@services/fsUtils'
import { writeFile } from 'node:fs/promises'
import { processImage } from '@services/imageService'
import { documentToHtml, documentToText } from '@services/documentService'
import { readTable, writeTable } from '@services/dataService'
import { buildFfmpegArgs, runFfmpeg } from '@services/mediaService'
import { dataTargetsFor, documentTargetsFor, mediaTargetsFor, outputExtension, targetLabel } from '@shared/conversions'
import { extensionOf } from '@shared/fileTypes'
import { createZip, extractZip } from '@services/zipService'
import { applyRenames, undoPairs } from '@services/renameService'
import { findDuplicates } from '@services/duplicateService'
import { applyOrganize, undoOrganize } from '@services/organizerService'
import type { AccessRegistry } from '../security/accessRegistry'
import type { HistoryStore } from '../stores/historyStore'
import type { JobContext, JobOutcome, JobRunner } from './jobManager'
import type { runPdfTask as RunPdfTask } from '../workers/pdfClient'

export interface RunnerDeps {
  registry: AccessRegistry
  settings: () => Settings
  history: HistoryStore
  runPdf: typeof RunPdfTask
  trash: (path: string) => Promise<void>
  /** Paths reported by duplicate scans this session; only these may be trashed. */
  duplicateCandidates: Set<string>
  /** Undo information for jobs of this session (available even when history is disabled). */
  sessionUndo: Map<string, { title: string; undo: UndoInfo }>
  /** Chromium HTML-to-PDF printing (injected so the runners stay testable without Electron). */
  renderPdf: {
    file: (htmlPath: string) => Promise<Buffer>
    html: (html: string, baseDir: string) => Promise<Buffer>
  }
  /** Absolute path of the bundled FFmpeg executable. */
  ffmpegPath: () => string
}

export interface PreparedJob {
  kind: JobKind
  title: string
  total: number
  runner: JobRunner
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

async function authorizeFiles(registry: AccessRegistry, files: string[]): Promise<string[]> {
  const out: string[] = []
  for (const file of files) out.push(await registry.assertReadable(file))
  return out
}

async function authorizeOutputs(registry: AccessRegistry, requested: string | null, sources: string[]): Promise<void> {
  if (requested) {
    await registry.assertWritableDir(requested)
    return
  }
  const dirs = new Set(sources.map((s) => dirname(s)))
  for (const dir of dirs) await registry.assertWritableDir(dir)
}

async function fileSize(path: string): Promise<number | undefined> {
  try {
    return (await stat(path)).size
  } catch {
    return undefined
  }
}

function pdfErrorMessage(error: unknown): string {
  if (error instanceof CancelledError) throw error
  return error instanceof Error ? error.message : String(error)
}

export async function prepareJob(request: JobRequest, deps: RunnerDeps): Promise<PreparedJob> {
  const { registry } = deps
  const policy = deps.settings().processing.conflictPolicy
  const concurrency = deps.settings().processing.concurrency

  const grantOutputs = async (results: ItemResult[]) => {
    for (const r of results) if (r.output) await registry.grantFile(r.output)
  }

  switch (request.kind) {
    case 'convert.images':
    case 'image.process': {
      const files = await authorizeFiles(registry, request.files)
      await authorizeOutputs(registry, request.outputDir, files)
      const outputDir = request.outputDir ? await registry.assertWritableDir(request.outputDir) : null
      const ops =
        request.kind === 'convert.images'
          ? {
              ...defaultImageOps,
              format: request.format,
              quality: request.quality,
              lossless: request.lossless,
              keepMetadata: request.keepMetadata
            }
          : request.ops
      const suffix = request.kind === 'image.process' ? request.suffix : ''
      const title =
        request.kind === 'convert.images'
          ? `Convert ${plural(files.length, 'image')} to ${request.format.toUpperCase()}`
          : `Process ${plural(files.length, 'image')}`
      return {
        kind: request.kind,
        title,
        total: files.length,
        runner: async (ctx) => {
          ctx.setOutputDir(outputDir ?? dirname(files[0]))
          await mapLimit(
            files,
            concurrency,
            async (file) => {
              ctx.setMessage(basename(file))
              const result = await processImage(file, ops, { outputDir, policy, suffix, signal: ctx.signal })
              if (result.output) await registry.grantFile(result.output)
              ctx.addResult(result)
            },
            ctx.signal
          )
        }
      }
    }

    case 'convert.documents': {
      const files = await authorizeFiles(registry, request.files)
      await authorizeOutputs(registry, request.outputDir, files)
      const target = request.target
      return {
        kind: request.kind,
        title: `Convert ${plural(files.length, 'document')} to ${targetLabel(target)}`,
        total: files.length,
        runner: async (ctx) => {
          ctx.setOutputDir(request.outputDir ?? dirname(files[0]))
          for (const file of files) {
            throwIfCancelled(ctx.signal)
            ctx.setMessage(basename(file))
            const ext = extensionOf(basename(file))
            const inputSize = await fileSize(file)
            const outDir = request.outputDir ?? dirname(file)
            const base = splitName(basename(file)).base
            if (!documentTargetsFor(ext).includes(target)) {
              ctx.addResult({ input: file, status: 'skipped', inputSize, note: `.${ext} files cannot be converted to ${targetLabel(target)}` })
              continue
            }
            try {
              if (ext === 'pdf' && (target === 'png' || target === 'jpeg')) {
                const { pages } = await deps.runPdf({ op: 'pageCount', path: file }, { signal: ctx.signal })
                const width = Math.max(3, String(pages).length)
                const reserved: ReservedOutput[] = []
                try {
                  for (let n = 1; n <= pages; n++) {
                    const r = await reserveOutput(outDir, `${base}_page-${String(n).padStart(width, '0')}.${outputExtension(target)}`, 'rename')
                    if (r) reserved.push(r)
                  }
                  const { sizes } = await deps.runPdf(
                    { op: 'pdfImages', input: file, outputs: reserved.map((r) => r.tempPath), format: target, scale: request.scale },
                    { signal: ctx.signal, onProgress: (done, total) => ctx.setMessage(`${basename(file)} · page ${done} of ${total}`) }
                  )
                  for (const r of reserved) {
                    await commitOutput(r)
                    await registry.grantFile(r.path)
                  }
                  ctx.addResult({
                    input: file,
                    output: reserved[0]?.path,
                    status: 'success',
                    inputSize,
                    outputSize: sizes.reduce((a, b) => a + b, 0),
                    note: `${pages} page image${pages === 1 ? '' : 's'}`
                  })
                } catch (error) {
                  for (const r of reserved) await abandonOutput(r)
                  throw error
                }
                continue
              }
              const name = `${base}.${outputExtension(target)}`
              const output = await writeOutput(outDir, name, policy, async (tempPath) => {
                if (ext === 'pdf' && target === 'txt') {
                  await deps.runPdf({ op: 'pdfText', input: file, output: tempPath }, { signal: ctx.signal })
                } else if (target === 'txt') {
                  const text = await documentToText(file, ext)
                  await writeFile(tempPath, `﻿${text.replace(/\r?\n/g, '\r\n')}\r\n`, 'utf8')
                } else if (target === 'html') {
                  await writeFile(tempPath, await documentToHtml(file, ext), 'utf8')
                } else {
                  const pdf =
                    ext === 'html' || ext === 'htm'
                      ? await deps.renderPdf.file(file)
                      : await deps.renderPdf.html(await documentToHtml(file, ext), dirname(file))
                  await writeFile(tempPath, pdf)
                }
              })
              if (!output) {
                ctx.addResult({ input: file, status: 'skipped', inputSize, note: 'An output with this name already exists' })
                continue
              }
              await registry.grantFile(output)
              ctx.addResult({ input: file, output, status: 'success', inputSize, outputSize: await fileSize(output) })
            } catch (error) {
              if (error instanceof CancelledError || ctx.signal.aborted) throw new CancelledError()
              ctx.addResult({ input: file, status: 'failed', inputSize, error: error instanceof Error ? error.message : String(error) })
            }
          }
        }
      }
    }

    case 'convert.data': {
      const files = await authorizeFiles(registry, request.files)
      await authorizeOutputs(registry, request.outputDir, files)
      const target = request.target
      return {
        kind: request.kind,
        title: `Convert ${plural(files.length, 'file')} to ${targetLabel(target)}`,
        total: files.length,
        runner: async (ctx) => {
          ctx.setOutputDir(request.outputDir ?? dirname(files[0]))
          for (const file of files) {
            throwIfCancelled(ctx.signal)
            ctx.setMessage(basename(file))
            const ext = extensionOf(basename(file))
            const inputSize = await fileSize(file)
            if (!dataTargetsFor(ext).includes(target)) {
              ctx.addResult({
                input: file,
                status: 'skipped',
                inputSize,
                note: ext === target ? 'Already in this format' : `.${ext} files cannot be converted to ${targetLabel(target)}`
              })
              continue
            }
            try {
              const table = await readTable(file, ext)
              const output = await writeOutput(request.outputDir ?? dirname(file), `${splitName(basename(file)).base}.${target}`, policy, (tempPath) =>
                writeTable(table, target, tempPath)
              )
              if (!output) {
                ctx.addResult({ input: file, status: 'skipped', inputSize, note: 'An output with this name already exists' })
                continue
              }
              await registry.grantFile(output)
              ctx.addResult({ input: file, output, status: 'success', inputSize, outputSize: await fileSize(output), note: `${table.rows.length.toLocaleString()} rows` })
            } catch (error) {
              ctx.addResult({ input: file, status: 'failed', inputSize, error: error instanceof Error ? error.message : String(error) })
            }
          }
        }
      }
    }

    case 'convert.media': {
      const files = await authorizeFiles(registry, request.files)
      await authorizeOutputs(registry, request.outputDir, files)
      const target = request.target
      return {
        kind: request.kind,
        title: `Convert ${plural(files.length, 'file')} to ${targetLabel(target)}`,
        total: files.length,
        runner: async (ctx) => {
          ctx.setOutputDir(request.outputDir ?? dirname(files[0]))
          for (let i = 0; i < files.length; i++) {
            const file = files[i]
            throwIfCancelled(ctx.signal)
            ctx.setMessage(basename(file))
            const ext = extensionOf(basename(file))
            const inputSize = await fileSize(file)
            if (!mediaTargetsFor(ext).includes(target)) {
              ctx.addResult({
                input: file,
                status: 'skipped',
                inputSize,
                note: ext === target ? 'Already in this format' : `.${ext} files cannot be converted to ${targetLabel(target)}`
              })
              continue
            }
            try {
              const output = await writeOutput(
                request.outputDir ?? dirname(file),
                `${splitName(basename(file)).base}.${outputExtension(target)}`,
                policy,
                (tempPath) =>
                  runFfmpeg(deps.ffmpegPath(), buildFfmpegArgs(file, tempPath, target, request.quality), {
                    signal: ctx.signal,
                    onProgress: (fraction) => ctx.setProgress(fraction === null ? null : (i + fraction) / files.length, basename(file))
                  })
              )
              if (!output) {
                ctx.addResult({ input: file, status: 'skipped', inputSize, note: 'An output with this name already exists' })
                continue
              }
              await registry.grantFile(output)
              ctx.addResult({ input: file, output, status: 'success', inputSize, outputSize: await fileSize(output) })
            } catch (error) {
              if (error instanceof CancelledError || ctx.signal.aborted) throw new CancelledError()
              ctx.addResult({ input: file, status: 'failed', inputSize, error: error instanceof Error ? error.message : String(error) })
            }
          }
        }
      }
    }

    case 'convert.imagesToPdf': {
      const files = await authorizeFiles(registry, request.files)
      await authorizeOutputs(registry, request.outputDir, files.slice(0, 1))
      const outDir = request.outputDir ?? dirname(files[0])
      return {
        kind: request.kind,
        title: `Combine ${plural(files.length, 'image')} into a PDF`,
        total: files.length,
        runner: async (ctx) => {
          ctx.setOutputDir(outDir)
          const reserved = await reserveOutput(outDir, `${splitName(request.outputName).base}.pdf`, policy)
          if (!reserved) {
            for (const f of files) ctx.addResult({ input: f, status: 'skipped', note: 'Output file already exists' })
            return
          }
          try {
            const result = await deps.runPdf(
              { op: 'imagesToPdf', inputs: files, options: { pageSize: request.pageSize, margin: request.margin }, output: reserved.tempPath },
              { signal: ctx.signal, onProgress: (done, total) => ctx.setProgress(done / total) }
            )
            await commitOutput(reserved)
            await registry.grantFile(reserved.path)
            const failed = new Map(result.failed.map((f) => [f.path, f.error]))
            for (const f of files) {
              const error = failed.get(f)
              ctx.addResult(
                error
                  ? { input: f, status: 'failed', error }
                  : { input: f, output: reserved.path, status: 'success', inputSize: await fileSize(f), outputSize: result.size }
              )
            }
          } catch (error) {
            await abandonOutput(reserved)
            throw new Error(pdfErrorMessage(error))
          }
        }
      }
    }

    case 'pdf.merge': {
      const files = await authorizeFiles(registry, request.files)
      if (files.length < 2) throw new Error('Select at least two PDF files to merge')
      await authorizeOutputs(registry, request.outputDir, files.slice(0, 1))
      const outDir = request.outputDir ?? dirname(files[0])
      return {
        kind: request.kind,
        title: `Merge ${plural(files.length, 'PDF')}`,
        total: 1,
        runner: async (ctx) => {
          ctx.setOutputDir(outDir)
          const reserved = await reserveOutput(outDir, `${splitName(request.outputName).base}.pdf`, policy)
          if (!reserved) {
            ctx.addResult({ input: files[0], status: 'skipped', note: 'Output file already exists' })
            return
          }
          try {
            const { size } = await deps.runPdf(
              { op: 'merge', inputs: files, output: reserved.tempPath },
              { signal: ctx.signal, onProgress: (done, total) => ctx.setProgress(done / total, `Adding file ${done} of ${total}`) }
            )
            await commitOutput(reserved)
            await registry.grantFile(reserved.path)
            let inputSize = 0
            for (const f of files) inputSize += (await fileSize(f)) ?? 0
            ctx.addResult({ input: files.join('\n'), output: reserved.path, status: 'success', inputSize, outputSize: size })
          } catch (error) {
            await abandonOutput(reserved)
            ctx.addResult({ input: files[0], status: 'failed', error: pdfErrorMessage(error) })
          }
        }
      }
    }

    case 'pdf.split': {
      const [file] = await authorizeFiles(registry, [request.file])
      await authorizeOutputs(registry, request.outputDir, [file])
      const outDir = request.outputDir ?? dirname(file)
      const { base } = splitName(basename(file))
      return {
        kind: request.kind,
        title: `Split ${basename(file)}`,
        total: 0,
        runner: async (ctx) => {
          ctx.setOutputDir(outDir)
          const info = await deps.runPdf({ op: 'info', path: file }, { signal: ctx.signal })
          if (info.encrypted) throw new Error('This PDF is password-protected or encrypted. FileForge cannot process encrypted PDFs.')
          const groups =
            request.mode === 'each'
              ? chunkPages(info.pageCount, 1)
              : request.mode === 'every'
                ? chunkPages(info.pageCount, request.everyN)
                : parsePageRanges(request.ranges, info.pageCount)
          ctx.setTotal(groups.length)
          const width = String(groups.length).length
          const reservedList: ReservedOutput[] = []
          try {
            for (let i = 0; i < groups.length; i++) {
              const label = request.mode === 'each' ? `page-${String(i + 1).padStart(Math.max(3, width), '0')}` : `part-${String(i + 1).padStart(Math.max(2, width), '0')}`
              const reserved = await reserveOutput(outDir, `${base}_${label}.pdf`, 'rename')
              if (reserved) reservedList.push(reserved)
            }
            const { sizes } = await deps.runPdf(
              { op: 'split', input: file, groups, outputs: reservedList.map((r) => r.tempPath) },
              { signal: ctx.signal, onProgress: (done, total) => ctx.setProgress(done / total, `Writing part ${done} of ${total}`) }
            )
            for (let i = 0; i < reservedList.length; i++) {
              await commitOutput(reservedList[i])
              await registry.grantFile(reservedList[i].path)
              ctx.addResult({ input: file, output: reservedList[i].path, status: 'success', outputSize: sizes[i], note: `${groups[i].length} page(s)` })
            }
          } catch (error) {
            for (const r of reservedList) await abandonOutput(r)
            throw new Error(pdfErrorMessage(error))
          }
        }
      }
    }

    case 'pdf.build': {
      const [file] = await authorizeFiles(registry, [request.file])
      await authorizeOutputs(registry, request.outputDir, [file])
      const outDir = request.outputDir ?? dirname(file)
      return {
        kind: request.kind,
        title: request.label === 'extract' ? `Extract ${plural(request.pages.length, 'page')} from ${basename(file)}` : `Edit pages of ${basename(file)}`,
        total: 1,
        runner: async (ctx) => {
          ctx.setOutputDir(outDir)
          const reserved = await reserveOutput(outDir, `${splitName(request.outputName).base}.pdf`, policy)
          if (!reserved) {
            ctx.addResult({ input: file, status: 'skipped', note: 'Output file already exists' })
            return
          }
          try {
            ctx.setMessage('Building document')
            const { size } = await deps.runPdf({ op: 'build', input: file, plan: request.pages, output: reserved.tempPath }, { signal: ctx.signal })
            await commitOutput(reserved)
            await registry.grantFile(reserved.path)
            ctx.addResult({ input: file, output: reserved.path, status: 'success', inputSize: await fileSize(file), outputSize: size, note: `${request.pages.length} page(s)` })
          } catch (error) {
            await abandonOutput(reserved)
            ctx.addResult({ input: file, status: 'failed', error: pdfErrorMessage(error) })
          }
        }
      }
    }

    case 'pdf.compress': {
      const files = await authorizeFiles(registry, request.files)
      await authorizeOutputs(registry, request.outputDir, files)
      return {
        kind: request.kind,
        title: `Compress ${plural(files.length, 'PDF')}`,
        total: files.length,
        runner: async (ctx) => {
          ctx.setOutputDir(request.outputDir ?? dirname(files[0]))
          for (const file of files) {
            throwIfCancelled(ctx.signal)
            ctx.setMessage(basename(file))
            const outDir = request.outputDir ?? dirname(file)
            const inputSize = await fileSize(file)
            const reserved = await reserveOutput(outDir, `${splitName(basename(file)).base}-compressed.pdf`, policy)
            if (!reserved) {
              ctx.addResult({ input: file, status: 'skipped', note: 'Output file already exists', inputSize })
              continue
            }
            try {
              const { size } = await deps.runPdf({ op: 'optimize', input: file, output: reserved.tempPath }, { signal: ctx.signal })
              if (inputSize !== undefined && size >= inputSize) {
                await abandonOutput(reserved)
                ctx.addResult({ input: file, status: 'skipped', inputSize, note: 'Already optimized — no smaller version could be produced' })
                continue
              }
              await commitOutput(reserved)
              await registry.grantFile(reserved.path)
              ctx.addResult({ input: file, output: reserved.path, status: 'success', inputSize, outputSize: size })
            } catch (error) {
              await abandonOutput(reserved)
              ctx.addResult({ input: file, status: 'failed', error: pdfErrorMessage(error), inputSize })
            }
          }
        }
      }
    }

    case 'zip.create': {
      const sources: string[] = []
      for (const s of request.sources) sources.push(await registry.assertReadable(s))
      const outDir = await registry.assertWritableDir(request.outputDir)
      const name = splitName(request.outputName.replace(/\.zip$/i, '')).base || 'Archive'
      return {
        kind: request.kind,
        title: `Create ${name}.zip`,
        total: 1,
        runner: async (ctx) => {
          ctx.setOutputDir(outDir)
          const result = await createZip(sources, {
            outputDir: outDir,
            outputName: `${request.outputName.replace(/\.zip$/i, '')}.zip`,
            compressionLevel: request.compressionLevel,
            policy,
            signal: ctx.signal,
            onProgress: (p) => ctx.setProgress(p.fraction ?? null, p.message)
          })
          if (!result) {
            ctx.addResult({ input: sources[0], status: 'skipped', note: 'An archive with this name already exists' })
            return
          }
          await registry.grantFile(result.archive)
          ctx.addResult({
            input: sources.join('\n'),
            output: result.archive,
            status: 'success',
            inputSize: result.originalSize,
            outputSize: result.compressedSize,
            note: `${plural(result.files, 'file')}`
          })
          return { data: { type: 'zip.create', result } }
        }
      }
    }

    case 'zip.extract': {
      const archive = await registry.assertReadable(request.archive)
      const outDir = request.outputDir ?? dirname(archive)
      // Extracting writes nested paths. Without a fresh sub-folder that is only allowed
      // inside a folder the user granted explicitly, never merely next to a granted file.
      if (request.createSubfolder) await registry.assertWritableDir(outDir)
      else await registry.assertWithinGrantedDir(outDir)
      return {
        kind: request.kind,
        title: `Extract ${basename(archive)}`,
        total: 1,
        runner: async (ctx) => {
          const written: string[] = []
          const result = await extractZip(archive, {
            outputDir: outDir,
            createSubfolder: request.createSubfolder,
            policy,
            signal: ctx.signal,
            onProgress: (p) => ctx.setProgress(p.fraction ?? null, p.message),
            onFile: (path) => written.push(path)
          })
          ctx.setOutputDir(result.destination)
          // Grant only what this job created: the new sub-folder, or the extracted files.
          if (request.createSubfolder) await registry.grantDir(result.destination)
          else for (const path of written) await registry.grantFile(path)
          ctx.addResult({
            input: archive,
            output: result.destination,
            status: 'success',
            inputSize: await fileSize(archive),
            outputSize: result.bytes,
            note: `${plural(result.files, 'file')} extracted${result.skipped ? `, ${result.skipped} skipped` : ''}${result.renamed ? `, ${result.renamed} renamed to avoid overwriting` : ''}`
          })
          return { data: { type: 'zip.extract', result } }
        }
      }
    }

    case 'rename.apply': {
      const items: { path: string; newName: string }[] = []
      for (const item of request.items) items.push({ path: await registry.assertModifiable(item.path), newName: item.newName })
      return {
        kind: request.kind,
        title: `Rename ${plural(items.length, 'file')}`,
        total: items.length,
        runner: async (ctx): Promise<JobOutcome> => {
          ctx.setOutputDir(dirname(items[0].path))
          const outcome = await applyRenames(items, { signal: ctx.signal })
          for (const r of outcome.results) ctx.addResult(r)
          await grantOutputs(outcome.results)
          return {
            data: { type: 'rename', historyId: ctx.id, renamed: outcome.pairs.length },
            undo: outcome.pairs.length ? { type: 'rename', pairs: outcome.pairs, undone: false } : undefined
          }
        }
      }
    }

    case 'duplicates.scan': {
      const folders: string[] = []
      for (const f of request.folders) folders.push(await registry.assertReadable(f))
      return {
        kind: request.kind,
        title: `Scan ${plural(folders.length, 'folder')} for duplicates`,
        total: 0,
        runner: async (ctx) => {
          const result = await findDuplicates(folders, {
            minSize: request.minSize,
            includeHidden: request.includeHidden,
            extensions: request.extensions,
            signal: ctx.signal,
            onProgress: (p) => ctx.setProgress(p.fraction ?? null, p.message)
          })
          for (const group of result.groups) for (const f of group.files) deps.duplicateCandidates.add(f.path.toLowerCase())
          return { data: { type: 'duplicates', result } }
        }
      }
    }

    case 'duplicates.trash': {
      // Checked in parallel: large scans can produce tens of thousands of copies.
      const paths = await mapLimit(request.paths, 16, async (p) => {
        const normalized = await registry.assertModifiable(p)
        if (!deps.duplicateCandidates.has(normalized.toLowerCase())) {
          throw new Error('Only files found by a duplicate scan can be moved to the Recycle Bin from here')
        }
        return normalized
      })
      return {
        kind: request.kind,
        title: `Move ${plural(paths.length, 'duplicate')} to the Recycle Bin`,
        total: paths.length,
        runner: async (ctx) => {
          const trashed: string[] = []
          // Several Recycle Bin moves at once; each one is independent.
          await mapLimit(
            paths,
            6,
            async (path) => {
              const size = await fileSize(path)
              try {
                await deps.trash(path)
                trashed.push(path)
                deps.duplicateCandidates.delete(path.toLowerCase())
                ctx.addResult({ input: path, status: 'success', inputSize: size, note: 'Moved to Recycle Bin' })
              } catch (error) {
                ctx.addResult({ input: path, status: 'failed', error: describeFsError(error), inputSize: size })
              }
            },
            ctx.signal
          ).catch((error: unknown) => {
            if (!(error instanceof CancelledError)) throw error
          })
          // Report what was moved even when cancelled part-way.
          return { data: { type: 'trash', trashed } }
        }
      }
    }

    case 'organize.apply': {
      const folder = await registry.assertModifiable(request.folder)
      return {
        kind: request.kind,
        title: `Organize ${basename(folder)}`,
        total: 0,
        runner: async (ctx): Promise<JobOutcome> => {
          ctx.setOutputDir(folder)
          const outcome = await applyOrganize(folder, request.config, request.exclude, {
            signal: ctx.signal,
            onProgress: (p) => {
              if (p.total) ctx.setTotal(p.total)
            }
          })
          for (const r of outcome.results) ctx.addResult(r)
          await grantOutputs(outcome.results)
          return {
            data: { type: 'organize', historyId: ctx.id, moved: outcome.pairs.length },
            undo: outcome.pairs.length ? { type: 'organize', pairs: outcome.pairs, undone: false } : undefined
          }
        }
      }
    }

    case 'history.undo': {
      const entry = deps.history.get(request.historyId) ?? deps.sessionUndo.get(request.historyId)
      if (!entry?.undo) throw new Error('This operation cannot be undone')
      if (entry.undo.undone) throw new Error('This operation was already undone')
      const undo = entry.undo
      const historyId = request.historyId
      return {
        kind: request.kind,
        title: `Undo: ${entry.title}`,
        total: undo.pairs.length,
        runner: async (ctx: JobContext) => {
          const results = undo.type === 'organize' ? await undoOrganize(undo.pairs) : await undoPairs(undo.pairs)
          for (const r of results) ctx.addResult(r)
          await grantOutputs(results)
          undo.undone = true
          const cached = deps.sessionUndo.get(historyId)
          if (cached) cached.undo.undone = true
          await deps.history.update(historyId, (e) => {
            if (e.undo) e.undo.undone = true
          })
        }
      }
    }
  }
}
