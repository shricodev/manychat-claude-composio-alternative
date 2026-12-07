import { and, desc, eq, ne } from "drizzle-orm"
import type { Database } from "@/db"
import { instagramConnections } from "@/db/schema"
import type { ConnectionRow, WorkspaceRow } from "@/db/types"
import { recordActivity } from "@/lib/activity/record"
import { composioUserIdForWorkspace, getComposio } from "@/lib/composio/client"
import { createInstagramConnectLink, deleteConnectedAccount, getConnectedAccount } from "@/lib/composio/connections"
import { createComposioInstagramGateway } from "@/lib/composio/instagram/gateway"
import { isProfessionalAccount } from "@/lib/composio/instagram/profile"
import { forgetInstagramSession } from "@/lib/composio/sessions"
import { env } from "@/lib/config/env"
import { log } from "@/lib/log"
import { unverifiedCapabilities, type Capabilities, type CapabilityState } from "./capabilities"
import { describeInstagramError, toInstagramError } from "./errors"

/** The workspace's current connection: the most recent one that has not been disconnected. */
export async function getWorkspaceConnection(db: Database, workspaceId: string): Promise<ConnectionRow | null> {
  const [row] = await db
    .select()
    .from(instagramConnections)
    .where(and(eq(instagramConnections.workspaceId, workspaceId), ne(instagramConnections.status, "disconnected")))
    .orderBy(desc(instagramConnections.createdAt))
    .limit(1)
  return row ?? null
}

export class ConnectError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "ConnectError"
  }
}

/**
 * Starts an Instagram authorization for a live workspace and remembers the pending request, so the
 * callback can be verified against something the server created rather than against its query string.
 */
export async function startInstagramConnect(db: Database, workspace: WorkspaceRow): Promise<string> {
  if (workspace.mode !== "live") {
    throw new ConnectError("The demo workspace uses a simulated Instagram account and cannot connect a real one.")
  }
  const composioUserId = composioUserIdForWorkspace(workspace.id)
  const link = await createInstagramConnectLink(getComposio(), {
    composioUserId,
    callbackUrl: `${env().NEXT_PUBLIC_APP_URL}/api/integrations/instagram/callback`,
  })
  // Abandoned attempts are replaced; an existing working connection stays until the new one is verified.
  await db
    .delete(instagramConnections)
    .where(and(eq(instagramConnections.workspaceId, workspace.id), eq(instagramConnections.status, "pending")))
  await db.insert(instagramConnections).values({
    workspaceId: workspace.id,
    provider: "composio",
    composioUserId,
    composioConnectedAccountId: link.connectionRequestId,
    status: "pending",
    capabilities: unverifiedCapabilities,
  })
  log.info("connect.started", { workspaceId: workspace.id })
  return link.redirectUrl
}

export type ConnectOutcome =
  | { status: "connected"; connection: ConnectionRow }
  | { status: "unsupported" }
  | { status: "failed"; message: string }

/**
 * Finishes an authorization. Nothing from the callback URL is trusted: the pending request stored
 * for this workspace is looked up in Composio, and the account is only accepted once Composio
 * reports it active and Instagram returns its profile.
 */
