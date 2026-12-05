import type { ConnectionRow } from "@/db/types"
import { parseCapabilities } from "./capabilities"

export type HealthState =
  | "not_connected"
  | "connected"
  | "pending"
  | "expired"
  | "reconnect_required"
  | "unsupported_account"
  | "missing_comment_permissions"
  | "missing_messaging_permissions"
  | "sync_unavailable"

export interface ConnectionHealth {
  state: HealthState
  label: string
  description: string
  tone: "ok" | "warning" | "error" | "neutral"
  /** Whether automated sending can work at all right now. */
  operational: boolean
  needsReconnect: boolean
}

const STALE_SYNC_MS = 60 * 60 * 1000

/**
 * What the owner should be told about their connection. An OAuth connection existing is not
 * enough: permissions and sync health are judged separately.
 */
export function connectionHealth(connection: ConnectionRow | null | undefined, now: Date): ConnectionHealth {
  if (!connection || connection.status === "disconnected") {
    return {
      state: "not_connected",
      label: "Not connected",
      description: "Connect Instagram to start managing your comments and DMs.",
      tone: "neutral",
      operational: false,
      needsReconnect: false,
    }
  }
  if (connection.status === "pending") {
    return {
      state: "pending",
      label: "Finishing connection",
      description: "Instagram authorization has not been completed yet.",
      tone: "warning",
      operational: false,
      needsReconnect: true,
    }
  }
  if (connection.status === "unsupported") {
    return {
      state: "unsupported_account",
      label: "Unsupported account",
      description:
        "This is a personal Instagram account. Switch it to a Business or Creator account in Instagram's settings (it's free), then connect again.",
      tone: "error",
      operational: false,
      needsReconnect: true,
    }
  }
  if (connection.status === "expired") {
    return {
      state: "expired",
      label: "Connection expired",
      description: "Instagram needs you to sign in again. Automations are on hold until you reconnect.",
      tone: "error",
      operational: false,
      needsReconnect: true,
    }
  }
  if (connection.status === "revoked" || connection.status === "failed") {
    return {
      state: "reconnect_required",
      label: "Reconnection required",
      description: "Access to this Instagram account was removed or could not be set up. Reconnect to continue.",
      tone: "error",
      operational: false,
      needsReconnect: true,
    }
  }

  const capabilities = parseCapabilities(connection.capabilities)
  if (capabilities.readComments === "missing" || capabilities.replyToComments === "missing") {
    return {
      state: "missing_comment_permissions",
      label: "Missing comment permissions",
      description:
        "This connection can't manage your Instagram comments. Reconnect and allow comment access, or ask the application administrator to enable it.",
      tone: "warning",
      operational: true,
      needsReconnect: true,
    }
  }
  if (
    capabilities.readMessages === "missing" ||
    capabilities.sendMessages === "missing" ||
    capabilities.privateReplies === "missing"
  ) {
    return {
      state: "missing_messaging_permissions",
      label: "Missing messaging permissions",
      description:
        "This connection can't read or send Instagram messages. Reconnect and allow message access, or ask the application administrator to enable it.",
      tone: "warning",
      operational: true,
      needsReconnect: true,
    }
  }
  if (connection.provider === "composio") {
    const stale = connection.lastSyncedAt ? now.getTime() - connection.lastSyncedAt.getTime() > STALE_SYNC_MS : false
    if (connection.lastSyncError || stale) {
      return {
        state: "sync_unavailable",
        label: "Sync unavailable",
        description:
          connection.lastSyncError ??
          "New comments and messages have not been checked for over an hour. Background syncing may not be running.",
        tone: "warning",
        operational: true,
        needsReconnect: false,
      }
    }
  }
  return {
    state: "connected",
    label: "Connected",
    description: "Your Instagram account is connected.",
    tone: "ok",
    operational: true,
    needsReconnect: false,
  }
}
