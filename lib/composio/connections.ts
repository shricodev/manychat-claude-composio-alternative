import { env } from "@/lib/config/env"
import type { ConnectionState, ConnectionStatus } from "@/lib/instagram/types"
import type { ComposioClient } from "./client"
import { INSTAGRAM_TOOLKIT } from "./sessions"

export interface ConnectLink {
  /** Composio connected-account id for the pending request. Stored server-side to verify the callback. */
  connectionRequestId: string
  redirectUrl: string
}

/**
 * Starts an Instagram authorization. With COMPOSIO_INSTAGRAM_AUTH_CONFIG_ID the operator's own Meta
 * app is used; otherwise Composio's managed Instagram login.
 */
export async function createInstagramConnectLink(
  client: ComposioClient,
  input: { composioUserId: string; callbackUrl: string }
): Promise<ConnectLink> {
  const authConfigId = env().COMPOSIO_INSTAGRAM_AUTH_CONFIG_ID
  const request = authConfigId
    ? await client.connectedAccounts.link(input.composioUserId, authConfigId, {
        callbackUrl: input.callbackUrl,
        // Reconnecting creates a fresh account; the previous one is removed after verification.
        allowMultiple: true,
      })
    : await client.sessions
        .create(input.composioUserId, { toolkits: [INSTAGRAM_TOOLKIT], manageConnections: false })
        .then((session) => session.authorize(INSTAGRAM_TOOLKIT, { callbackUrl: input.callbackUrl }))

  if (!request.redirectUrl) {
    throw new Error("Composio did not return an authorization link for Instagram.")
  }
  return { connectionRequestId: request.id, redirectUrl: request.redirectUrl }
}

export interface ConnectedAccountSummary extends ConnectionStatus {
  id: string
  toolkit: string | null
  authConfigId: string | null
  isComposioManaged: boolean | null
}

const STATE_BY_STATUS: Record<string, ConnectionState> = {
  ACTIVE: "active",
  INITIALIZING: "pending",
  INITIATED: "pending",
  EXPIRED: "expired",
  REVOKED: "revoked",
  FAILED: "failed",
  INACTIVE: "disabled",
}

export async function getConnectedAccount(
  client: ComposioClient,
  connectedAccountId: string
): Promise<ConnectedAccountSummary> {
  try {
    const account = await client.connectedAccounts.get(connectedAccountId)
    const state = account.isDisabled ? "disabled" : (STATE_BY_STATUS[account.status] ?? "failed")
    return {
      id: account.id,
      state,
      reason: account.statusReason ?? null,
      toolkit: account.toolkit?.slug ?? null,
      authConfigId: account.authConfig?.id ?? null,
      isComposioManaged: account.authConfig?.isComposioManaged ?? null,
    }
  } catch (error) {
    if (isNotFound(error)) {
      return {
        id: connectedAccountId,
        state: "not_found",
        reason: null,
        toolkit: null,
        authConfigId: null,
        isComposioManaged: null,
      }
    }
    throw error
  }
}

export async function deleteConnectedAccount(
  client: ComposioClient,
  connectedAccountId: string
): Promise<void> {
  try {
    await client.connectedAccounts.delete(connectedAccountId)
  } catch (error) {
    if (!isNotFound(error)) throw error
  }
}

function isNotFound(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false
  const candidate = error as { name?: string; statusCode?: number; status?: number }
  return (
    candidate.name === "ComposioConnectedAccountNotFoundError" ||
    candidate.statusCode === 404 ||
    candidate.status === 404
  )
}
