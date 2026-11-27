/**
 * Hardened ipcMain.handle wrapper:
 * - rejects messages whose sender frame is not our own renderer;
 * - validates the argument list against a zod tuple before the handler runs;
 * - returns a structured { ok, value | error } envelope so the renderer receives a
 *   clean message instead of Electron's "Error invoking remote method" wrapper, and
 *   internal stack traces never cross the boundary.
 */
import { ipcMain, type IpcMainInvokeEvent } from 'electron'
import { z } from 'zod'
import type { IpcResult } from '@shared/types'

export class UserFacingError extends Error {
  constructor(
    message: string,
    readonly code = 'ERROR'
  ) {
    super(message)
  }
}

export type SenderValidator = (event: IpcMainInvokeEvent) => boolean

let validateSender: SenderValidator = () => false

export function setSenderValidator(validator: SenderValidator): void {
  validateSender = validator
}

const KNOWN_CODES = new Set(['ACCESS_DENIED', 'INVALID_PATH'])

export function toErrorEnvelope(error: unknown): IpcResult<never> {
  if (error instanceof z.ZodError) {
    const issue = error.issues[0]
    return {
      ok: false,
      error: { code: 'VALIDATION', message: `Invalid request${issue ? `: ${issue.path.join('.') || 'value'} ${issue.message}` : ''}` }
    }
  }
  const err = error as { code?: unknown; message?: unknown; name?: unknown }
  const code = typeof err?.code === 'string' && (KNOWN_CODES.has(err.code) || error instanceof UserFacingError) ? err.code : 'ERROR'
  const message = typeof err?.message === 'string' && err.message ? err.message : 'Something went wrong'
  return { ok: false, error: { code, message: message.slice(0, 500) } }
}

export function handle<A extends [z.ZodType, ...z.ZodType[]] | []>(
  channel: string,
  args: z.ZodTuple<A>,
  handler: (parsed: z.infer<z.ZodTuple<A>>, event: IpcMainInvokeEvent) => Promise<unknown> | unknown
): void {
  ipcMain.handle(channel, async (event, ...raw: unknown[]): Promise<IpcResult<unknown>> => {
    if (!validateSender(event)) {
      return { ok: false, error: { code: 'FORBIDDEN', message: 'Request from an untrusted frame was rejected' } }
    }
    try {
      const parsed = args.parse(raw)
      const value = await handler(parsed, event)
      return { ok: true, value: value === undefined ? null : value }
    } catch (error) {
      if (!(error instanceof UserFacingError) && !(error instanceof z.ZodError) && process.env.NODE_ENV === 'development') {
        console.error(`[ipc:${channel}]`, error)
      }
      return toErrorEnvelope(error)
    }
  })
}