export async function completeInstagramConnect(
  db: Database,
  workspace: WorkspaceRow,
  callbackAccountId: string | null
): Promise<ConnectOutcome> {
  const [pending] = await db
    .select()
    .from(instagramConnections)
    .where(and(eq(instagramConnections.workspaceId, workspace.id), eq(instagramConnections.status, "pending")))
    .orderBy(desc(instagramConnections.createdAt))
    .limit(1)
  if (!pending?.composioConnectedAccountId || !pending.composioUserId) {
    return { status: "failed", message: "We couldn't find a connection in progress. Start again from Connect Instagram." }
  }
  if (callbackAccountId && callbackAccountId !== pending.composioConnectedAccountId) {
    log.warn("connect.callback_mismatch", { workspaceId: workspace.id })
    return { status: "failed", message: "That authorization doesn't belong to this workspace. Start again from Connect Instagram." }
  }

  const client = getComposio()
  const fail = async (message: string): Promise<ConnectOutcome> => {
    await db
      .update(instagramConnections)
      .set({ status: "failed", statusReason: message })
      .where(eq(instagramConnections.id, pending.id))
    return { status: "failed", message }
  }

  try {
    const account = await getConnectedAccount(client, pending.composioConnectedAccountId)
    if (account.toolkit && account.toolkit !== "instagram") return fail("That authorization is not for Instagram.")
    if (account.state === "pending") {
      return { status: "failed", message: "Instagram hasn't confirmed the authorization yet. Try connecting again in a moment." }
    }
    if (account.state !== "active") {
      return fail(account.reason ?? "Instagram did not complete the authorization. Please try connecting again.")
    }

    const gateway = createComposioInstagramGateway(client, {
      composioUserId: pending.composioUserId,
      connectedAccountId: pending.composioConnectedAccountId,
      onSessionCreated: async (sessionId) => {
        await db.update(instagramConnections).set({ composioSessionId: sessionId }).where(eq(instagramConnections.id, pending.id))
      },
    })
    const profile = await gateway.getProfile()
    if (!isProfessionalAccount(profile.accountType)) {
      await db
        .update(instagramConnections)
        .set({ status: "unsupported", username: profile.username, accountType: profile.accountType })
        .where(eq(instagramConnections.id, pending.id))
      return { status: "unsupported" }
    }

    const capabilities: Capabilities = { ...unverifiedCapabilities, profile: "available" }
    const probe = async (run: () => Promise<unknown>): Promise<CapabilityState> => {
      try {
        await run()
        return "available"
      } catch (error) {
        return toInstagramError(error, false).category === "missing_permission" ? "missing" : "unverified"
      }
    }
    let firstMediaId: string | null = null
    capabilities.media = await probe(async () => {
      firstMediaId = (await gateway.listMedia({ limit: 1 })).items[0]?.id ?? null
    })
    if (firstMediaId) {
      const mediaId: string = firstMediaId
      capabilities.readComments = await probe(() => gateway.getMediaComments(mediaId, { limit: 1 }))
    }
    capabilities.readMessages = await probe(() => gateway.listConversations({ limit: 1 }))
    // If this fails the next sync tries again; until it succeeds no DM can be answered.
    const messagingEnabledAt = await gateway.enableMessageDelivery().then(
      () => new Date(),
      () => null
    )

    // Replace any earlier connection for this workspace now that the new one is proven.
    const previous = await db
      .select()
      .from(instagramConnections)
      .where(and(eq(instagramConnections.workspaceId, workspace.id), ne(instagramConnections.id, pending.id)))
    for (const old of previous) {
      if (old.status === "disconnected") continue
      await db.update(instagramConnections).set({ status: "disconnected" }).where(eq(instagramConnections.id, old.id))
      if (old.provider === "composio" && old.composioConnectedAccountId && old.composioUserId) {
        forgetInstagramSession(old.composioUserId, old.composioConnectedAccountId)
        await deleteConnectedAccount(client, old.composioConnectedAccountId).catch(() => undefined)
      }
    }

    const [connection] = await db
      .update(instagramConnections)
      .set({
        status: "active",
        statusReason: null,
        igAccountId: profile.userId,
        igAppScopedId: profile.id,
        username: profile.username,
        displayName: profile.name,
        profilePictureUrl: profile.profilePictureUrl,
        accountType: profile.accountType,
        capabilities,
        messagingEnabledAt,
      })
      .where(eq(instagramConnections.id, pending.id))
      .returning()
    await recordActivity(db, {
      workspaceId: workspace.id,
      title: `Connected Instagram account @${profile.username}`,
      status: "info",
      kind: "system",
      actionType: "connection",
      detail: {},
    })
    log.info("connect.completed", { workspaceId: workspace.id, connectionId: connection.id })
    return { status: "connected", connection }
  } catch (error) {
    const failure = toInstagramError(error, false)
    log.warn("connect.failed", { workspaceId: workspace.id, category: failure.category, composioLogId: failure.logId })
    return fail(describeInstagramError(failure.category))
  }
}

/** Stops all automated activity for the account and removes the authorization from Composio. */
export async function disconnectInstagram(db: Database, workspace: WorkspaceRow): Promise<void> {
  const connection = await getWorkspaceConnection(db, workspace.id)
  if (!connection) return
  await db
    .update(instagramConnections)
    .set({ status: "disconnected", statusReason: "Disconnected by the owner." })
    .where(eq(instagramConnections.id, connection.id))
  if (connection.provider === "composio" && connection.composioConnectedAccountId && connection.composioUserId) {
    forgetInstagramSession(connection.composioUserId, connection.composioConnectedAccountId)
    await deleteConnectedAccount(getComposio(), connection.composioConnectedAccountId).catch((error) => {
      log.warn("disconnect.composio_cleanup_failed", { connectionId: connection.id, message: String(error) })
    })
  }
  await recordActivity(db, {
    workspaceId: workspace.id,
    title: "Disconnected Instagram. Automations will not send anything until you connect again",
    status: "info",
    kind: "system",
    actionType: "connection",
    detail: {},
  })
}
