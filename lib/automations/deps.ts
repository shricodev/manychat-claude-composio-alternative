import type { Database } from "@/db"
import type { ConnectionRow } from "@/db/types"
import type { AiEngine } from "@/lib/ai/types"
import type { InstagramGateway } from "@/lib/instagram/types"

/** Everything the engine needs from the outside world, injected so it can be tested in isolation. */
export interface EngineDeps {
  db: Database
  now: () => Date
  resolveAi: (workspaceMode: "live" | "demo") => AiEngine
  resolveGateway: (connection: ConnectionRow) => InstagramGateway
  /** Re-run an action later after a temporary failure. */
  scheduleActionRetry: (actionId: string, delayMs: number) => Promise<void>
  /** Re-run an event later after a temporary model failure. */
  scheduleEventRetry: (eventId: string, delayMs: number) => Promise<void>
}
