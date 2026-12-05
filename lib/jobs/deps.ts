import type { Database } from "@/db"
import { resolveAiEngine } from "@/lib/ai"
import type { EngineDeps } from "@/lib/automations/deps"
import { gatewayForConnection } from "@/lib/instagram/gateway"
import type { SyncDeps } from "@/lib/instagram/sync"
import { getInlineQueue, getJobQueue, type JobQueue } from "./queue"

export function createEngineDeps(db: Database, queue: JobQueue = getJobQueue()): EngineDeps {
  return {
    db,
    now: () => new Date(),
    resolveAi: resolveAiEngine,
    resolveGateway: (connection) => gatewayForConnection(db, connection),
    scheduleActionRetry: (actionId, delayMs) => queue.executeAction(actionId, delayMs),
    scheduleEventRetry: (eventId, delayMs) => queue.processEvent(eventId, delayMs),
  }
}

/** Engine wiring for demo workspaces: everything runs in-process against the simulated gateway. */
export function createInlineEngineDeps(db: Database): EngineDeps {
  return createEngineDeps(db, getInlineQueue())
}

export function createSyncDeps(db: Database, queue: JobQueue = getJobQueue()): SyncDeps {
  return {
    db,
    now: () => new Date(),
    resolveGateway: (connection) => gatewayForConnection(db, connection),
    enqueueEvent: (eventId) => queue.processEvent(eventId),
  }
}
