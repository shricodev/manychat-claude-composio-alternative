import { and, eq } from "drizzle-orm"
import { getDb } from "@/db"
import { executionActions, instagramConnections } from "@/db/schema"
import { processEvent } from "@/lib/automations/engine"
import { executeAction, runExecution } from "@/lib/automations/executor"
import { syncConnection } from "@/lib/instagram/sync"
import { createEngineDeps, createSyncDeps } from "./deps"
import { getJobQueue } from "./queue"

/** Plain functions the Trigger.dev tasks and the inline queue both call. */

export async function handleProcessEvent(eventId: string) {
  const db = await getDb()
  return processEvent(createEngineDeps(db), eventId)
}

export async function handleExecuteAction(actionId: string) {
  const db = await getDb()
  const deps = createEngineDeps(db)
  await executeAction(deps, actionId)
  const [action] = await db
    .select({ executionId: executionActions.executionId })
    .from(executionActions)
    .where(eq(executionActions.id, actionId))
  // Continue with anything that was waiting on this action, then settle the execution.
  if (action) await runExecution(deps, action.executionId)
}

export async function handleSyncConnection(connectionId: string) {
  const db = await getDb()
  return syncConnection(createSyncDeps(db), connectionId)
}

/** Fans the scheduled sync out to one job per live, active connection. */
export async function handleSyncAll(): Promise<number> {
  const db = await getDb()
  const connections = await db
    .select({ id: instagramConnections.id })
    .from(instagramConnections)
    .where(and(eq(instagramConnections.status, "active"), eq(instagramConnections.provider, "composio")))
  const queue = getJobQueue()
  for (const connection of connections) await queue.syncConnection(connection.id)
  return connections.length
}
