import { and, eq } from "drizzle-orm"
import { getDb } from "@/db"
import { instagramConnections } from "@/db/schema"
import { recordActivity } from "@/lib/activity/record"
import { getComposio } from "@/lib/composio/client"
import { getConnectedAccount } from "@/lib/composio/connections"
import { env, features } from "@/lib/config/env"
import { log } from "@/lib/log"
import { connectedAccountIdFrom, eventType } from "@/lib/webhooks/composio"

const MAX_BODY_BYTES = 256 * 1024

/**
 * Composio account-lifecycle events. The SDK verifies the signature and rejects deliveries older
 * than five minutes. The event itself is only a hint: the account's state is read back from
 * Composio before anything is changed, so a forged or stale event cannot disable a connection.
 */
export async function POST(request: Request) {
  const secret = env().COMPOSIO_WEBHOOK_SECRET
  if (!features().composioWebhooks || !features().composio || !secret) return new Response("Not found", { status: 404 })

  const composio = getComposio()
  let raw: unknown
  try {
    const result = await composio.triggers.parse(request, { verifySecret: secret, maxBodyBytes: MAX_BODY_BYTES })
    raw = result.rawPayload
  } catch {
    log.warn("webhook.composio.rejected", { reason: "verification_failed" })
    return new Response("Invalid signature", { status: 401 })
  }

  const accountId = connectedAccountIdFrom(raw)
  if (eventType(raw) !== "composio.connected_account.expired" || !accountId) return new Response("OK", { status: 200 })

  const db = await getDb()
  const [connection] = await db
    .select()
    .from(instagramConnections)
    .where(and(eq(instagramConnections.composioConnectedAccountId, accountId), eq(instagramConnections.status, "active")))
  if (!connection) return new Response("OK", { status: 200 })

  const account = await getConnectedAccount(composio, accountId)
  if (account.state === "active") return new Response("OK", { status: 200 })

  await db
    .update(instagramConnections)
    .set({ status: "expired", statusReason: account.reason })
    .where(eq(instagramConnections.id, connection.id))
  await recordActivity(db, {
    workspaceId: connection.workspaceId,
    title: "Your Instagram connection expired. Automations are on hold until you reconnect",
    status: "needs_attention",
    kind: "system",
    actionType: "connection",
    detail: { diagnostics: { connectedAccountId: accountId, state: account.state } },
  })
  log.info("connection.expired", { workspaceId: connection.workspaceId, connectionId: connection.id })
  return new Response("OK", { status: 200 })
}
