import { eq } from "drizzle-orm"
import type { Database } from "@/db"
import { instagramConnections } from "@/db/schema"
import type { ConnectionRow } from "@/db/types"
import { getComposio } from "@/lib/composio/client"
import { createComposioInstagramGateway } from "@/lib/composio/instagram/gateway"
import { createDemoGateway } from "@/lib/demo/gateway"
import { InstagramError } from "./errors"
import type { InstagramGateway } from "./types"

/**
 * The single place a connection is turned into Instagram access. The connection's provider decides
 * which implementation is used: a demo connection can only ever produce the simulated gateway, and
 * a live one is pinned to its own Composio connected account.
 */
export function gatewayForConnection(db: Database, connection: ConnectionRow): InstagramGateway {
  if (connection.provider === "demo") return createDemoGateway(db, connection)
  if (!connection.composioConnectedAccountId || !connection.composioUserId) {
    throw new InstagramError({
      category: "expired_connection",
      message: "This Instagram connection is incomplete and needs to be reconnected.",
    })
  }
  return createComposioInstagramGateway(getComposio(), {
    composioUserId: connection.composioUserId,
    connectedAccountId: connection.composioConnectedAccountId,
    sessionId: connection.composioSessionId,
    onSessionCreated: async (sessionId) => {
      await db
        .update(instagramConnections)
        .set({ composioSessionId: sessionId })
        .where(eq(instagramConnections.id, connection.id))
    },
  })
}
