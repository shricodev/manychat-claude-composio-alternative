import { features } from "@/lib/config/env"
import { log } from "@/lib/log"

/**
 * Background work the app hands off. Trigger.dev runs it durably when configured; otherwise it
 * runs inline in the current process, which is how demo mode and local development work.
 */
export interface JobQueue {
  readonly kind: "trigger" | "inline"
  processEvent(eventId: string, delayMs?: number): Promise<void>
  executeAction(actionId: string, delayMs?: number): Promise<void>
  syncConnection(connectionId: string): Promise<void>
}

export const TASK_IDS = {
  processEvent: "process-instagram-event",
  executeAction: "execute-automation-action",
  syncConnection: "sync-instagram-connection",
  syncAll: "sync-instagram",
} as const

const inlineQueue: JobQueue = {
  kind: "inline",
  // Inline work cannot wait, so a delayed retry simply runs straight away. Attempt limits in the
  // engine keep that bounded.
  async processEvent(eventId) {
    const { handleProcessEvent } = await import("./handlers")
    await handleProcessEvent(eventId)
  },
  async executeAction(actionId) {
    const { handleExecuteAction } = await import("./handlers")
    await handleExecuteAction(actionId)
  },
  async syncConnection(connectionId) {
    const { handleSyncConnection } = await import("./handlers")
    await handleSyncConnection(connectionId)
  },
}

const triggerQueue: JobQueue = {
  kind: "trigger",
  async processEvent(eventId, delayMs) {
    await trigger(TASK_IDS.processEvent, { eventId }, delayMs)
  },
  async executeAction(actionId, delayMs) {
    await trigger(TASK_IDS.executeAction, { actionId }, delayMs)
  },
  async syncConnection(connectionId) {
    await trigger(TASK_IDS.syncConnection, { connectionId })
  },
}

async function trigger(taskId: string, payload: Record<string, string>, delayMs?: number) {
  const { tasks } = await import("@trigger.dev/sdk")
  const handle = await tasks.trigger(taskId, payload, delayMs ? { delay: new Date(Date.now() + delayMs) } : undefined)
  log.info("job.enqueued", { taskId, jobId: handle.id })
}

export function getJobQueue(): JobQueue {
  return features().trigger ? triggerQueue : inlineQueue
}

/** Demo workspaces never leave the process, whatever the deployment has configured. */
export function getInlineQueue(): JobQueue {
  return inlineQueue
}
