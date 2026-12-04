import { InstagramError, classifyInstagramFailure, parseProviderCodes, toInstagramError } from "@/lib/instagram/errors"
import type { ComposioClient } from "./client"
import { openInstagramSession, type InstagramToolSlug, type SessionTarget } from "./sessions"

export interface ToolResult {
  data: unknown
  logId: string | null
}

/** Everything the Instagram functions need from Composio, bound to one connected account. */
export interface ComposioExecutor {
  readonly connectedAccountId: string
  readonly composioUserId: string
  readonly client: ComposioClient
  execute(slug: InstagramToolSlug, args: Record<string, unknown>, options: { write: boolean }): Promise<ToolResult>
}

export function createComposioExecutor(client: ComposioClient, target: SessionTarget): ComposioExecutor {
  return {
    client,
    connectedAccountId: target.connectedAccountId,
    composioUserId: target.composioUserId,
    async execute(slug, args, { write }) {
      let result: Awaited<ReturnType<Awaited<ReturnType<typeof openInstagramSession>>["execute"]>>
      try {
        const session = await openInstagramSession(client, target)
        result = await session.execute(slug, args)
      } catch (error) {
        throw toInstagramError(error, write)
      }

      const logId = result.logId ?? null
      // Session executions report success through `resultType`; `error` can be null on a failure.
      if (result.resultType !== "completed") {
        throw failure(result.error ?? `Composio returned ${result.resultType} for ${slug}`, write, logId)
      }

      const unwrapped = unwrapToolEnvelope(result.data)
      if (unwrapped.failed) {
        throw failure(unwrapped.error ?? `${slug} reported a failure`, write, logId)
      }
      return { data: unwrapped.data, logId }
    },
  }
}

function failure(message: string, isWrite: boolean, logId: string | null): InstagramError {
  const { code, subcode } = parseProviderCodes(message)
  return new InstagramError({
    category: classifyInstagramFailure({ message, isWrite }),
    message,
    providerCode: code,
    providerSubcode: subcode,
    logId,
  })
}

/**
 * Tool outputs are documented as `{ data, error?, successful }`. Depending on the execution path
 * the envelope may or may not already be removed, so accept both shapes. List tools return their
 * own `{ data: [...], paging }` object, which must not be mistaken for the envelope.
 */
export function unwrapToolEnvelope(value: unknown): { data: unknown; failed: boolean; error: string | null } {
  if (isRecord(value) && typeof value.successful === "boolean") {
    const error = typeof value.error === "string" && value.error.length > 0 ? value.error : null
    return { data: value.data, failed: value.successful === false, error }
  }
  return { data: value, failed: false, error: null }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}
