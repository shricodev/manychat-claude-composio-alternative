import { and, eq, isNull, lt, or } from "drizzle-orm"
import { after } from "next/server"
import { getDb } from "@/db"
import { instagramConnections } from "@/db/schema"
import { env, features } from "@/lib/config/env"
import { getJobQueue } from "@/lib/jobs/queue"
import { log } from "@/lib/log"
import { MAX_WEBHOOK_BYTES, instagramAccountIds, verifyMetaSignature, verifyTokenMatches } from "@/lib/webhooks/meta"

const SYNC_DEBOUNCE_MS = 15_000

/** Meta's one-time subscription handshake. */
export async function GET(request: Request) {
  const expected = env().META_WEBHOOK_VERIFY_TOKEN
  if (!features().metaWebhooks || !expected) return new Response("Not found", { status: 404 })
  const params = new URL(request.url).searchParams
  const challenge = params.get("hub.challenge")
  if (params.get("hub.mode") !== "subscribe" || !challenge || !verifyTokenMatches(params.get("hub.verify_token"), expected)) {
    return new Response("Forbidden", { status: 403 })
  }
  return new Response(challenge, { status: 200, headers: { "content-type": "text/plain" } })
}

/**
 * Optional faster delivery for operators with a Live Meta app. A signed delivery never writes to
 * Instagram and its contents are not ingested: it only asks for an early sync of the account it
 * names, so every read still goes through Composio and replays are harmless.
 */
export async function POST(request: Request) {
  const secret = env().META_APP_SECRET
  if (!features().metaWebhooks || !secret) return new Response("Not found", { status: 404 })
  if (Number(request.headers.get("content-length") ?? 0) > MAX_WEBHOOK_BYTES) {
    return new Response("Payload too large", { status: 413 })
  }
  const rawBody = await request.text()
  if (rawBody.length > MAX_WEBHOOK_BYTES) return new Response("Payload too large", { status: 413 })
  if (!verifyMetaSignature(rawBody, request.headers.get("x-hub-signature-256"), secret)) {
    log.warn("webhook.meta.rejected", { reason: "bad_signature" })
    return new Response("Invalid signature", { status: 401 })
  }

  const accountIds = instagramAccountIds(rawBody)
  if (accountIds.length > 0) {
    const db = await getDb()
    const now = new Date()
    const queue = getJobQueue()
    for (const accountId of accountIds) {
      const claimed = await db
        .update(instagramConnections)
        .set({ syncRequestedAt: now })
        .where(
          and(
            eq(instagramConnections.provider, "composio"),
            eq(instagramConnections.status, "active"),
            or(eq(instagramConnections.igAccountId, accountId), eq(instagramConnections.igAppScopedId, accountId)),
            or(
              isNull(instagramConnections.syncRequestedAt),
              lt(instagramConnections.syncRequestedAt, new Date(now.getTime() - SYNC_DEBOUNCE_MS))
            )
          )
        )
        .returning({ id: instagramConnections.id })
      for (const connection of claimed) {
        after(async () => {
          try {
            await queue.syncConnection(connection.id)
          } catch (error) {
            log.error("webhook.meta.sync_failed", {
              connectionId: connection.id,
              message: error instanceof Error ? error.message : String(error),
            })
          }
        })
      }
    }
  }
  return new Response("OK", { status: 200 })
}
